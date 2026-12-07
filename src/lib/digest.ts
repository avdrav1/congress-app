/**
 * The weekly digest: what Congress did in one Monday-to-Sunday week, seen from
 * one district. The web page and the email are both built from `loadDigest`,
 * so they always say the same thing.
 */
import type { Db } from "./db";
import { zonedToUtc } from "./time";

const DAY = 24 * 60 * 60 * 1000;

/** Monday (as a date-only value, midnight UTC) of the week that contains `instant` in Washington. */
export function weekStartFor(instant: Date): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(instant);
  const [y, m, d] = parts.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY);
}

/** "2026-11-30" -> that Monday, or null when the text is not the date of a Monday. */
export function parseWeek(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value || d.getUTCDay() !== 1) return null;
  return d;
}

export function weekKey(weekStart: Date): string {
  return weekStart.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY);
}

/** The week of the most recent roll call, so the digest has something to show during a recess. */
export async function latestWeek(db: Db): Promise<Date> {
  const last = await db.vote.findFirst({ orderBy: { votedAt: "desc" }, select: { votedAt: true } });
  return weekStartFor(last?.votedAt ?? new Date());
}

const billRow = {
  id: true,
  type: true,
  number: true,
  title: true,
  policyArea: true,
  lawNumber: true,
  lawType: true,
  introducedDate: true,
  sponsorId: true,
} as const;

export interface DigestBill {
  id: string;
  type: string;
  number: number;
  title: string;
  policyArea: string | null;
  lawNumber: string | null;
  lawType: string | null;
  introducedDate: Date | null;
  sponsorId: string | null;
}

export interface MovedBill extends DigestBill {
  /** What happened to it, in everyday words. */
  step: string;
  when: Date;
}

interface ActionLike {
  type: string | null;
  actionCode: string | null;
  text: string;
}

/**
 * How far along an action puts a bill (higher is further) and how to say it.
 * Returns null for the many procedural actions that do not move a bill.
 */
export function describeStep(a: ActionLike): { rank: number; step: string } | null {
  if (a.type === "BecameLaw") return { rank: 5, step: "Became law" };
  if (a.type === "Veto") return { rank: 4, step: /^Vetoed/i.test(a.text) ? "Vetoed by the President" : "Veto considered" };
  if (a.actionCode === "28000" || a.actionCode === "E20000") return { rank: 4, step: "Sent to the President" };
  if (a.actionCode === "8000") return { rank: 3, step: "Passed the House" };
  if (a.actionCode === "17000") return { rank: 3, step: "Passed the Senate" };
  if (a.actionCode === "9000") return { rank: 3, step: "Failed in the House" };
  if (a.actionCode === "18000") return { rank: 3, step: "Failed in the Senate" };
  if (a.actionCode === "5000" || a.actionCode === "14000") return { rank: 2, step: "Approved by a committee" };
  return null;
}

const STEP_CODES = ["28000", "E20000", "8000", "17000", "9000", "18000", "5000", "14000"];

/**
 * Bills that took a real step between two dates, furthest along first, topped
 * up with the most-cosponsored newly introduced bills. `areas` limits the
 * search to those policy areas; an empty list means every area.
 */
export async function movedBills(db: Db, from: Date, to: Date, areas: string[], take = 8): Promise<MovedBill[]> {
  const inArea = areas.length ? { policyArea: { in: areas } } : {};
  const actions = await db.billAction.findMany({
    where: {
      actionDate: { gte: from, lt: to },
      bill: inArea,
      OR: [{ type: { in: ["BecameLaw", "Veto"] } }, { actionCode: { in: STEP_CODES } }],
    },
    orderBy: { actionDate: "desc" },
    select: { type: true, actionCode: true, text: true, actionDate: true, bill: { select: billRow } },
  });

  const best = new Map<string, MovedBill & { rank: number }>();
  for (const a of actions) {
    const s = describeStep(a);
    if (!s) continue;
    const prior = best.get(a.bill.id);
    if (!prior || s.rank > prior.rank) best.set(a.bill.id, { ...a.bill, step: s.step, when: a.actionDate, rank: s.rank });
  }
  const moved = [...best.values()]
    .sort((a, b) => b.rank - a.rank || b.when.getTime() - a.when.getTime() || a.id.localeCompare(b.id))
    .slice(0, take)
    .map((b): MovedBill => {
      const bill: MovedBill & { rank?: number } = { ...b };
      delete bill.rank;
      return bill;
    });

  if (moved.length < take) {
    const introduced = await db.bill.findMany({
      where: { introducedDate: { gte: from, lt: to }, id: { notIn: moved.map((b) => b.id) }, ...inArea },
      orderBy: [{ cosponsors: { _count: "desc" } }, { id: "asc" }],
      take: take - moved.length,
      select: billRow,
    });
    for (const b of introduced) moved.push({ ...b, step: "Introduced", when: b.introducedDate! });
  }
  return moved;
}

const memberCard = { bioguideId: true, fullName: true, party: true, state: true, district: true, chamber: true } as const;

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

export interface DigestInput {
  weekStart: Date;
  /** The reader's district, when known. */
  district?: { state: string; district: number } | null;
  /** Policy areas the reader follows; empty for none chosen. */
  areas: string[];
}

export async function loadDigest(db: Db, input: DigestInput) {
  const { weekStart, areas } = input;
  const next = addDays(weekStart, 7);
  const y = weekStart.getUTCFullYear();
  const m = weekStart.getUTCMonth() + 1;
  const d = weekStart.getUTCDate();
  // Roll calls carry a time of day, so their week runs midnight to midnight in Washington.
  const votesFrom = zonedToUtc(y, m, d);
  const votesTo = zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());

  const members = input.district
    ? await db.member.findMany({
        where: {
          inOffice: true,
          state: input.district.state,
          OR: [{ chamber: "SENATE" }, { chamber: "HOUSE", district: input.district.district }],
        },
        orderBy: [{ chamber: "asc" }, { lastName: "asc" }],
        select: memberCard,
      })
    : [];
  const memberIds = members.map((x) => x.bioguideId);

  const [votes, voteCount, lawActions, sponsored] = await Promise.all([
    db.vote.findMany({
      where: {
        votedAt: { gte: votesFrom, lt: votesTo },
        ...(memberIds.length ? { positions: { some: { memberId: { in: memberIds } } } } : {}),
      },
      orderBy: { votedAt: "desc" },
      take: 40,
      select: {
        ...voteRow,
        positions: { where: { memberId: { in: memberIds } }, select: { memberId: true, cast: true, rawCast: true } },
      },
    }),
    db.vote.count({ where: { votedAt: { gte: votesFrom, lt: votesTo } } }),
    db.billAction.findMany({
      where: { type: "BecameLaw", actionDate: { gte: weekStart, lt: next } },
      orderBy: [{ actionDate: "desc" }, { billId: "asc" }],
      select: { actionDate: true, bill: { select: billRow } },
    }),
    memberIds.length
      ? db.bill.findMany({
          where: { sponsorId: { in: memberIds }, introducedDate: { gte: weekStart, lt: next } },
          orderBy: [{ introducedDate: "desc" }, { id: "asc" }],
          take: 12,
          select: billRow,
        })
      : [],
  ]);

  const seen = new Set<string>();
  const laws = lawActions.filter((a) => !seen.has(a.bill.id) && seen.add(a.bill.id)).map((a) => a.bill);
  const moved = (await movedBills(db, weekStart, next, areas, 8 + laws.length)).filter((b) => !seen.has(b.id)).slice(0, 8);

  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    members,
    votes,
    /** Every roll call that week, including ones the reader's members took no part in. */
    voteCount,
    laws,
    moved,
    sponsored,
  };
}

export type Digest = Awaited<ReturnType<typeof loadDigest>>;

export function digestIsEmpty(d: Digest): boolean {
  return d.votes.length + d.laws.length + d.moved.length + d.sponsored.length === 0;
}
