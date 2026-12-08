import { congressStartYear } from "../../lib/congress";
import { parseFecCommittees, parseFecContributions, parseFecTotals } from "../parsers/fec";
import { fetchRaw } from "../raw";
import { chunk, zipEntries, type Job } from "./shared";

/**
 * What committees gave to each member's campaign, and what each campaign
 * raised in all, from the Federal Election Commission's bulk files for the
 * two-year election cycle that matches the Congress.
 *
 * The files are republished whole, so the cycle's rows are replaced whenever
 * the contributions file changes. Runs after `members`, which supplies each
 * member's FEC candidate ids.
 */
export const campaignMoneyJob: Job = async (db, opts) => {
  const cycle = congressStartYear(opts.congress) + 1;
  const yy = String(cycle).slice(2);
  const base = `https://www.fec.gov/files/bulk-downloads/${cycle}`;

  const read = async (name: string) => {
    const raw = await fetchRaw(db, "fec", `${cycle}/${name}.zip`, `${base}/${name}.zip`, { offline: opts.offline, noCompress: true });
    if (!raw) throw new Error(`Could not fetch ${name}.zip for the ${cycle} cycle`);
    const parts: Buffer[] = [];
    for await (const entry of zipEntries(raw.file, ".txt")) parts.push(entry.data);
    return { text: Buffer.concat(parts).toString("latin1"), changed: raw.changed };
  };

  const memberOf = new Map<string, string>();
  for (const m of await db.member.findMany({ select: { bioguideId: true, fecIds: true } })) {
    for (const id of m.fecIds) memberOf.set(id, m.bioguideId);
  }

  const stats = { cycle, committees: 0, contributions: 0, members: 0, totals: 0, changed: true };

  // Totals first: a small file, and useful even if the large one fails.
  const totals = await read(`weball${yy}`);
  const byMember = new Map<string, ReturnType<typeof parseFecTotals>>();
  for (const row of parseFecTotals(totals.text)) {
    const memberId = memberOf.get(row.candidateId);
    if (!memberId) continue;
    byMember.set(memberId, [...(byMember.get(memberId) ?? []), row]);
  }
  const totalRows = [...byMember].map(([memberId, rows]) => {
    // A member running for another office has two campaigns: add them up, and name the larger.
    const main = rows.reduce((a, b) => (b.receipts > a.receipts ? b : a));
    const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + pick(r), 0);
    const ends = rows.flatMap((r) => (r.coverageEnd ? [r.coverageEnd.getTime()] : []));
    return {
      memberId,
      cycle,
      receipts: sum((r) => r.receipts),
      fromIndividuals: sum((r) => r.fromIndividuals),
      fromCommittees: sum((r) => r.fromCommittees),
      fromParty: sum((r) => r.fromParty),
      fromCandidate: sum((r) => r.fromCandidate),
      coverageEnd: ends.length ? new Date(Math.max(...ends)) : null,
      candidateId: main.candidateId,
    };
  });
  await db.$transaction([db.campaignTotals.deleteMany({ where: { cycle } }), db.campaignTotals.createMany({ data: totalRows })]);
  stats.totals = totalRows.length;

  const given = await read(`pas2${yy}`);
  const have = await db.contribution.count({ where: { cycle } });
  if (!given.changed && !opts.reparse && have > 0) {
    opts.log("campaign-money: contributions file unchanged, kept as they are");
    return { ...stats, contributions: have, changed: false };
  }

  const rows = parseFecContributions(given.text).flatMap((c) => {
    const memberId = memberOf.get(c.candidateId);
    return memberId ? [{ id: c.id, memberId, committeeId: c.committeeId, cycle, date: c.date, amount: c.amount, inKind: c.inKind }] : [];
  });
  const givers = new Set(rows.map((r) => r.committeeId));
  const committees = parseFecCommittees((await read(`cm${yy}`)).text).filter((c) => givers.has(c.id));
  const known = new Set(committees.map((c) => c.id));
  // A giver missing from the committee file still gets a row, named by its id.
  for (const id of givers) if (!known.has(id)) committees.push({ id, name: id, type: null, designation: null, orgType: null, connectedOrg: null });

  for (const c of committees) {
    const { id, ...data } = c;
    await db.fecCommittee.upsert({ where: { id }, create: c, update: data });
  }
  await db.contribution.deleteMany({ where: { cycle } });
  for (const part of chunk(rows, 5000)) await db.contribution.createMany({ data: part, skipDuplicates: true });

  stats.committees = committees.length;
  stats.contributions = rows.length;
  stats.members = new Set(rows.map((r) => r.memberId)).size;
  return stats;
};
