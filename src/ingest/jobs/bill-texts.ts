import { encodeLines, versionCode } from "../../lib/redline";
import { billProvisions } from "../parsers/provisions";
import { fetchRaw } from "../raw";
import type { Job } from "./shared";

/**
 * The words of each published version, for bills that have more than one, so
 * the site can show what changed between them. Bills with a single version
 * have nothing to compare and are left alone.
 *
 * A published version never changes, so each file is fetched once. Bills with
 * the most recent activity come first, and a run that is stopped picks up
 * where it left off.
 */
export const billTextsJob: Job = async (db, opts) => {
  const bills = await db.bill.findMany({
    where: { congressNumber: opts.congress },
    orderBy: [{ latestActionDate: "desc" }, { id: "asc" }],
    select: { id: true, versions: { select: { type: true, url: true } } },
  });
  const stored = new Set(
    (await db.billText.findMany({ where: { bill: { congressNumber: opts.congress } }, select: { url: true } })).map((t) => t.url),
  );

  const stats = { bills: 0, written: 0, alreadyStored: 0, notFound: 0, failed: 0 };
  for (const bill of bills) {
    // The law as printed uses a different format, and says the same as the enrolled bill.
    const versions = bill.versions.flatMap((v) => {
      const code = versionCode(v.url);
      return v.url && code ? [{ type: v.type, url: v.url, code }] : [];
    });
    if (versions.length < 2) continue;
    stats.bills++;
    for (const v of versions) {
      if (stored.has(v.url) && !opts.reparse) {
        stats.alreadyStored++;
        continue;
      }
      try {
        const raw = await fetchRaw(db, "billtext", v.url.split("/").pop()!, v.url, {
          offline: opts.offline,
          preferStored: true,
          validate: (body) => body.includes("<"),
        });
        if (!raw) {
          stats.notFound++;
          continue;
        }
        const lines = billProvisions((await raw.read()).toString("utf8"));
        const data = {
          billId: bill.id,
          code: v.code,
          versionType: v.type,
          sha256: raw.sha256,
          lineCount: lines.length,
          body: encodeLines(lines),
          fetchedAt: new Date(),
        };
        await db.billText.upsert({ where: { url: v.url }, create: { url: v.url, ...data }, update: data });
        stats.written++;
        if (stats.written % 250 === 0) opts.log(`bill-texts: ${stats.written} written...`);
      } catch (err) {
        stats.failed++;
        opts.log(`bill-texts: failed on ${v.url}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return stats;
};
