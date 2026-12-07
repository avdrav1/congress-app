import yauzl from "yauzl";
import { BILL_TYPES } from "../../lib/congress";
import type { Db } from "../../lib/db";
import { parseBillStatus, type ParsedBill } from "../parsers/billstatus";
import { fetchRaw, sha256 } from "../raw";
import { ensureCongress, type Job } from "./shared";

/** Yields each XML entry of a zip file without loading the whole archive into memory. */
async function* zipEntries(file: string): AsyncGenerator<{ name: string; data: Buffer }> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true }, (err, z) => (err || !z ? reject(err) : resolve(z))),
  );
  try {
    while (true) {
      const entry = await new Promise<yauzl.Entry | null>((resolve, reject) => {
        zip.once("entry", resolve);
        zip.once("end", () => resolve(null));
        zip.once("error", reject);
        zip.readEntry();
      });
      zip.removeAllListeners("entry").removeAllListeners("end").removeAllListeners("error");
      if (!entry) return;
      if (!entry.fileName.endsWith(".xml")) continue;
      const data = await new Promise<Buffer>((resolve, reject) => {
        zip.openReadStream(entry, (err, stream) => {
          if (err || !stream) return reject(err);
          const chunks: Buffer[] = [];
          stream.on("data", (c: Buffer) => chunks.push(c));
          stream.on("end", () => resolve(Buffer.concat(chunks)));
          stream.on("error", reject);
        });
      });
      yield { name: entry.fileName, data };
    }
  } finally {
    zip.close();
  }
}

async function saveBill(db: Db, b: ParsedBill, hash: string, knownMembers: Set<string>): Promise<number> {
  let unknownMembers = 0;
  const known = (id: string | null) => {
    if (!id) return null;
    if (knownMembers.has(id)) return id;
    unknownMembers++;
    return null;
  };
  const cosponsors = b.cosponsors.filter((c) => known(c.memberId));

  const data = {
    congressNumber: b.congress,
    type: b.type,
    number: b.number,
    title: b.title,
    originChamber: b.originChamber,
    introducedDate: b.introducedDate,
    sponsorId: known(b.sponsorId),
    policyArea: b.policyArea,
    subjects: b.subjects,
    latestActionDate: b.latestActionDate,
    latestActionText: b.latestActionText,
    lawNumber: b.lawNumber,
    lawType: b.lawType,
    summaryHtml: b.summaryHtml,
    summaryStage: b.summaryStage,
    summaryDate: b.summaryDate,
    sourceUrl: b.sourceUrl,
    sourceUpdatedAt: b.sourceUpdatedAt,
    sourceHash: hash,
  };

  await db.$transaction(async (tx) => {
    for (const c of b.committees) {
      await tx.committee.upsert({ where: { systemCode: c.systemCode }, create: c, update: c });
    }
    await tx.bill.upsert({ where: { id: b.id }, create: { id: b.id, ...data }, update: data });
    // Child rows have no stable identity upstream, so they are replaced wholesale.
    await tx.billAction.deleteMany({ where: { billId: b.id } });
    await tx.billVersion.deleteMany({ where: { billId: b.id } });
    await tx.billCommittee.deleteMany({ where: { billId: b.id } });
    await tx.cosponsorship.deleteMany({ where: { billId: b.id } });
    await tx.amendment.deleteMany({ where: { billId: b.id } });
    if (b.actions.length) await tx.billAction.createMany({ data: b.actions.map((a) => ({ billId: b.id, ...a })) });
    if (b.versions.length) await tx.billVersion.createMany({ data: b.versions.map((v) => ({ billId: b.id, ...v })) });
    if (b.committees.length) {
      await tx.billCommittee.createMany({
        data: b.committees.map((c) => ({ billId: b.id, committeeCode: c.systemCode })),
      });
    }
    if (cosponsors.length) {
      await tx.cosponsorship.createMany({ data: cosponsors.map((c) => ({ billId: b.id, ...c })) });
    }
    if (b.amendments.length) {
      await tx.amendment.createMany({
        data: b.amendments.map((a) => ({ billId: b.id, ...a, sponsorId: known(a.sponsorId) })),
        // The same amendment can be listed under more than one bill; the first listing keeps it.
        skipDuplicates: true,
      });
    }
  }, { timeout: 60_000 });
  return unknownMembers;
}

/**
 * Bills, actions, cosponsors, committees, text versions and amendments, from
 * GovInfo's BILLSTATUS bulk data: one zip per bill type for the whole Congress.
 * Only bills whose XML changed since the last run are rewritten.
 */
export const billsJob: Job = async (db, opts) => {
  await ensureCongress(db, opts.congress);
  const knownMembers = new Set((await db.member.findMany({ select: { bioguideId: true } })).map((m) => m.bioguideId));
  if (knownMembers.size === 0) throw new Error("No members in the database yet: run the members job first");

  const stats = { seen: 0, written: 0, unchanged: 0, failed: 0, unknownMembers: 0, typesSkipped: 0 };
  for (const type of BILL_TYPES) {
    const key = `${opts.congress}/BILLSTATUS-${opts.congress}-${type}.zip`;
    const url = `https://www.govinfo.gov/bulkdata/BILLSTATUS/${opts.congress}/${type}/BILLSTATUS-${opts.congress}-${type}.zip`;
    const raw = await fetchRaw(db, "billstatus", key, url, { offline: opts.offline, noCompress: true });
    if (!raw) {
      opts.log(`bills: no ${type} archive published for the ${opts.congress}th Congress yet`);
      stats.typesSkipped++;
      continue;
    }
    if (!raw.changed && !opts.reparse) {
      opts.log(`bills: ${type} archive unchanged`);
      stats.typesSkipped++;
      continue;
    }

    const hashes = new Map(
      (
        await db.bill.findMany({
          where: { congressNumber: opts.congress, type },
          select: { id: true, sourceHash: true },
        })
      ).map((b) => [b.id, b.sourceHash]),
    );

    let typeWritten = 0;
    for await (const entry of zipEntries(raw.file)) {
      stats.seen++;
      const hash = sha256(entry.data);
      try {
        const bill = parseBillStatus(entry.data.toString("utf8"));
        if (!opts.reparse && hashes.get(bill.id) === hash) {
          stats.unchanged++;
          continue;
        }
        stats.unknownMembers += await saveBill(db, bill, hash, knownMembers);
        stats.written++;
        typeWritten++;
        if (typeWritten % 1000 === 0) opts.log(`bills: ${type} ${typeWritten} written...`);
      } catch (err) {
        stats.failed++;
        opts.log(`bills: failed on ${entry.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    opts.log(`bills: ${type} done, ${typeWritten} written`);
  }
  return stats;
};
