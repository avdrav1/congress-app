/**
 * Read queries for the pages. Each is cached for a while: the underlying data
 * only changes when ingestion runs.
 */
import { cacheLife } from "next/cache";
import { currentCongress } from "./congress";
import { db } from "./db";
import { addDays, latestWeek, loadDigest, movedBills, parseWeek, weekKey } from "./digest";
import { areasFor } from "./issues";

/**
 * Model-written summaries stay hidden until a person has checked a sample
 * against the bill text and set SHOW_PLAIN_SUMMARIES=on.
 */
export function plainSummariesOn(): boolean {
  return process.env.SHOW_PLAIN_SUMMARIES === "on";
}

const memberCard = {
  bioguideId: true,
  fullName: true,
  party: true,
  state: true,
  district: true,
  chamber: true,
  officialUrl: true,
  phone: true,
  inOffice: true,
} as const;

const voteRow = {
  id: true,
  chamber: true,
  rollNumber: true,
  votedAt: true,
  question: true,
  description: true,
  result: true,
  measureRef: true,
  yeas: true,
  nays: true,
  sourceUrl: true,
  bill: { select: { id: true, type: true, number: true, title: true } },
} as const;

export async function getDistrictMembers(state: string, district: number) {
  "use cache";
  cacheLife("hours");
  const [representative, senators] = await Promise.all([
    db.member.findFirst({ where: { inOffice: true, chamber: "HOUSE", state, district }, select: memberCard }),
    db.member.findMany({
      where: { inOffice: true, chamber: "SENATE", state },
      select: memberCard,
      orderBy: { lastName: "asc" },
    }),
  ]);
  return { representative, senators };
}

/** The most recent roll calls any of the given members took part in, with each one's position. */
export async function getLatestVotesFor(memberIds: string[], take = 8) {
  "use cache";
  cacheLife("hours");
  return db.vote.findMany({
    where: { positions: { some: { memberId: { in: memberIds } } } },
    orderBy: { votedAt: "desc" },
    take,
    select: {
      ...voteRow,
      positions: { where: { memberId: { in: memberIds } }, select: { memberId: true, cast: true, rawCast: true } },
    },
  });
}

export async function getLatestVotes(take = 5) {
  "use cache";
  cacheLife("hours");
  return db.vote.findMany({ orderBy: { votedAt: "desc" }, take, select: voteRow });
}

export async function getLatestLaws(take = 5) {
  "use cache";
  cacheLife("hours");
  return db.bill.findMany({
    where: { congressNumber: currentCongress(), lawNumber: { not: null } },
    orderBy: [{ latestActionDate: "desc" }, { number: "desc" }],
    take,
    select: { id: true, type: true, number: true, title: true, lawNumber: true, lawType: true, latestActionDate: true },
  });
}

export async function getMember(id: string) {
  "use cache";
  cacheLife("hours");
  const member = await db.member.findUnique({ where: { bioguideId: id }, select: memberCard });
  if (!member) return null;
  const congress = currentCongress();
  const [positions, sponsored, sponsoredCount, cosponsoredCount, cosponsored, committees] = await Promise.all([
    db.votePosition.findMany({
      where: { memberId: id },
      orderBy: { vote: { votedAt: "desc" } },
      take: 15,
      select: { cast: true, rawCast: true, vote: { select: voteRow } },
    }),
    db.bill.findMany({
      where: { sponsorId: id, congressNumber: congress },
      orderBy: [{ introducedDate: "desc" }, { number: "desc" }],
      take: 10,
      select: { id: true, type: true, number: true, title: true, introducedDate: true, latestActionText: true },
    }),
    db.bill.count({ where: { sponsorId: id, congressNumber: congress } }),
    db.cosponsorship.count({ where: { memberId: id, bill: { congressNumber: congress } } }),
    db.cosponsorship.findMany({
      where: { memberId: id, withdrawnDate: null, bill: { congressNumber: congress } },
      orderBy: [{ sponsorshipDate: "desc" }, { billId: "asc" }],
      take: 10,
      select: { sponsorshipDate: true, bill: { select: { id: true, type: true, number: true, title: true } } },
    }),
    db.committeeSeat.findMany({
      where: { memberId: id },
      orderBy: [{ committeeName: "asc" }],
      select: { committeeId: true, committeeName: true, committeeUrl: true, title: true },
    }),
  ]);
  return { member, positions, sponsored, sponsoredCount, cosponsoredCount, cosponsored, committees, congress };
}

export async function getBill(id: string) {
  "use cache";
  cacheLife("hours");
  const bill = await db.bill.findUnique({
    where: { id },
    select: {
      id: true,
      congressNumber: true,
      type: true,
      number: true,
      title: true,
      introducedDate: true,
      policyArea: true,
      latestActionDate: true,
      latestActionText: true,
      lawNumber: true,
      lawType: true,
      summaryHtml: true,
      summaryStage: true,
      summaryDate: true,
      sourceUrl: true,
      sponsor: { select: memberCard },
      actions: { orderBy: { seq: "asc" }, take: 12, select: { actionDate: true, text: true } },
      versions: { select: { type: true, date: true, url: true } },
      votes: { orderBy: { votedAt: "desc" }, select: voteRow },
      _count: { select: { cosponsors: true, actions: true } },
    },
  });
  return bill;
}

/** How the given members voted on each roll call about a bill. */
export async function getPositionsOnBill(billId: string, memberIds: string[]) {
  "use cache";
  cacheLife("hours");
  return db.votePosition.findMany({
    where: { memberId: { in: memberIds }, vote: { billId } },
    select: { voteId: true, memberId: true, cast: true, rawCast: true },
  });
}

/** Monday of the most recent week with a roll call, as "YYYY-MM-DD". */
export async function getLatestWeek(): Promise<string> {
  "use cache";
  cacheLife("hours");
  return weekKey(await latestWeek(db));
}

/** The digest for one week. `state` and `district` are null for a visitor with no district saved. */
export async function getDigest(week: string, state: string | null, district: number | null, issues: string[]) {
  "use cache";
  cacheLife("hours");
  const weekStart = parseWeek(week);
  if (!weekStart) return null;
  return loadDigest(db, {
    weekStart,
    district: state !== null && district !== null ? { state, district } : null,
    areas: areasFor(issues),
  });
}

/** Bills on the given issues that moved in the four weeks up to the latest one. */
export async function getIssueBills(issues: string[]) {
  "use cache";
  cacheLife("hours");
  const latest = await latestWeek(db);
  return movedBills(db, addDays(latest, -21), addDays(latest, 7), areasFor(issues), 6);
}

/** One-sentence plain-English summaries for the given bills, where they exist and are switched on. */
export async function getHeadlines(billIds: string[]): Promise<Record<string, string>> {
  "use cache";
  cacheLife("hours");
  if (!plainSummariesOn() || !billIds.length) return {};
  const rows = await db.billSummary.findMany({ where: { billId: { in: billIds } }, select: { billId: true, headline: true } });
  return Object.fromEntries(rows.map((r) => [r.billId, r.headline]));
}

export async function getPlainSummary(billId: string) {
  "use cache";
  cacheLife("hours");
  if (!plainSummariesOn()) return null;
  return db.billSummary.findUnique({
    where: { billId },
    select: { headline: true, points: true, versionType: true, versionDate: true, textUrl: true },
  });
}
