/**
 * Read queries for the state legislature pages. Cached like the federal ones:
 * the data changes only when ingestion runs.
 */
import { cacheLife } from "next/cache";
import { db } from "./db";
import { parseWeek } from "./digest";
import { PASSING_BELOW } from "./news";
import { plainSummariesOn } from "./queries";
import { loadStateDigest } from "./state-digest";
import { seatCovers } from "./state-facts";
import { COMPARED_SESSIONS_SQL, RECENT_DAYS, TOPIC_KINDS, type SessionCell, type TopicCell } from "./state-topics";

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
      text: { select: { url: true, amendment: true, fullUrl: true } },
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

/** The states whose legislatures are loaded, for the browse page's menu. */
export async function getLoadedStates(): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  return (await db.stateLegislature.findMany({ select: { state: true }, orderBy: { state: "asc" } })).map((l) => l.state);
}

export const STATE_BILLS_PER_PAGE = 25;
export type StateBillStep = "any" | "passed" | "law";

export interface StateBillSearch {
  /** Words from a title, or a bill number such as "HB 651". Empty lists the latest. */
  query: string;
  /** Two-letter code, or null for every state. */
  state: string | null;
  step: StateBillStep;
  /** Resolutions are left out unless asked for: most honor a person or mark an occasion. */
  resolutions: boolean;
  /** Counted from 1. */
  page: number;
}

/** State bills that match, the latest action first. `more` says whether another page follows. */
export async function searchStateBills({ query, state, step, resolutions, page }: StateBillSearch) {
  "use cache";
  cacheLife("hours");
  const q = query.trim().slice(0, 200);
  const skip = (Math.max(1, Math.min(page, 400)) - 1) * STATE_BILLS_PER_PAGE;
  const where = {
    ...(state ? { state } : {}),
    ...(resolutions ? {} : { kind: "bill" }),
    ...(step === "law"
      ? { OR: [{ signedDate: { not: null } }, { becameLawDate: { not: null } }] }
      : step === "passed"
        ? { OR: [{ passedLowerDate: { not: null } }, { passedUpperDate: { not: null } }, { signedDate: { not: null } }, { becameLawDate: { not: null } }] }
        : {}),
  };
  const select = {
    id: true, state: true, identifier: true, title: true, kind: true, latestActionDate: true, latestActionText: true,
    passedLowerDate: true, passedUpperDate: true, signedDate: true, vetoedDate: true, becameLawDate: true,
    session: { select: { legislature: { select: { name: true, upperName: true, lowerName: true } } } },
  } as const;
  const order = [{ latestActionDate: { sort: "desc", nulls: "last" } }, { id: "asc" }] as const;

  if (!q) {
    // Bills with no action on record are left out of the browse list, which lets the database walk its date index.
    // So are the few whose latest entry is a date still to come (the day a law takes effect), which would otherwise lead every list.
    const rows = await db.stateBill.findMany({
      where: { ...where, latestActionDate: { lte: new Date(Date.now() + 86_400_000) } },
      orderBy: [{ latestActionDate: "desc" }, { id: "asc" }],
      skip,
      take: STATE_BILLS_PER_PAGE + 1,
      select,
    });
    return { bills: rows.slice(0, STATE_BILLS_PER_PAGE), more: rows.length > STATE_BILLS_PER_PAGE };
  }
  // The index covers the number and the title together, so "HB 651" and "school zone cameras" both work.
  const hits = await db.$queryRaw<{ id: string }[]>`
    select b.id from "StateBill" b, websearch_to_tsquery('english', ${q}) query
     where to_tsvector('english', b."identifier" || ' ' || b."title") @@ query
       and (${state}::text is null or b.state = ${state})
     order by b."latestActionDate" desc nulls last
     limit 5000`;
  if (!hits.length) return { bills: [], more: false };
  const rows = await db.stateBill.findMany({
    where: { ...where, id: { in: hits.map((h) => h.id) } },
    orderBy: [...order],
    skip,
    take: STATE_BILLS_PER_PAGE + 1,
    select,
  });
  return { bills: rows.slice(0, STATE_BILLS_PER_PAGE), more: rows.length > STATE_BILLS_PER_PAGE, capped: hits.length === 5000 };
}

/** The state half of the weekly digest for a pair of districts. */
export async function getStateDigest(week: string, state: string, upper: string | null, lower: string | null) {
  "use cache";
  cacheLife("hours");
  const weekStart = parseWeek(week);
  return weekStart ? loadStateDigest(db, { weekStart, state, upper, lower }) : null;
}

/** The AI-written summary of a state bill, when one exists and summaries are switched on. */
export async function getStatePlainSummary(billId: string) {
  "use cache";
  cacheLife("hours");
  if (!plainSummariesOn()) return null;
  return db.stateBillSummary.findUnique({ where: { billId }, select: { headline: true, points: true, textUrl: true } });
}

/** Bills in current sessions counted by state and topic; a null topic is the bills not sorted yet. */
export async function getStateTopicCells(): Promise<TopicCell[]> {
  "use cache";
  cacheLife("hours");
  const rows = await db.$queryRaw<{ state: string; topic: string | null; filed: bigint; recent: bigint; passed: bigint; law: bigint }[]>`
    select b.state, t.topic,
      count(*) as filed,
      count(*) filter (where b."introducedDate" > current_date - ${RECENT_DAYS}::int and b."introducedDate" <= current_date) as recent,
      count(*) filter (where b."passedLowerDate" is not null or b."passedUpperDate" is not null or b."signedDate" is not null or b."becameLawDate" is not null) as passed,
      count(*) filter (where b."signedDate" is not null or b."becameLawDate" is not null) as law
    from "StateBill" b join "StateSession" s on s.id = b."sessionId"
      left join "StateBillTopic" t on t."billId" = b.id
    where s.active and b.kind = any(${TOPIC_KINDS})
    group by b.state, t.topic`;
  return rows.map((r) => ({ state: r.state, topic: r.topic, filed: Number(r.filed), recent: Number(r.recent), passed: Number(r.passed), law: Number(r.law) }));
}

/** Bills in each legislature's latest two regular sessions, counted by session and topic; a null topic is the bills not sorted yet. */
export async function getSessionTopicCells(): Promise<SessionCell[]> {
  "use cache";
  cacheLife("hours");
  // The session list is fixed text from the code, with nothing from a visitor in it.
  const rows = await db.$queryRawUnsafe<{ state: string; n: bigint; name: string; startDate: Date | null; endDate: Date | null; active: boolean; topic: string | null; filed: bigint }[]>(`
    with compared as (${COMPARED_SESSIONS_SQL})
    select c.state, c.n, c.name, c."startDate", c."endDate", c.active, t.topic, count(*) as filed
    from compared c join "StateBill" b on b."sessionId" = c.id
      left join "StateBillTopic" t on t."billId" = b.id
    where b.kind in (${TOPIC_KINDS.map((k) => `'${k}'`).join(", ")})
    group by c.state, c.n, c.name, c."startDate", c."endDate", c.active, t.topic`);
  return rows.map((r) => ({ state: r.state, n: Number(r.n), session: r.name, start: r.startDate, end: r.endDate, active: r.active, topic: r.topic, filed: Number(r.filed) }));
}

export const TOPIC_BILLS_SHOWN = 12;

/** The bills on a topic in current sessions that moved most recently, or of those that became law. */
export async function getStateTopicBills(topic: string, lawsOnly: boolean) {
  "use cache";
  cacheLife("hours");
  const ids = await db.$queryRaw<{ id: string }[]>`
    select b.id
    from "StateBillTopic" t join "StateBill" b on b.id = t."billId" join "StateSession" s on s.id = b."sessionId"
    where t.topic = ${topic} and s.active and b.kind = any(${TOPIC_KINDS})
      and b."latestActionDate" <= current_date + 1
      and (not ${lawsOnly} or b."signedDate" is not null or b."becameLawDate" is not null)
    order by b."latestActionDate" desc, b.id
    limit ${TOPIC_BILLS_SHOWN}`;
  if (!ids.length) return [];
  return db.stateBill.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    orderBy: [{ latestActionDate: "desc" }, { id: "asc" }],
    select: {
      id: true, state: true, identifier: true, title: true, kind: true, latestActionDate: true, latestActionText: true,
      passedLowerDate: true, passedUpperDate: true, signedDate: true, vetoedDate: true, becameLawDate: true,
      session: { select: { legislature: { select: { name: true, upperName: true, lowerName: true } } } },
    },
  });
}

/** The topic a state bill was sorted into, if it has been. */
export async function getStateBillTopic(billId: string): Promise<string | null> {
  "use cache";
  cacheLife("hours");
  return (await db.stateBillTopic.findUnique({ where: { billId }, select: { topic: true } }))?.topic ?? null;
}

/** How many articles a state bill's page lists. */
const STATE_NEWS_SHOWN = 8;

/**
 * Articles about a state bill from the outlets that cover its state, the ones
 * that name it most prominently first and the newest first among equals, with
 * how many there are in all. Passing mentions are left out, as for Congress.
 */
export async function getStateBillNews(billId: string) {
  "use cache";
  cacheLife("hours");
  const [articles, total] = await Promise.all([
    db.$queryRaw<{ url: string; headline: string; outlet: string; publishedAt: Date; by: string; matched: string; place: string }[]>`
      select * from (
        select distinct on (lower(a.headline)) a.id, a.url, a.headline, a.outlet, a."publishedAt", m.by, m.matched, m.place, m.weight
          from "StateNewsMention" m join "NewsArticle" a on a.id = m."articleId"
         where m."billId" = ${billId} and m.weight >= ${PASSING_BELOW}
         order by lower(a.headline), a."publishedAt", a.id
      ) listed
      order by weight desc, "publishedAt" desc, id
      limit ${STATE_NEWS_SHOWN}`,
    db.stateNewsMention.count({ where: { billId, weight: { gte: PASSING_BELOW } } }),
  ]);
  return { articles, total };
}
