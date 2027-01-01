import { BILL_NICKNAMES } from "../../lib/bill-nicknames";
import { buildIndex, feedPage, feedSlug, findMentions, PASSING_BELOW, type Feed } from "../../lib/news";
import { READ_FEEDS, buildStateIndex, findStateMentions, STATE_FEEDS, type StateIndex } from "../../lib/state-news";
import { parseFeed, type FeedItem } from "../parsers/feed";
import { fetchRaw } from "../raw";
import { chunk, type Job } from "./shared";

/** A feed is read back to a day before the last good run, and at first, or after a long gap, no further than this. */
const LOOK_BACK_DAYS = 4;
const LOOK_BACK_MAX_DAYS = 30;
/** The most pages of one feed asked for in one run. */
const MAX_PAGES = 150;
/** Earlier pages are asked for slowly: they are somebody else's archive. */
const PAGE_GAP_MS = 1200;
/**
 * The States Newsroom's forty sites share one limit on requests. Read one
 * every second or so, they refuse after a few hundred and go on refusing for
 * a quarter of an hour. So their pages are asked for this far apart, and a
 * refusal is waited out (a few times in one run at most) before trying again.
 */
const SHARED_GAP_MS = 5000;
const REFUSED_WAIT_MS = 15 * 60_000;
const REFUSED_WAITS_MAX = 4;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Articles that name a bill, from the feeds of the outlets listed in
 * src/lib/news.ts. Every article in a feed is read for bill numbers and names
 * (see findMentions). One that names a bill is kept as a headline, an outlet,
 * a date and an address; the rest of it is not stored, and an article that
 * names no bill is not kept at all.
 *
 * A feed holds only its latest articles. Where an outlet serves earlier pages,
 * they are read back to the day before the last good run, or to the start of
 * the year given with `--since` (150 pages of a feed at most in one run). `--reparse` matches every stored page again without fetching,
 * for when the rules or the list of names change. One outlet failing does not
 * stop the others; the run fails only if none could be read.
 *
 * An outlet that covers one state is read for that state's bills as well
 * (see src/lib/state-news.ts), once NEWS_STATES=1 is set. `--state GA` reads
 * only that state's outlets, and `--state all` every state's, set or not.
 */
export const newsJob: Job = async (db, opts) => {
  const bills = await db.bill.findMany({
    select: { id: true, title: true, congressNumber: true, type: true, number: true, introducedDate: true, latestActionDate: true, lawNumber: true, shortTitles: true, popularTitles: true },
  });
  if (bills.length === 0) throw new Error("No bills in the database yet: run the bills job first");
  const index = buildIndex(
    bills.map((b) => ({
      id: b.id, congress: b.congressNumber, type: b.type, number: b.number, introducedDate: b.introducedDate, latestActionDate: b.latestActionDate,
      enacted: !!b.lawNumber, title: b.title, shortTitles: b.shortTitles, popularTitles: b.popularTitles,
    })),
    BILL_NICKNAMES,
  );

  // One state's bills are held at a time: all of them together are more than a small server has room for.
  let held: { state: string; index: StateIndex | undefined } | undefined;
  const stateIndexFor = async (state: string) => {
    if (held?.state === state) return held.index;
    held = undefined;
    const stateBills = await db.stateBill.findMany({
      where: { state },
      select: { id: true, state: true, identifier: true, title: true, introducedDate: true, latestActionDate: true, session: { select: { startDate: true } } },
    });
    const stateIndex = stateBills.length
      ? buildStateIndex(
          state,
          stateBills.map(({ session, ...b }) => ({ ...b, introducedDate: b.introducedDate ?? session.startDate })),
          (key) => index.byName.has(key),
        )
      : undefined;
    held = { state, index: stateIndex };
    return stateIndex;
  };

  const stored = new Map((await db.newsArticle.findMany({ select: { id: true, url: true } })).map((a) => [a.url, a.id]));
  const stats = { feeds: 0, feedsFailed: 0, pages: 0, articlesRead: 0, articlesKept: 0, mentions: 0, passing: 0, stateMentions: 0, statePassing: 0, dropped: 0, syndicated: 0 };
  const seen = new Set<string>();

  /** Matches one page of a feed and stores what it finds. Returns the date of the oldest article on it. */
  const take = async (feed: Feed, items: FeedItem[]) => {
    const stateIndex = feed.state ? await stateIndexFor(feed.state) : undefined;
    let oldest = Number.POSITIVE_INFINITY;
    for (const item of items) {
      oldest = Math.min(oldest, item.publishedAt.getTime());
      // Dated in the future by more than a day: the feed has it wrong, and the Congress would be guessed from it.
      if (seen.has(item.url) || item.publishedAt.getTime() > Date.now() + 86_400_000) continue;
      seen.add(item.url);
      stats.articlesRead++;
      const inState = stateIndex ? findStateMentions(item, stateIndex) : { mentions: [], rest: item };
      const mentions = findMentions(inState.rest, index);
      const id = stored.get(item.url);
      if (mentions.length === 0 && inState.mentions.length === 0) {
        // Kept under earlier rules, and no longer matched by these.
        if (id !== undefined) {
          await db.newsArticle.delete({ where: { id } });
          stored.delete(item.url);
          stats.dropped++;
        }
        continue;
      }
      const data = { headline: item.headline, outlet: feed.outlet, kind: feed.kind, publishedAt: item.publishedAt };
      await db.$transaction(async (tx) => {
        const article = id !== undefined ? await tx.newsArticle.update({ where: { id }, data }) : await tx.newsArticle.create({ data: { url: item.url, ...data } });
        stored.set(item.url, article.id);
        await tx.newsMention.deleteMany({ where: { articleId: article.id } });
        await tx.newsMention.createMany({ data: mentions.map((m) => ({ articleId: article.id, ...m })) });
        await tx.stateNewsMention.deleteMany({ where: { articleId: article.id } });
        await tx.stateNewsMention.createMany({ data: inState.mentions.map((m) => ({ articleId: article.id, ...m })) });
      });
      stats.articlesKept++;
      stats.mentions += mentions.length;
      stats.passing += mentions.filter((m) => m.weight < PASSING_BELOW).length;
      stats.stateMentions += inState.mentions.length;
      stats.statePassing += inState.mentions.filter((m) => m.weight < PASSING_BELOW).length;
    }
    return oldest;
  };

  /**
   * An article printed under one headline by outlets in two states or more is
   * a story from Washington or from somewhere else, passed around. "House
   * Bill 2" in it is not each state's own House Bill 2, so it keeps no state bills.
   */
  const dropSyndicated = async () => {
    const stateOf = new Map(STATE_FEEDS.map((f) => [f.outlet, f.state!]));
    const shared = await db.$queryRaw<{ ids: number[]; outlets: string[] }[]>`
      select array_agg(a.id) as ids, array_agg(distinct a.outlet) as outlets
        from "NewsArticle" a
       where exists (select 1 from "StateNewsMention" m where m."articleId" = a.id)
       group by lower(a.headline) having count(distinct a.outlet) > 1`;
    const ids = shared.filter((s) => new Set(s.outlets.map((o) => stateOf.get(o))).size > 1).flatMap((s) => s.ids);
    if (ids.length) {
      const gone = await db.stateNewsMention.deleteMany({ where: { articleId: { in: ids } } });
      stats.syndicated = gone.count;
      await db.newsArticle.deleteMany({ where: { id: { in: ids }, mentions: { none: {} } } });
    }
  };

  // A state's outlets one after another, so that its bills are loaded once.
  const feeds = (opts.state === "ALL" ? [...STATE_FEEDS] : opts.state ? STATE_FEEDS.filter((f) => f.state === opts.state) : [...READ_FEEDS]).sort((x, y) => (x.state ?? "").localeCompare(y.state ?? ""));

  if (opts.reparse) {
    const bySlug = new Map(feeds.map((f) => [feedSlug(f), f]));
    const docs = await db.rawDocument.findMany({ where: { source: "news" }, select: { key: true }, orderBy: { fetchedAt: "desc" } });
    // A state's pages together, so that its bills are loaded once.
    const stateOfKey = (key: string) => bySlug.get(key.split("/")[0])?.state ?? "";
    docs.sort((x, y) => stateOfKey(x.key).localeCompare(stateOfKey(y.key)));
    for (const part of chunk(docs, 200)) {
      for (const doc of part) {
        const feed = bySlug.get(doc.key.split("/")[0]);
        if (!feed) continue;
        const raw = await fetchRaw(db, "news", doc.key, feed.url, { offline: true });
        if (!raw) continue;
        try {
          await take(feed, parseFeed((await raw.read()).toString("utf8")));
          stats.pages++;
        } catch (err) {
          opts.log(`news: could not read stored ${doc.key}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    stats.feeds = bySlug.size;
    await dropSyndicated();
    return stats;
  }
  if (opts.offline) return stats;

  const today = new Date().toISOString().slice(0, 10);
  const DAY = 86_400_000;
  const lastGood = await db.ingestRun.findFirst({ where: { job: "news", ok: true }, orderBy: { startedAt: "desc" }, select: { startedAt: true } });
  const readBackTo = opts.since
    ? Date.UTC(opts.since, 0, 1)
    : lastGood
      ? Math.max(lastGood.startedAt.getTime() - DAY, Date.now() - LOOK_BACK_MAX_DAYS * DAY)
      : Date.now() - LOOK_BACK_DAYS * DAY;
  let waits = 0;
  for (let f = 0; f < feeds.length; f++) {
    const feed = feeds[f];
    const slug = feedSlug(feed);
    try {
      if (feed.sharedLimit) await sleep(SHARED_GAP_MS);
      let previous = new Set<string>();
      for (let page = 1; page <= (feed.paged ? MAX_PAGES : 1); page++) {
        const raw = await fetchRaw(db, "news", `${slug}/${today}/p${page}.xml`, feedPage(feed, page), {
          accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
          minIntervalMs: feed.sharedLimit ? SHARED_GAP_MS : page > 1 ? PAGE_GAP_MS : undefined,
          retries: feed.sharedLimit ? 0 : undefined,
          // A page already fetched today is not asked for again when a refused feed is taken up a second time.
          preferStored: feed.sharedLimit,
          validate: (body) => /<(rss|feed|rdf:RDF)[\s>]/.test(body.subarray(0, 2000).toString("utf8")),
        });
        if (!raw) {
          if (page === 1) throw new Error("no feed at that address");
          break;
        }
        const items = parseFeed((await raw.read()).toString("utf8"));
        const oldest = await take(feed, items);
        stats.pages++;
        // The same articles as the page before means the outlet ignored the page number and sent the first page again.
        const repeated = items.every((i) => previous.has(i.url));
        previous = new Set(items.map((i) => i.url));
        if (repeated || oldest < readBackTo) break;
        if (page === MAX_PAGES) opts.log(`news: ${feed.outlet} read back ${MAX_PAGES} pages, to ${new Date(oldest).toISOString().slice(0, 10)}, and stopped there`);
      }
      stats.feeds++;
    } catch (err) {
      if (feed.sharedLimit && /HTTP 429/.test(String(err)) && waits < REFUSED_WAITS_MAX) {
        waits++;
        opts.log(`news: ${feed.outlet} refused for now (too many requests); waiting ${REFUSED_WAIT_MS / 60_000} minutes, then trying it again`);
        await sleep(REFUSED_WAIT_MS);
        f--;
        continue;
      }
      stats.feedsFailed++;
      opts.log(`news: ${feed.outlet} (${feed.url}) failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (stats.feeds === 0) throw new Error("None of the news feeds could be read");
  await dropSyndicated();
  return stats;
};
