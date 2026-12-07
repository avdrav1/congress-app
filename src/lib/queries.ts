/**
 * Read queries for the pages. Each is cached for a while: the underlying data
 * only changes when ingestion runs.
 */
import { cacheLife } from "next/cache";
import { currentCongress } from "./congress";
import { db } from "./db";
import { addDays, latestWeek, loadDigest, movedBills, parseWeek, weekKey } from "./digest";
import { buildFunnel, LAWMAKING_TYPES, STAGE_CODES, type BillForFunnel } from "./funnel";
import { areasFor } from "./issues";
import { amendmentAgreed, decodeLines, orderVersions, redline } from "./redline";
import { washingtonDay } from "./time";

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
      _count: { select: { cosponsors: true, actions: true, texts: true, provisions: true } },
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
