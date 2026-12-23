/**
 * Read queries for calls to members' offices. The counts are cached for a few
 * minutes only, so a visitor's report shows up soon after it is sent.
 */
import { cacheLife } from "next/cache";
import { summarize } from "./calls";
import { db } from "./db";

const voteHead = {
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
  present: true,
  notVoting: true,
  sourceUrl: true,
  bill: { select: { id: true, type: true, number: true, title: true } },
} as const;

export async function getVote(id: string) {
  "use cache";
  cacheLife("hours");
  return db.vote.findUnique({ where: { id }, select: voteHead });
}

/** How each of the given members voted on one roll call; members of the other chamber are left out. */
export async function getPositionsOnVote(voteId: string, memberIds: string[]) {
  "use cache";
  cacheLife("hours");
  return db.votePosition.findMany({
    where: { voteId, memberId: { in: memberIds } },
    select: { memberId: true, cast: true, rawCast: true },
  });
}

/** The offices outside Washington of the given members, by city. */
export async function getDistrictOffices(memberIds: string[]) {
  "use cache";
  cacheLife("hours");
  return db.memberOffice.findMany({
    where: { memberId: { in: memberIds } },
    orderBy: [{ city: "asc" }, { id: "asc" }],
    select: { id: true, memberId: true, city: true, state: true, phone: true },
  });
}

async function summaryWhere(where: { memberId: string } | { voteId: string }) {
  const groups = await db.callReport.groupBy({
    by: ["outcome", "position"],
    where: { ...where, reportedAt: { not: null } },
    _count: { _all: true },
  });
  return summarize(groups.map((g) => ({ outcome: g.outcome, position: g.position, n: g._count._all })));
}

/** What visitors report about calls to one member's offices, with the latest approved accounts of what they were told. */
export async function getMemberCallRecord(memberId: string) {
  "use cache";
  cacheLife("minutes");
  const [summary, reasons] = await Promise.all([
    summaryWhere({ memberId }),
    db.callReport.findMany({
      where: { memberId, reasonStatus: "APPROVED" },
      orderBy: { reportedAt: "desc" },
      take: 5,
      select: {
        id: true,
        reason: true,
        reportedAt: true,
        vote: { select: { id: true, question: true, measureRef: true, bill: { select: { type: true, number: true } } } },
      },
    }),
  ]);
  return { summary, reasons };
}

/** The same for one roll call, across every office called about it. */
export async function getVoteCallRecord(voteId: string) {
  "use cache";
  cacheLife("minutes");
  const [summary, reasons] = await Promise.all([
    summaryWhere({ voteId }),
    db.callReport.findMany({
      where: { voteId, reasonStatus: "APPROVED" },
      orderBy: { reportedAt: "desc" },
      take: 50,
      select: { id: true, reason: true, reportedAt: true, member: { select: { bioguideId: true, fullName: true } } },
    }),
  ]);
  return { summary, reasons };
}

/** Accounts waiting for review, oldest first, and how many have been decided. Never cached. */
export async function getModerationQueue() {
  const [waiting, approved, rejected] = await Promise.all([
    db.callReport.findMany({
      where: { reasonStatus: "PENDING" },
      orderBy: { reportedAt: "asc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        reportedAt: true,
        inDistrict: true,
        member: { select: { bioguideId: true, fullName: true } },
        vote: { select: { id: true, question: true, measureRef: true } },
      },
    }),
    db.callReport.count({ where: { reasonStatus: "APPROVED" } }),
    db.callReport.count({ where: { reasonStatus: "REJECTED" } }),
  ]);
  return { waiting, approved, rejected };
}
