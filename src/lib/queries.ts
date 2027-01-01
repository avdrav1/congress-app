/**
 * Read queries for the pages. Each is cached for a while: the underlying data
 * only changes when ingestion runs.
 */
import { cacheLife } from "next/cache";
import { PASSING_BELOW } from "./news";
import { congressRange, congressStartYear, currentCongress } from "./congress";
import { Prisma } from "../generated/prisma/client";
import { db } from "./db";
import { addDays, latestWeek, loadDigest, movedBills, parseWeek, weekKey } from "./digest";
import { buildFunnel, LAWMAKING_TYPES, STAGE_CODES, stageOf, type BillForFunnel } from "./funnel";
import { areasFor } from "./issues";
import { readBillNumber } from "./format";
import { enactedDates } from "./laws";
import { actionNamesCommittee, buildTimeline, countNear, giverKind, type GiverKind } from "./money";
import { amendmentAgreed, decodeLines, orderVersions, redline } from "./redline";
import { washingtonDay } from "./time";
import { billPartners, minShared, voteLists, type BillPartner, type VotePair } from "./works-with";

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
  present: true,
  notVoting: true,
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
      _count: { select: { cosponsors: true, actions: true, texts: true, provisions: true } },
    },
  });
  if (!bill) return null;
  // How far it got, for the measures that can become law; null for simple and concurrent resolutions.
  let stage: number | null = null;
  if ((LAWMAKING_TYPES as readonly string[]).includes(bill.type)) {
    const coded = await db.billAction.findMany({ where: { billId: id, actionCode: { in: [...STAGE_CODES] } }, select: { actionCode: true } });
    stage = stageOf(coded.flatMap((a) => (a.actionCode ? [a.actionCode] : [])), bill.lawNumber !== null);
  }
  return { ...bill, stage };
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
    select: { headline: true, points: true, versionType: true, versionDate: true, textUrl: true, parts: true },
  });
}

/**
 * The versions of a bill whose words are stored and can be compared, in the
 * order they were published.
 */
export async function getComparableVersions(billId: string) {
  "use cache";
  cacheLife("hours");
  const [texts, versions] = await Promise.all([
    db.billText.findMany({ where: { billId }, select: { url: true, code: true, versionType: true, lineCount: true } }),
    db.billVersion.findMany({ where: { billId }, select: { url: true, date: true } }),
  ]);
  const dates = new Map(versions.map((v) => [v.url, v.date]));
  return orderVersions(texts.map((t) => ({ ...t, date: dates.get(t.url) ?? null })));
}

/**
 * What changed between two stored versions of a bill, and the amendments the
 * record shows were agreed to between the two dates. Returns null when either
 * version is not stored; `diff` is null when the two differ too much to line up.
 */
export async function getRedline(billId: string, fromCode: string, toCode: string) {
  "use cache";
  cacheLife("hours");
  const versions = await getComparableVersions(billId);
  const from = versions.find((v) => v.code === fromCode);
  const to = versions.find((v) => v.code === toCode);
  if (!from || !to || from === to) return null;
  const bodies = await db.billText.findMany({ where: { url: { in: [from.url, to.url] } }, select: { url: true, body: true } });
  const body = (url: string) => decodeLines(bodies.find((b) => b.url === url)?.body ?? "");
  const diff = redline(body(from.url), body(to.url));

  const since = from.date ? washingtonDay(from.date) : null;
  const until = to.date ? washingtonDay(to.date) : null;
  const amendments = (
    await db.amendment.findMany({
      where: {
        billId,
        latestActionDate: { ...(since ? { gte: since } : {}), ...(until ? { lte: until } : {}) },
      },
      orderBy: [{ latestActionDate: "asc" }, { number: "asc" }],
      select: {
        id: true,
        type: true,
        number: true,
        chamber: true,
        purpose: true,
        description: true,
        latestActionDate: true,
        latestActionText: true,
        sponsor: { select: { bioguideId: true, fullName: true } },
      },
    })
  ).filter((a) => amendmentAgreed(a.latestActionText));
  return { from, to, diff, amendments };
}

/** Congresses with bills loaded, newest first. */
export async function getCongresses(): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  const rows = await db.congress.findMany({ where: { bills: { some: {} } }, orderBy: { number: "desc" }, select: { number: true } });
  return rows.map((r) => r.number);
}

/**
 * The Congress sitting now. A page reads it from here, not from the clock: a
 * page may not read the current time while it is being prerendered, and the
 * answer changes once in two years.
 */
export async function getCurrentCongress(): Promise<number> {
  "use cache";
  cacheLife("hours");
  return currentCongress();
}

/** How far the bills of one Congress got: overall, by subject and by committee. */
export async function getFunnel(congress: number) {
  "use cache";
  cacheLife("hours");
  const [bills, committees] = await Promise.all([
    db.$queryRaw<BillForFunnel[]>`
      select b."policyArea",
             b."lawNumber" is not null as law,
             coalesce((select array_agg(distinct a."actionCode") from "BillAction" a
                        where a."billId" = b.id and a."actionCode" = any(${[...STAGE_CODES]})), '{}') as codes,
             coalesce((select array_agg(c."committeeCode") from "BillCommittee" c where c."billId" = b.id), '{}') as committees
        from "Bill" b
       where b."congressNumber" = ${congress} and b.type = any(${[...LAWMAKING_TYPES]})`,
    db.committee.findMany({ select: { systemCode: true, name: true, chamber: true } }),
  ]);
  const funnel = buildFunnel(bills);
  const names = new Map(committees.map((c) => [c.systemCode, c]));
  return {
    congress,
    overall: funnel.overall,
    topics: funnel.topics,
    committees: funnel.committees.map((g) => ({
      ...g,
      name: names.get(g.key)?.name ?? g.key,
      chamber: names.get(g.key)?.chamber ?? null,
    })),
  };
}

export const BILLS_PER_PAGE = 25;

export interface BillSearch {
  /** Words from a title, or a bill number such as "H.R. 4405". Empty lists the latest to move. */
  query: string;
  /** One Congress, or null for every Congress on record. */
  congress: number | null;
  /** Only bills that became law. */
  laws: boolean;
  page: number;
}

/** The Congresses that have bills on record, newest first. */
export async function getBillCongresses(): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  const rows = await db.bill.groupBy({ by: ["congressNumber"], orderBy: { congressNumber: "desc" } });
  return rows.map((r) => r.congressNumber);
}

/**
 * Bills in Congress that match. A bill number finds that number in each
 * Congress, newest first. Words are looked for in titles: the closest title
 * first (a short title made of the words beats a long one that holds them),
 * then laws, then the latest to move. `more` says whether another page follows.
 */
export async function searchBills({ query, congress, laws, page }: BillSearch) {
  "use cache";
  cacheLife("hours");
  const q = query.trim().slice(0, 200);
  const skip = (Math.max(1, Math.min(page, 400)) - 1) * BILLS_PER_PAGE;
  const take = BILLS_PER_PAGE + 1;
  const where = { ...(congress ? { congressNumber: congress } : {}), ...(laws ? { lawNumber: { not: null } } : {}) };
  const select = {
    id: true, type: true, number: true, title: true, congressNumber: true, lawNumber: true, lawType: true,
    latestActionDate: true, latestActionText: true,
  } as const;
  const order = [{ latestActionDate: { sort: "desc", nulls: "last" } }, { id: "asc" }] as const;
  const paged = <T,>(rows: T[]) => ({ bills: rows.slice(0, BILLS_PER_PAGE), more: rows.length > BILLS_PER_PAGE });

  const numbered = readBillNumber(q);
  if (!q || numbered) {
    return paged(await db.bill.findMany({ where: { ...where, ...(numbered ?? {}) }, orderBy: [...order], skip, take, select }));
  }
  const hits = await db.$queryRaw<{ id: string }[]>`
    select b.id from "Bill" b, websearch_to_tsquery('english', ${q}) query
     where to_tsvector('english', b."title") @@ query
       and (${congress}::int is null or b."congressNumber" = ${congress})
       and (not ${laws} or b."lawNumber" is not null)
     order by (lower(b."title") = lower(${q})) desc,
              round(ts_rank(to_tsvector('english', b."title"), query, 2)::numeric, 3) desc,
              (b."lawNumber" is not null) desc, b."latestActionDate" desc nulls last, b.id
     offset ${skip} limit ${take}`;
  const rows = await db.bill.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return paged(hits.flatMap((h) => byId.get(h.id) ?? []));
}

const lawRow = { id: true, type: true, number: true, title: true, congressNumber: true, lawNumber: true, lawType: true, latestActionDate: true } as const;

/** The large laws that have been split into provisions, newest first, with how many provisions each has. */
export async function getOmnibusLaws() {
  "use cache";
  cacheLife("hours");
  const counts = await db.$queryRaw<{ billId: string; provisions: number; matched: number }[]>`
    select p."billId",
           count(*)::int as provisions,
           (count(*) filter (where exists (select 1 from "ProvisionMatch" m where m."provisionId" = p.id)))::int as matched
      from "Provision" p group by 1`;
  const laws = await db.bill.findMany({
    where: { id: { in: counts.map((c) => c.billId) } },
    orderBy: [{ latestActionDate: "desc" }, { id: "asc" }],
    select: lawRow,
  });
  const byId = new Map(counts.map((c) => [c.billId, c]));
  return laws.map((l) => ({ ...l, provisions: byId.get(l.id)?.provisions ?? 0, matched: byId.get(l.id)?.matched ?? 0 }));
}

/** Every provision of one law, without its words: enough to draw the table of contents. */
export async function getOmnibusOutline(billId: string) {
  "use cache";
  cacheLife("hours");
  const law = await db.bill.findUnique({ where: { id: billId }, select: { ...lawRow, sourceUrl: true } });
  if (!law) return null;
  const provisions = await db.provision.findMany({
    where: { billId },
    orderBy: { seq: "asc" },
    select: { seq: true, path: true, heading: true, textUrl: true, _count: { select: { matches: true } } },
  });
  if (!provisions.length) return null;
  return { law, textUrl: provisions[0].textUrl, provisions: provisions.map((p) => ({ seq: p.seq, path: p.path, heading: p.heading, matches: p._count.matches })) };
}

export interface ProvisionHit {
  billId: string;
  seq: number;
  heading: string;
  path: string[];
  /** A passage with the words searched for wrapped in « ». */
  snippet: string;
}

/** Full-text search over provisions, in one law or in all of them. Best matches first. */
export async function searchProvisions(query: string, billId: string | null): Promise<ProvisionHit[]> {
  "use cache";
  cacheLife("hours");
  const q = query.trim().slice(0, 200);
  if (!q) return [];
  return db.$queryRaw<ProvisionHit[]>`
    with q as (select websearch_to_tsquery('english', ${q}) as query),
    hits as (
      select p.id, p."billId", p.seq, p.heading, p.path, p.body,
             ts_rank(to_tsvector('english', p."heading" || ' ' || left(p."body", 300000)), q.query) as rank
        from "Provision" p, q
       where to_tsvector('english', p."heading" || ' ' || left(p."body", 300000)) @@ q.query
         and (${billId}::text is null or p."billId" = ${billId})
       order by rank desc, p."billId", p.seq
       limit 40)
    select h."billId", h.seq, h.heading, h.path,
           ts_headline('english', regexp_replace(left(h.body, 40000), '(^|\n)\d+[a-z]?\t', ' ', 'g'), q.query,
                       'MaxWords=40, MinWords=18, MaxFragments=1, StartSel=«, StopSel=»') as snippet
      from hits h, q
     order by h.rank desc, h."billId", h.seq`;
}

/** One provision with its words, the bills that share its wording, and its neighbours. */
export async function getProvision(billId: string, seq: number) {
  "use cache";
  cacheLife("hours");
  const provision = await db.provision.findUnique({
    where: { billId_seq: { billId, seq } },
    select: {
      seq: true,
      path: true,
      heading: true,
      body: true,
      textUrl: true,
      bill: { select: lawRow },
      matches: {
        orderBy: [{ ofProvision: "desc" }, { billId: "asc" }],
        select: {
          ofProvision: true,
          ofBill: true,
          bill: { select: { id: true, type: true, number: true, title: true, sponsor: { select: { bioguideId: true, fullName: true } } } },
        },
      },
    },
  });
  if (!provision) return null;
  const count = await db.provision.count({ where: { billId } });
  return { ...provision, lines: decodeLines(provision.body), count };
}

/** The large laws that share wording with a bill, with how many of their provisions do. */
export async function getLawsSharingWording(billId: string) {
  "use cache";
  cacheLife("hours");
  const rows = await db.$queryRaw<{ billId: string; provisions: number; first: number }[]>`
    select p."billId", count(*)::int as provisions, min(p.seq)::int as first
      from "ProvisionMatch" m join "Provision" p on p.id = m."provisionId"
     where m."billId" = ${billId} group by 1 order by 2 desc limit 5`;
  if (!rows.length) return [];
  const laws = await db.bill.findMany({ where: { id: { in: rows.map((r) => r.billId) } }, select: lawRow });
  return rows.flatMap((r) => {
    const law = laws.find((l) => l.id === r.billId);
    return law ? [{ ...r, law }] : [];
  });
}

/** How many days either side of a trade the page counts committee activity. */
export const TRADE_WINDOW_DAYS = 30;

/**
 * A member's money page: what their campaign raised, who gave, lobbying
 * reports that name bills they sponsored, their trades, and their work in
 * Congress month by month.
 */
export async function getMemberMoney(id: string) {
  "use cache";
  cacheLife("hours");
  const member = await db.member.findUnique({ where: { bioguideId: id }, select: memberCard });
  if (!member) return null;
  const congress = currentCongress();
  const cycle = congressStartYear(congress) + 1;
  const { start, end } = congressRange(congress);

  const [totals, gifts, seats, sponsored, voteMonths, trades, reports, lobbyQuarters, lobbying] = await Promise.all([
    db.campaignTotals.findUnique({ where: { memberId_cycle: { memberId: id, cycle } } }),
    db.contribution.findMany({
      where: { memberId: id, cycle },
      select: { date: true, amount: true, committee: { select: { id: true, name: true, type: true, designation: true, orgType: true, connectedOrg: true } } },
    }),
    db.committeeSeat.findMany({ where: { memberId: id }, orderBy: { committeeName: "asc" }, select: { committeeId: true, committeeName: true } }),
    db.bill.findMany({ where: { sponsorId: id, congressNumber: congress }, select: { id: true, type: true, number: true, title: true, introducedDate: true } }),
    db.$queryRaw<{ month: string; votes: number }[]>`
      select to_char(v."votedAt" at time zone 'America/New_York', 'YYYY-MM') as month, count(*)::int as votes
        from "VotePosition" p join "Vote" v on v.id = p."voteId"
       where p."memberId" = ${id} and v."congressNumber" = ${congress} and p.cast <> 'NOT_VOTING'
       group by 1`,
    db.stockTrade.findMany({
      where: { memberId: id, tradeDate: { gte: start } },
      orderBy: [{ tradeDate: "desc" }, { docId: "asc" }, { seq: "asc" }],
      select: {
        id: true, owner: true, asset: true, ticker: true, kind: true, partial: true, tradeDate: true, notifiedDate: true,
        amountLow: true, amountHigh: true, report: { select: { url: true, filedDate: true } },
      },
    }),
    db.tradeReport.findMany({ where: { memberId: id }, orderBy: { filedDate: "desc" }, select: { docId: true, filedDate: true, electronic: true, url: true } }),
    db.lobbyingFiling.groupBy({ by: ["year", "quarter"], _count: true }),
    db.$queryRaw<{ billId: string; client: string; year: number; quarter: number; reports: number }[]>`
      select lb."billId", f.client, f.year, f.quarter, count(*)::int as reports
        from "LobbyingBill" lb join "LobbyingFiling" f on f.id = lb."filingId" join "Bill" b on b.id = lb."billId"
       where b."sponsorId" = ${id} and b."congressNumber" = ${congress}
       group by 1, 2, 3, 4`,
  ]);

  // Bills reported by a committee this member sits on. Seats are known only as they stand today.
  const codes = seats.map((s) => `${s.committeeId.toLowerCase()}00`);
  const committeeActions = codes.length
    ? await db.billAction.findMany({
        where: {
          actionCode: { in: ["5000", "14000", "H12100"] },
          bill: { congressNumber: congress, committees: { some: { committeeCode: { in: codes } } } },
        },
        orderBy: { actionDate: "desc" },
        select: {
          actionDate: true, text: true,
          bill: { select: { id: true, type: true, number: true, title: true, committees: { where: { committeeCode: { in: codes } }, select: { committee: { select: { name: true } } } } } },
        },
      })
    : [];
  const seen = new Set<string>();
  const reported = committeeActions.flatMap((a) => {
    const by = a.bill.committees.find((c) => actionNamesCommittee(a.text, c.committee.name));
    if (!by || seen.has(a.bill.id)) return [];
    seen.add(a.bill.id);
    return [{ date: a.actionDate, committee: by.committee.name, bill: { id: a.bill.id, type: a.bill.type, number: a.bill.number, title: a.bill.title } }];
  });

  // Who gave, by kind of committee and by committee.
  const kinds = new Map<GiverKind, { total: number; gifts: number }>();
  const givers = new Map<string, { id: string; name: string; sponsor: string | null; kind: GiverKind; total: number; gifts: number }>();
  for (const g of gifts) {
    const kind = giverKind(g.committee);
    const k = kinds.get(kind) ?? { total: 0, gifts: 0 };
    k.total += g.amount;
    k.gifts++;
    kinds.set(kind, k);
    const c = givers.get(g.committee.id) ?? { id: g.committee.id, name: g.committee.name, sponsor: g.committee.connectedOrg, kind, total: 0, gifts: 0 };
    c.total += g.amount;
    c.gifts++;
    givers.set(g.committee.id, c);
  }
  const itemized = gifts.reduce((n, g) => n + g.amount, 0);

  // Lobbying reports that name a bill this member sponsored.
  const lobbyingByQuarter: Record<string, number> = {};
  for (const q of lobbyQuarters) lobbyingByQuarter[`${q.year}-${q.quarter}`] = 0;
  const lobbiedBills = new Map<string, { reports: number; clients: Map<string, number> }>();
  for (const row of lobbying) {
    lobbyingByQuarter[`${row.year}-${row.quarter}`] = (lobbyingByQuarter[`${row.year}-${row.quarter}`] ?? 0) + row.reports;
    const b = lobbiedBills.get(row.billId) ?? { reports: 0, clients: new Map<string, number>() };
    b.reports += row.reports;
    b.clients.set(row.client, (b.clients.get(row.client) ?? 0) + row.reports);
    lobbiedBills.set(row.billId, b);
  }
  const lobbied = [...lobbiedBills]
    .flatMap(([billId, v]) => {
      const bill = sponsored.find((b) => b.id === billId);
      const clients = [...v.clients].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      return bill ? [{ bill, reports: v.reports, clientCount: clients.length, clients: clients.slice(0, 6).map(([name]) => name) }] : [];
    })
    .sort((a, b) => b.reports - a.reports || a.bill.number - b.bill.number);

  const today = washingtonDay(new Date());
  const lastMonth = today < end ? today : new Date(end.getTime() - 86_400_000);
  const timeline = buildTimeline({
    start,
    end: lastMonth,
    contributions: gifts,
    votes: Object.fromEntries(voteMonths.map((v) => [v.month, v.votes])),
    introduced: sponsored.flatMap((b) => (b.introducedDate ? [b.introducedDate] : [])),
    reported: reported.map((r) => r.date),
    trades: trades.map((t) => t.tradeDate),
    lobbying: lobbyingByQuarter,
  });
  const reportedDates = reported.map((r) => r.date);

  return {
    member,
    congress,
    cycle,
    totals,
    itemized,
    giftCount: gifts.length,
    latestGift: gifts.reduce<Date | null>((d, g) => (!d || g.date > d ? g.date : d), null),
    kinds: [...kinds].map(([kind, v]) => ({ kind, ...v })).sort((a, b) => b.total - a.total),
    givers: [...givers.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 20),
    giverCount: givers.size,
    seats,
    reported: reported.slice(0, 12),
    reportedCount: reported.length,
    lobbied: lobbied.slice(0, 15),
    lobbiedCount: lobbied.length,
    lobbyingQuarters: lobbyQuarters.map((q) => ({ year: q.year, quarter: q.quarter })).sort((a, b) => a.year - b.year || a.quarter - b.quarter),
    trades: trades.slice(0, 60).map((t) => ({ ...t, near: countNear(t.tradeDate, reportedDates, TRADE_WINDOW_DAYS) })),
    tradeCount: trades.length,
    paperReports: reports.filter((r) => !r.electronic),
    reportCount: reports.length,
    timeline,
  };
}

/** Lobbying reports that name a bill: how many, and for which clients. */
export async function getBillLobbying(billId: string) {
  "use cache";
  cacheLife("hours");
  const rows = await db.$queryRaw<{ client: string; reports: number; first: Date; url: string }[]>`
    select f.client, count(*)::int as reports, min(f."postedAt") as first, min(f.url) as url
      from "LobbyingBill" lb join "LobbyingFiling" f on f.id = lb."filingId"
     where lb."billId" = ${billId} group by 1 order by 2 desc, 1 limit 200`;
  return { clients: rows.slice(0, 12), clientCount: rows.length, reports: rows.reduce((n, r) => n + r.reports, 0) };
}

/** How many articles a bill page lists. */
const NEWS_SHOWN = 8;

/**
 * Articles about a bill: those that name it most prominently first (in the
 * headline, then the summary, then early and often in the text), the newest
 * first among equals, with how many there are in all. An article that only
 * mentions the bill in passing is left out.
 */
export async function getBillNews(billId: string) {
  "use cache";
  cacheLife("hours");
  const [articles, total] = await Promise.all([
    // One outlet often reprints another's article under the same headline; the earliest printing is the one listed.
    db.$queryRaw<{ url: string; headline: string; outlet: string; kind: string; publishedAt: Date; by: string; matched: string; place: string }[]>`
      select * from (
        select distinct on (lower(a.headline)) a.id, a.url, a.headline, a.outlet, a.kind, a."publishedAt", m.by, m.matched, m.place, m.weight
          from "NewsMention" m join "NewsArticle" a on a.id = m."articleId"
         where m."billId" = ${billId} and m.weight >= ${PASSING_BELOW}
         order by lower(a.headline), a."publishedAt", a.id
      ) listed
      order by weight desc, "publishedAt" desc, id
      limit ${NEWS_SHOWN}`,
    db.newsMention.count({ where: { billId, weight: { gte: PASSING_BELOW } } }),
  ]);
  return { articles, total };
}

/**
 * Who a member works with in the sitting Congress: colleagues who sign on to
 * each other's bills, and colleagues who vote the same way.
 */
export async function getWorksWith(id: string) {
  "use cache";
  cacheLife("hours");
  const member = await db.member.findUnique({ where: { bioguideId: id }, select: memberCard });
  if (!member) return null;
  const congress = currentCongress();

  const [votePairs, ownVotes, signedMine, signedTheirs, sponsoredCount] = await Promise.all([
    db.$queryRaw<{ memberId: string; both: number; same: number }[]>`
      select o."memberId", count(*)::int as both, (count(*) filter (where o.cast = p.cast))::int as same
        from "VotePosition" p
        join "Vote" v on v.id = p."voteId"
        join "VotePosition" o on o."voteId" = p."voteId" and o."memberId" <> p."memberId"
       where p."memberId" = ${id} and v."congressNumber" = ${congress}
         and p.cast in ('YEA', 'NAY') and o.cast in ('YEA', 'NAY')
       group by 1`,
    db.votePosition.count({ where: { memberId: id, cast: { in: ["YEA", "NAY"] }, vote: { congressNumber: congress } } }),
    db.$queryRaw<{ memberId: string; bills: number }[]>`
      select c."memberId", count(*)::int as bills
        from "Cosponsorship" c join "Bill" b on b.id = c."billId"
       where b."sponsorId" = ${id} and b."congressNumber" = ${congress} and c."withdrawnDate" is null and c."memberId" <> ${id}
       group by 1`,
    db.$queryRaw<{ memberId: string; bills: number }[]>`
      select b."sponsorId" as "memberId", count(*)::int as bills
        from "Cosponsorship" c join "Bill" b on b.id = c."billId"
       where c."memberId" = ${id} and b."congressNumber" = ${congress} and c."withdrawnDate" is null
         and b."sponsorId" is not null and b."sponsorId" <> ${id}
       group by 1`,
    db.bill.count({ where: { sponsorId: id, congressNumber: congress } }),
  ]);

  const ids = new Set([...votePairs, ...signedMine, ...signedTheirs].map((r) => r.memberId));
  const people = new Map(
    (await db.member.findMany({ where: { bioguideId: { in: [...ids] } }, select: memberCard })).map((m) => [m.bioguideId, m]),
  );
  const partyOf = (memberId: string) => people.get(memberId)?.party ?? null;
  const other = (memberId: string) => partyOf(memberId) !== member.party;

  const lists = voteLists(
    votePairs.filter((p) => people.has(p.memberId)).map((p) => ({ ...p, party: partyOf(p.memberId) })),
    member.party,
    ownVotes,
  );
  const withCard = (rows: VotePair[]) => rows.map((r) => ({ ...r, member: people.get(r.memberId)! }));

  const partners = billPartners(signedMine, signedTheirs).filter((p) => people.has(p.memberId));
  const partnerRow = (p: BillPartner) => ({ ...p, member: people.get(p.memberId)! });
  const sum = (rows: { memberId: string; bills: number }[], keep: (id: string) => boolean) =>
    rows.reduce((n, r) => n + (keep(r.memberId) ? r.bills : 0), 0);

  return {
    member,
    congress,
    ownVotes,
    minShared: minShared(ownVotes),
    votes: {
      compared: lists.compared,
      byParty: lists.byParty,
      otherMost: withCard(lists.otherMost),
      ownLeast: withCard(lists.ownLeast),
      most: withCard(lists.most),
      least: withCard(lists.least),
    },
    sponsoredCount,
    /** Bills this member signed on to, and how many of those a member of another party introduced. */
    signedOn: sum(signedTheirs, () => true),
    signedOnOther: sum(signedTheirs, other),
    /** Signatures on this member's bills, and how many came from members of another party. */
    signatures: sum(signedMine, () => true),
    signaturesOther: sum(signedMine, other),
    signers: signedMine.length,
    partnerCount: partners.length,
    partners: partners.slice(0, 15).map(partnerRow),
    partnersOther: partners.filter((p) => other(p.memberId)).slice(0, 10).map(partnerRow),
  };
}

/** Two members side by side: bills each backed for the other, and roll calls where they differed. */
export async function getPair(id: string, otherId: string) {
  "use cache";
  cacheLife("hours");
  if (id === otherId) return null;
  const [a, b] = await Promise.all([
    db.member.findUnique({ where: { bioguideId: id }, select: memberCard }),
    db.member.findUnique({ where: { bioguideId: otherId }, select: memberCard }),
  ]);
  if (!a || !b) return null;
  const congress = currentCongress();
  const billRow = { id: true, type: true, number: true, title: true, introducedDate: true } as const;
  const backed = (sponsor: string, signer: string) => ({
    where: { sponsorId: sponsor, congressNumber: congress, cosponsors: { some: { memberId: signer, withdrawnDate: null } } },
  });

  const [[tally], differed, aBills, aCount, bBills, bCount, [third]] = await Promise.all([
    db.$queryRaw<{ both: number; same: number }[]>`
      select count(*)::int as both, (count(*) filter (where o.cast = p.cast))::int as same
        from "VotePosition" p
        join "Vote" v on v.id = p."voteId"
        join "VotePosition" o on o."voteId" = p."voteId"
       where p."memberId" = ${id} and o."memberId" = ${otherId} and v."congressNumber" = ${congress}
         and p.cast in ('YEA', 'NAY') and o.cast in ('YEA', 'NAY')`,
    db.vote.findMany({
      where: {
        congressNumber: congress,
        OR: [
          { AND: [{ positions: { some: { memberId: id, cast: "YEA" } } }, { positions: { some: { memberId: otherId, cast: "NAY" } } }] },
          { AND: [{ positions: { some: { memberId: id, cast: "NAY" } } }, { positions: { some: { memberId: otherId, cast: "YEA" } } }] },
        ],
      },
      orderBy: { votedAt: "desc" },
      take: 12,
      select: {
        ...voteRow,
        positions: { where: { memberId: { in: [id, otherId] } }, select: { memberId: true, cast: true, rawCast: true } },
      },
    }),
    db.bill.findMany({ ...backed(id, otherId), orderBy: [{ introducedDate: "desc" }, { number: "desc" }], take: 12, select: billRow }),
    db.bill.count(backed(id, otherId)),
    db.bill.findMany({ ...backed(otherId, id), orderBy: [{ introducedDate: "desc" }, { number: "desc" }], take: 12, select: billRow }),
    db.bill.count(backed(otherId, id)),
    db.$queryRaw<{ bills: number }[]>`
      select count(*)::int as bills
        from "Cosponsorship" x
        join "Cosponsorship" y on y."billId" = x."billId"
        join "Bill" b on b.id = x."billId"
       where x."memberId" = ${id} and y."memberId" = ${otherId} and b."congressNumber" = ${congress}
         and x."withdrawnDate" is null and y."withdrawnDate" is null`,
  ]);

  return {
    a,
    b,
    congress,
    both: tally?.both ?? 0,
    same: tally?.same ?? 0,
    differed,
    aBills,
    aCount,
    bBills,
    bCount,
    bothSigned: third?.bills ?? 0,
  };
}

const remarkRow = { id: true, date: true, section: true, title: true, citation: true, url: true, excerpt: true, words: true } as const;
const billName = { id: true, type: true, number: true, title: true } as const;
const voteOnBill = { ...voteRow, billId: true } as const;

/**
 * What a member said on the floor about bills, each beside their own votes on
 * that bill. Bills that have had a roll call come first.
 */
export async function getMemberSaid(id: string) {
  "use cache";
  cacheLife("hours");
  const member = await db.member.findUnique({ where: { bioguideId: id }, select: memberCard });
  if (!member) return null;
  const congress = currentCongress();
  const remarks = await db.remark.findMany({
    where: { memberId: id, date: { gte: congressRange(congress).start } },
    orderBy: [{ date: "desc" }, { id: "asc" }],
    select: { ...remarkRow, bills: { select: { bill: { select: billName } } } },
  });
  const billIds = [...new Set(remarks.flatMap((r) => r.bills.map((b) => b.bill.id)))];
  const [positions, loaded] = await Promise.all([
    db.votePosition.findMany({
      where: { memberId: id, vote: { billId: { in: billIds } } },
      orderBy: { vote: { votedAt: "desc" } },
      select: { cast: true, rawCast: true, vote: { select: voteOnBill } },
    }),
    db.remark.aggregate({ _max: { date: true } }),
  ]);

  const entries = billIds.map((billId) => {
    const mine = remarks.filter((r) => r.bills.some((b) => b.bill.id === billId));
    return {
      bill: mine[0].bills.find((b) => b.bill.id === billId)!.bill,
      remarks: mine.map((r) => ({ ...r, bills: undefined })),
      votes: positions.filter((p) => p.vote.billId === billId),
    };
  });
  // Remarks are already newest first, so bills are too; a stable sort keeps that order within each group.
  entries.sort((a, b) => Number(b.votes.length > 0) - Number(a.votes.length > 0));
  return {
    member,
    congress,
    remarkCount: remarks.length,
    billCount: entries.length,
    withVotes: entries.filter((e) => e.votes.length > 0).length,
    entries: entries.slice(0, 40),
    loadedTo: loaded._max.date,
  };
}

/** What members said on the floor about one bill, each beside their own votes on it. */
export async function getBillSaid(billId: string) {
  "use cache";
  cacheLife("hours");
  const bill = await db.bill.findUnique({ where: { id: billId }, select: billName });
  if (!bill) return null;
  const remarks = await db.remark.findMany({
    where: { bills: { some: { billId } } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    select: { ...remarkRow, member: { select: memberCard } },
  });
  const memberIds = [...new Set(remarks.map((r) => r.member.bioguideId))];
  const [positions, rollCalls] = await Promise.all([
    db.votePosition.findMany({
      where: { memberId: { in: memberIds }, vote: { billId } },
      orderBy: { vote: { votedAt: "desc" } },
      select: { memberId: true, cast: true, rawCast: true, vote: { select: voteOnBill } },
    }),
    db.vote.count({ where: { billId } }),
  ]);
  const entries = memberIds.map((memberId) => {
    const mine = remarks.filter((r) => r.member.bioguideId === memberId);
    return {
      member: mine[0].member,
      remarks: mine.map((r) => ({ ...r, member: undefined })).reverse(),
      votes: positions.filter((p) => p.memberId === memberId),
    };
  });
  return { bill, rollCalls, remarkCount: remarks.length, memberCount: entries.length, entries: entries.slice(0, 80) };
}

/** How many members' floor remarks are on record for a bill. */
export async function countBillSaid(billId: string): Promise<number> {
  "use cache";
  cacheLife("hours");
  const rows = await db.remark.findMany({ where: { bills: { some: { billId } } }, distinct: ["memberId"], select: { memberId: true } });
  return rows.length;
}

export interface HearingHit {
  hearingId: string;
  seq: number;
  speaker: string;
  memberId: string | null;
  memberName: string | null;
  title: string;
  heldDate: Date | null;
  committeeName: string | null;
  snippet: string;
}

/**
 * Searches what was said at hearings. `who` set to "members" keeps only turns
 * attributed to a member; `hearingId` keeps the search to one hearing.
 */
export async function searchHearings(query: string, who: "all" | "members", hearingId: string | null): Promise<HearingHit[]> {
  "use cache";
  cacheLife("hours");
  const q = query.trim().slice(0, 200);
  if (!q) return [];
  return db.$queryRaw<HearingHit[]>`
    with q as (select websearch_to_tsquery('english', ${q}) as query),
    hits as (
      select t.id, t."hearingId", t.seq, t.speaker, t."memberId", t.body,
             ts_rank(to_tsvector('english', left(t.body, 200000)), q.query) as rank
        from "HearingTurn" t, q
       where to_tsvector('english', left(t.body, 200000)) @@ q.query
         and (${hearingId}::text is null or t."hearingId" = ${hearingId})
         and (${who} = 'all' or t."memberId" is not null)
       order by rank desc, t.id
       limit 40)
    select h."hearingId", h.seq, h.speaker, h."memberId", m."fullName" as "memberName",
           g.title, g."heldDate", g."committeeName",
           ts_headline('english', left(h.body, 40000), q.query, 'MaxWords=45, MinWords=20, MaxFragments=1, StartSel=«, StopSel=»') as snippet
      from hits h join "Hearing" g on g.id = h."hearingId" left join "Member" m on m."bioguideId" = h."memberId", q
     order by h.rank desc, g."heldDate" desc nulls last, h.seq`;
}

const hearingRow = { id: true, title: true, heldDate: true, chamber: true, committeeName: true, witnesses: true, words: true } as const;

/** Hearings whose title, committee or witness list has the words searched for. */
export async function searchHearingList(query: string) {
  "use cache";
  cacheLife("hours");
  const q = query.trim().slice(0, 200);
  if (!q) return [];
  const ids = await db.$queryRaw<{ id: string }[]>`
    select g.id from "Hearing" g, websearch_to_tsquery('english', ${q}) query
     where to_tsvector('english', g.title || ' ' || coalesce(g."committeeName", '') || ' ' || array_to_string(g.witnesses, ' ')) @@ query
     order by g."heldDate" desc nulls last limit 15`;
  const rows = await db.hearing.findMany({ where: { id: { in: ids.map((r) => r.id) } }, select: hearingRow });
  return ids.flatMap((r) => rows.filter((h) => h.id === r.id));
}

/** The hearings loaded: how many, the dates they span, and the latest. */
export async function getHearings() {
  "use cache";
  cacheLife("hours");
  const congress = currentCongress();
  const [count, span, latest] = await Promise.all([
    db.hearing.count({ where: { congressNumber: congress } }),
    db.hearing.aggregate({ where: { congressNumber: congress }, _min: { heldDate: true }, _max: { heldDate: true } }),
    db.hearing.findMany({ where: { congressNumber: congress }, orderBy: [{ heldDate: { sort: "desc", nulls: "last" } }, { id: "asc" }], take: 30, select: hearingRow }),
  ]);
  return { congress, count, from: span._min.heldDate, to: span._max.heldDate, latest };
}

/** One hearing: who was listed as present, who spoke and how much, and the witnesses. */
export async function getHearing(id: string) {
  "use cache";
  cacheLife("hours");
  const hearing = await db.hearing.findUnique({ where: { id }, select: { ...hearingRow, listsPresent: true, url: true, congressNumber: true } });
  if (!hearing) return null;
  const [members, others] = await Promise.all([
    db.hearingMember.findMany({
      where: { hearingId: id },
      orderBy: [{ words: "desc" }, { memberId: "asc" }],
      select: { present: true, turns: true, words: true, member: { select: memberCard } },
    }),
    db.$queryRaw<{ speaker: string; turns: number; words: number }[]>`
      select speaker, count(*)::int as turns, sum(array_length(regexp_split_to_array(trim(body), '\\s+'), 1))::int as words
        from "HearingTurn" where "hearingId" = ${id} and "memberId" is null
       group by 1 order by 3 desc limit 40`,
  ]);
  return { hearing, members, others };
}

/** One turn of a hearing with the turns either side of it. */
export async function getHearingPassage(id: string, seq: number) {
  "use cache";
  cacheLife("hours");
  return db.hearingTurn.findMany({
    where: { hearingId: id, seq: { gte: seq - 2, lte: seq + 2 } },
    orderBy: { seq: "asc" },
    select: { seq: true, speaker: true, body: true, member: { select: { bioguideId: true, fullName: true } } },
  });
}

/** The hearings a member was listed at or spoke in, latest first. */
export async function getMemberHearings(id: string) {
  "use cache";
  cacheLife("hours");
  const member = await db.member.findUnique({ where: { bioguideId: id }, select: memberCard });
  if (!member) return null;
  const congress = currentCongress();
  const [rows, loaded] = await Promise.all([
    db.hearingMember.findMany({
      where: { memberId: id, hearing: { congressNumber: congress } },
      orderBy: [{ hearing: { heldDate: { sort: "desc", nulls: "last" } } }, { hearingId: "asc" }],
      select: { present: true, turns: true, words: true, hearing: { select: { ...hearingRow, listsPresent: true } } },
    }),
    db.hearing.aggregate({ where: { congressNumber: congress }, _max: { heldDate: true }, _count: true }),
  ]);
  return {
    member,
    congress,
    rows: rows.slice(0, 120),
    count: rows.length,
    spokeIn: rows.filter((r) => r.turns > 0).length,
    words: rows.reduce((n, r) => n + r.words, 0),
    loadedTo: loaded._max.heldDate,
    loadedCount: loaded._count,
  };
}

const enactedRow = { id: true, type: true, number: true, title: true, lawNumber: true, latestActionDate: true, congressNumber: true } as const;

/** What happened after a bill became law: rules that cite it, and spending tracked under it by district. */
export async function getLawAfter(billId: string) {
  "use cache";
  cacheLife("hours");
  const bill = await db.bill.findUnique({ where: { id: billId }, select: { ...enactedRow, lawType: true } });
  if (!bill || !bill.lawNumber) return null;
  const [rules, ruleTypes, read, total, districts, top] = await Promise.all([
    db.regulation.findMany({
      where: { laws: { some: { billId } } },
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      take: 60,
      select: { id: true, type: true, title: true, agencies: true, publishedAt: true, url: true },
    }),
    db.regulation.groupBy({ by: ["type"], where: { laws: { some: { billId } } }, _count: true }),
    db.lawSpendingRead.findUnique({ where: { billId } }),
    db.lawSpending.aggregate({ where: { billId }, _sum: { obligated: true, outlays: true } }),
    db.lawSpending.count({ where: { billId, district: { not: null } } }),
    db.lawSpending.findMany({ where: { billId, district: { not: null } }, orderBy: { obligated: "desc" }, take: 20 }),
  ]);
  // Every district's figure, for the map.
  const byDistrict = read ? await db.lawSpending.findMany({ where: { billId, district: { not: null } }, select: { state: true, district: true, obligated: true } }) : [];
  const unplaced = await db.lawSpending.aggregate({ where: { billId, district: null }, _sum: { obligated: true } });
  const enacted = (await enactedDates(db, [billId])).get(billId) ?? null;
  return {
    bill,
    enacted,
    rules,
    finalRules: ruleTypes.find((t) => t.type === "Rule")?._count ?? 0,
    proposedRules: ruleTypes.find((t) => t.type === "Proposed Rule")?._count ?? 0,
    spending: read
      ? {
          readAt: read.readAt,
          obligated: Number(total._sum.obligated ?? 0),
          outlays: Number(total._sum.outlays ?? 0),
          unplaced: Number(unplaced._sum.obligated ?? 0),
          districts,
          top: top.map((r) => ({ state: r.state!, district: r.district!, obligated: Number(r.obligated), outlays: Number(r.outlays) })),
          byDistrict: Object.fromEntries(byDistrict.map((r) => [`${r.state}-${r.district}`, Number(r.obligated)])) as Record<string, number>,
        }
      : null,
  };
}

/** Spending under one law in one district. */
export async function getLawSpendingIn(billId: string, state: string, district: number) {
  "use cache";
  cacheLife("hours");
  const row = await db.lawSpending.findFirst({ where: { billId, state, district } });
  return row ? { obligated: Number(row.obligated), outlays: Number(row.outlays) } : null;
}

/** Laws with something to show after passage: tracked spending (any Congress) and rules that cite them (this Congress). */
export async function getLawsAfter() {
  "use cache";
  cacheLife("hours");
  const congress = currentCongress();
  const [tracked, sums, cited] = await Promise.all([
    db.lawSpendingRead.findMany({ select: { readAt: true, bill: { select: enactedRow } } }),
    db.lawSpending.groupBy({ by: ["billId"], _sum: { obligated: true, outlays: true } }),
    db.$queryRaw<{ billId: string; rules: number; latest: Date }[]>`
      select l."billId", count(*)::int as rules, max(r."publishedAt") as latest
        from "RegulationLaw" l join "Regulation" r on r.id = l."regulationId" join "Bill" b on b.id = l."billId"
       where b."congressNumber" = ${congress}
       group by 1 order by 2 desc`,
  ]);
  const citedBills = await db.bill.findMany({ where: { id: { in: cited.map((c) => c.billId) } }, select: enactedRow });
  const sumOf = new Map(sums.map((s) => [s.billId, s._sum]));
  const enacted = await enactedDates(db, [...tracked.map((t) => t.bill.id), ...citedBills.map((b) => b.id)]);
  const when = (b: { id: string; latestActionDate: Date | null }) => enacted.get(b.id) ?? b.latestActionDate;
  return {
    congress,
    spending: tracked
      .map((t) => ({ bill: t.bill, enacted: when(t.bill), obligated: Number(sumOf.get(t.bill.id)?.obligated ?? 0), outlays: Number(sumOf.get(t.bill.id)?.outlays ?? 0) }))
      .filter((t) => t.obligated !== 0 || t.outlays !== 0)
      .sort((a, b) => b.obligated - a.obligated),
    readAt: tracked.reduce<Date | null>((latest, t) => (!latest || t.readAt > latest ? t.readAt : latest), null),
    cited: cited.flatMap((c) => {
      const bill = citedBills.find((b) => b.id === c.billId);
      return bill ? [{ bill, enacted: when(bill), rules: c.rules, latest: c.latest }] : [];
    }),
  };
}

/** Spending in one district under every tracked law, largest first. */
export async function getDistrictSpending(state: string, district: number) {
  "use cache";
  cacheLife("hours");
  const rows = await db.lawSpending.findMany({ where: { state, district }, orderBy: { obligated: "desc" }, select: { obligated: true, outlays: true, bill: { select: enactedRow } } });
  return rows.map((r) => ({ bill: r.bill, obligated: Number(r.obligated), outlays: Number(r.outlays) }));
}

export const NEWS_PER_PAGE = 40;
export type NewsScope = "all" | "congress" | "states";

export interface NewsRow {
  id: number;
  url: string;
  headline: string;
  outlet: string;
  publishedAt: Date;
  /** Bills in Congress the article names prominently. */
  bills: { id: string; type: string; number: number; title: string }[];
  /** State bills it names prominently. */
  stateBills: { id: string; state: string; identifier: string; title: string }[];
}

/**
 * Every article that names a bill prominently, the newest first, a page at a
 * time, with the bills each names. An article reprinted under the same
 * headline is listed once, at its earliest printing.
 */
export async function getNewsPage(page: number, scope: NewsScope): Promise<{ rows: NewsRow[]; more: boolean }> {
  "use cache";
  cacheLife("hours");
  const federal = Prisma.sql`exists (select 1 from "NewsMention" m where m."articleId" = a.id and m.weight >= ${PASSING_BELOW})`;
  const state = Prisma.sql`exists (select 1 from "StateNewsMention" m where m."articleId" = a.id and m.weight >= ${PASSING_BELOW})`;
  const listed = scope === "congress" ? federal : scope === "states" ? state : Prisma.sql`(${federal} or ${state})`;
  const articles = await db.$queryRaw<{ id: number; url: string; headline: string; outlet: string; publishedAt: Date }[]>`
    select * from (
      select distinct on (lower(a.headline)) a.id, a.url, a.headline, a.outlet, a."publishedAt"
        from "NewsArticle" a where ${listed}
       order by lower(a.headline), a."publishedAt", a.id
    ) once
    order by "publishedAt" desc, id desc
    limit ${NEWS_PER_PAGE + 1} offset ${(page - 1) * NEWS_PER_PAGE}`;
  const shown = articles.slice(0, NEWS_PER_PAGE);
  const ids = shown.map((a) => a.id);
  const [mentions, stateMentions] = await Promise.all([
    scope === "states"
      ? []
      : db.newsMention.findMany({
          where: { articleId: { in: ids }, weight: { gte: PASSING_BELOW } },
          orderBy: { weight: "desc" },
          select: { articleId: true, bill: { select: { id: true, type: true, number: true, title: true } } },
        }),
    scope === "congress"
      ? []
      : db.stateNewsMention.findMany({
          where: { articleId: { in: ids }, weight: { gte: PASSING_BELOW } },
          orderBy: { weight: "desc" },
          select: { articleId: true, bill: { select: { id: true, state: true, identifier: true, title: true } } },
        }),
  ]);
  return {
    rows: shown.map((a) => ({
      ...a,
      bills: mentions.filter((m) => m.articleId === a.id).map((m) => m.bill),
      stateBills: stateMentions.filter((m) => m.articleId === a.id).map((m) => m.bill),
    })),
    more: articles.length > NEWS_PER_PAGE,
  };
}
