/**
 * The state half of the weekly digest: how the reader's state legislators
 * voted in one Monday-to-Sunday week. The web page and the email are both
 * built from `loadStateDigest`, so they say the same thing.
 */
import type { Db } from "./db";
import { addDays } from "./digest";
import { seatCovers } from "./state-facts";

export interface StateDigestInput {
  weekStart: Date;
  state: string;
  /** The reader's state senate and house districts, as the Census Bureau names them. */
  upper: string | null;
  lower: string | null;
  /** The most roll calls to return. */
  take?: number;
}

/** Null when the state is not loaded or nobody sits for those districts. */
export async function loadStateDigest(db: Db, { weekStart, state, upper, lower, take = 40 }: StateDigestInput) {
  const legislature = await db.stateLegislature.findUnique({ where: { state }, select: { name: true, upperName: true, lowerName: true } });
  if (!legislature) return null;
  const seated = await db.stateLegislator.findMany({
    where: { state, inOffice: true },
    orderBy: [{ familyName: "asc" }, { name: "asc" }],
    select: { id: true, name: true, chamber: true, district: true, title: true, party: true },
  });
  const legislators = seated
    .filter((l) => seatCovers(l.district, l.chamber === "lower" ? lower : upper))
    .sort((a, b) => (a.chamber === b.chamber ? 0 : a.chamber === "lower" ? 1 : -1));
  if (!legislators.length) return null;
  const ids = legislators.map((l) => l.id);
  // State roll calls carry a date and no time of day.
  const inWeek = { votedAt: { gte: weekStart, lt: addDays(weekStart, 7) } };
  const theirs = { ...inWeek, positions: { some: { legislatorId: { in: ids } } } };
  const [votes, tookPart, voteCount] = await Promise.all([
    db.stateVote.findMany({
      where: theirs,
      orderBy: [{ votedAt: "desc" }, { id: "asc" }],
      take,
      select: {
        id: true, chamber: true, votedAt: true, motion: true, passed: true, yes: true, no: true, other: true,
        bill: { select: { id: true, identifier: true, title: true } },
        positions: { where: { legislatorId: { in: ids } }, select: { legislatorId: true, cast: true } },
      },
    }),
    db.stateVote.count({ where: theirs }),
    db.stateVote.count({ where: { ...inWeek, state } }),
  ]);
  return {
    state,
    legislature,
    legislators,
    votes,
    /** Roll calls that week that the reader's legislators took part in, including those not returned. */
    tookPart,
    /** Every floor roll call in the legislature that week. */
    voteCount,
  };
}

export type StateDigest = NonNullable<Awaited<ReturnType<typeof loadStateDigest>>>;
