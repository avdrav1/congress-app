/**
 * Read queries for the state legislature pages. Cached like the federal ones:
 * the data changes only when ingestion runs.
 */
import { cacheLife } from "next/cache";
import { db } from "./db";
import { seatCovers } from "./state-facts";

const legislatorCard = {
  id: true,
  state: true,
  name: true,
  familyName: true,
  party: true,
  chamber: true,
  district: true,
  title: true,
  inOffice: true,
  email: true,
} as const;

const chambers = { name: true, upperName: true, lowerName: true, url: true, dataThrough: true, loadedAt: true } as const;

const stateVoteRow = {
  id: true,
  chamber: true,
  votedAt: true,
  motion: true,
  passed: true,
  yes: true,
  no: true,
  other: true,
  bill: { select: { id: true, identifier: true, title: true } },
} as const;

/** A state's legislature and everyone now seated in it; null when the state has not been loaded. */
export async function getStateSeats(state: string) {
  "use cache";
  cacheLife("hours");
  const legislature = await db.stateLegislature.findUnique({ where: { state }, select: chambers });
  if (!legislature) return null;
  const seated = await db.stateLegislator.findMany({ where: { state, inOffice: true }, select: legislatorCard, orderBy: [{ familyName: "asc" }, { name: "asc" }] });
  return { legislature, seated };
}

/**
 * The legislators for a pair of districts. A district can seat several people
 * (New Hampshire, Maryland and others), so each chamber gives a list. Where
 * there is one chamber, its districts are the Census Bureau's "upper" ones.
 */
export async function getYourStateLegislators(state: string, upper: string | null, lower: string | null) {
  const seats = await getStateSeats(state);
  if (!seats) return null;
  const legislators = seats.seated
    .filter((l) => seatCovers(l.district, l.chamber === "lower" ? lower : upper))
    .sort((a, b) => (a.chamber === b.chamber ? 0 : a.chamber === "lower" ? 1 : -1));
  return { legislature: seats.legislature, legislators };
}

/** The most recent roll calls any of the given legislators took part in, with each one's vote. */
export async function getStateLatestVotesFor(legislatorIds: string[], take = 8) {
  "use cache";
  cacheLife("hours");
  return db.stateVote.findMany({
    where: { positions: { some: { legislatorId: { in: legislatorIds } } } },
    orderBy: [{ votedAt: "desc" }, { id: "asc" }],
    take,
    select: { ...stateVoteRow, positions: { where: { legislatorId: { in: legislatorIds } }, select: { legislatorId: true, cast: true } } },
  });
}

export async function getStateLegislator(id: string) {
  "use cache";
  cacheLife("hours");
  const legislator = await db.stateLegislator.findUnique({ where: { id }, select: { ...legislatorCard, legislature: { select: chambers } } });
  if (!legislator) return null;
  const [positions, voteCount, sponsored, sponsoredCount] = await Promise.all([
    db.stateVotePosition.findMany({
      where: { legislatorId: id },
      orderBy: [{ vote: { votedAt: "desc" } }, { voteId: "asc" }],
      take: 15,
      select: { cast: true, vote: { select: stateVoteRow } },
    }),
    db.stateVotePosition.count({ where: { legislatorId: id } }),
    db.stateBillSponsor.findMany({
      where: { legislatorId: id, primary: true },
      orderBy: [{ bill: { introducedDate: "desc" } }, { billId: "asc" }],
      take: 10,
      select: { bill: { select: { id: true, identifier: true, title: true, kind: true, introducedDate: true, latestActionText: true } } },
    }),
    db.stateBillSponsor.count({ where: { legislatorId: id, primary: true } }),
  ]);
  return { legislator, positions, voteCount, sponsored: sponsored.map((s) => s.bill), sponsoredCount };
}

const ACTIONS_SHOWN = 60;

export async function getStateBill(id: string) {
  "use cache";
  cacheLife("hours");
  const bill = await db.stateBill.findUnique({
    where: { id },
    include: {
      session: { select: { name: true, legislature: { select: chambers } } },
      sponsors: { orderBy: [{ primary: "desc" }, { id: "asc" }], select: { name: true, primary: true, legislator: { select: { id: true, name: true, party: true } } } },
      actions: { orderBy: [{ date: "desc" }, { seq: "desc" }], take: ACTIONS_SHOWN, select: { date: true, text: true, chamber: true } },
      votes: { orderBy: [{ votedAt: "desc" }, { id: "asc" }], select: stateVoteRow },
      text: { select: { url: true } },
      _count: { select: { actions: true } },
    },
  });
  return bill;
}

/** How the given legislators voted each time there was a roll call on a bill. */
export async function getStatePositionsOnBill(billId: string, legislatorIds: string[]) {
  "use cache";
  cacheLife("hours");
  return db.stateVote.findMany({
    where: { billId, positions: { some: { legislatorId: { in: legislatorIds } } } },
    orderBy: [{ votedAt: "desc" }, { id: "asc" }],
    select: { ...stateVoteRow, positions: { where: { legislatorId: { in: legislatorIds } }, select: { legislatorId: true, cast: true } } },
  });
}
