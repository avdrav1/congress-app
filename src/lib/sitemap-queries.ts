/** What goes in each sitemap file. Read straight from the database each time: crawlers ask seldom, and the lists must not go stale. */
import { db } from "./db";
import { SITEMAP_CHUNK, type SitemapCounts, type SitemapEntry, type SitemapKind } from "./sitemap";
import { legislatorPath } from "./state-facts";
import { getStateTopicCells } from "./state-queries";
import { coverage, statePath, STATE_TOPICS } from "./state-topics";

/**
 * State bills are listed only when there is something on the page to read: the
 * bill passed a chamber and has moved since the start of last year, or it has a
 * plain-English summary. The rest, some 700,000 titles with a status, would
 * only thin the site out in a search engine's eyes.
 */
const sinceLastYear = () => new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1));

export async function sitemapCounts(): Promise<SitemapCounts> {
  const [bills, stateBills] = await Promise.all([
    db.bill.count(),
    db.$queryRaw<{ n: bigint }[]>`
      select count(*) as n from "StateBill" b
      where b.kind = 'bill' and (
        (b."latestActionDate" >= ${sinceLastYear()} and (b."passedLowerDate" is not null or b."passedUpperDate" is not null or b."signedDate" is not null or b."becameLawDate" is not null))
        or exists (select 1 from "StateBillSummary" s where s."billId" = b.id))`,
  ]);
  return { bills, stateBills: Number(stateBills[0]?.n ?? 0) };
}

const STATIC_PAGES = ["/", "/bills", "/digest", "/funnel", "/omnibus", "/hearings", "/laws", "/state/bills", "/state/topics", "/news", "/trailer"];
/** A sitting member's further pages. */
const MEMBER_PAGES = ["money", "works-with", "said", "hearings"];

export async function sitemapEntries(kind: SitemapKind, chunk: number): Promise<SitemapEntry[]> {
  const skip = chunk * SITEMAP_CHUNK;
  switch (kind) {
    case "pages": {
      const [laws, cells] = await Promise.all([db.provision.findMany({ distinct: ["billId"], select: { billId: true }, orderBy: { billId: "asc" } }), getStateTopicCells()]);
      return [
        ...STATIC_PAGES.map((path) => ({ path })),
        ...STATE_TOPICS.map((t) => ({ path: `/state/topics/${t.slug}` })),
        // A state's page is listed once its bills are counted; before that it has nothing to read.
        ...coverage(cells).counted.map((s) => ({ path: statePath(s) })),
        ...laws.map((l) => ({ path: `/omnibus/${l.billId}` })),
      ];
    }
    case "members": {
      const members = await db.member.findMany({ select: { bioguideId: true, inOffice: true }, orderBy: { bioguideId: "asc" } });
      return members.flatMap((m) => [
        { path: `/members/${m.bioguideId}` },
        ...(m.inOffice ? MEMBER_PAGES.map((p) => ({ path: `/members/${m.bioguideId}/${p}` })) : []),
      ]);
    }
    case "votes": {
      const votes = await db.vote.findMany({ select: { id: true, votedAt: true }, orderBy: [{ votedAt: "desc" }, { id: "asc" }] });
      return votes.map((v) => ({ path: `/votes/${v.id}`, changed: v.votedAt }));
    }
    case "hearings": {
      const hearings = await db.hearing.findMany({ select: { id: true }, orderBy: { id: "asc" } });
      return hearings.map((h) => ({ path: `/hearings/${h.id}` }));
    }
    case "state-legislators": {
      const people = await db.stateLegislator.findMany({ where: { inOffice: true }, select: { id: true }, orderBy: { id: "asc" } });
      return people.map((p) => ({ path: legislatorPath(p.id) }));
    }
    case "bills": {
      const bills = await db.bill.findMany({ select: { id: true, latestActionDate: true }, orderBy: { id: "asc" }, skip, take: SITEMAP_CHUNK });
      return bills.map((b) => ({ path: `/bills/${b.id}`, changed: b.latestActionDate }));
    }
    case "state-bills": {
      const bills = await db.$queryRaw<{ id: string; changed: Date | null }[]>`
        select b.id, b."latestActionDate" as changed from "StateBill" b
        where b.kind = 'bill' and (
          (b."latestActionDate" >= ${sinceLastYear()} and (b."passedLowerDate" is not null or b."passedUpperDate" is not null or b."signedDate" is not null or b."becameLawDate" is not null))
          or exists (select 1 from "StateBillSummary" s where s."billId" = b.id))
        order by b.id
        offset ${skip} limit ${SITEMAP_CHUNK}`;
      return bills.map((b) => ({ path: `/state/bills/${b.id}`, changed: b.changed }));
    }
  }
}
