import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { billLabel, formatDay, stateName } from "@/lib/format";
import { getNewsPage, NEWS_PER_PAGE, type NewsScope } from "@/lib/queries";
import { addressed, anySet } from "@/lib/site";
import { READ_OUTLETS, STATE_FEEDS, STATE_NEWS_ON } from "@/lib/state-news";

/** Later pages and the two narrower lists are the one list with a choice made, so only the plain list is kept by search engines. */
export async function generateMetadata({ searchParams }: PageProps<"/news">): Promise<Metadata> {
  return {
    title: "Bills in the news",
    description: "Articles from other outlets that name a bill in Congress, each linked to the bill's own record.",
    ...addressed("/news", anySet(await searchParams, ["about", "page"])),
  };
}

export default function NewsPage({ searchParams }: PageProps<"/news">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <News searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const SCOPES: [NewsScope, string][] = [
  ["all", "All bills"],
  ["congress", "Congress"],
  ["states", "State legislatures"],
];

async function News({ searchParams }: Pick<PageProps<"/news">, "searchParams">) {
  const params = await searchParams;
  const about = one(params.about);
  const scope: NewsScope = !STATE_NEWS_ON ? "congress" : about === "congress" || about === "states" ? about : "all";
  const page = Math.max(1, Math.min(250, Number.parseInt(one(params.page), 10) || 1));
  const { rows, more } = await getNewsPage(page, scope);
  const link = (s: NewsScope, to = 1) => {
    const p = new URLSearchParams();
    if (s !== "all" && STATE_NEWS_ON) p.set("about", s);
    if (to > 1) p.set("page", String(to));
    return p.size ? `/news?${p}` : "/news";
  };
  const first = (page - 1) * NEWS_PER_PAGE + 1;
  const states = new Set(STATE_FEEDS.map((f) => f.state)).size;

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>Bills in the news</h1>
            <p className="lead">
              Articles from other outlets that name a bill, each with a link to that bill&rsquo;s record here. A program finds them in the feeds of{" "}
              {READ_OUTLETS.length} outlets. Suffragia did not write them and has not checked them.
            </p>
          </div>
{STATE_NEWS_ON && (
                      <nav className="pager" aria-label="Which bills">
              {SCOPES.map(([s, name]) => (
                <Link key={s} className={s === scope ? "btn btn--primary" : "btn btn--quiet"} href={link(s)} aria-current={s === scope ? "page" : undefined}>
                  {name}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>{!STATE_NEWS_ON ? "Latest articles" : scope === "congress" ? "Naming a bill in Congress" : scope === "states" ? "Naming a state bill" : "Latest articles"}</h2>
            <p className="lead">The newest first.{page > 1 ? ` Page ${page}.` : ""}</p>
          </div>
          {rows.length ? (
            <ul className="rows">
              {rows.map((a) => (
                <li key={a.id}>
                  <span className="rows__title">
                    <a href={a.url} rel="noopener">
                      {a.headline}
                    </a>
                    <span className="rows__gist">
                      Names{" "}
                      {[
                        ...a.bills.map((b) => (
                          <Link key={b.id} href={`/bills/${b.id}`} title={b.title}>
                            {billLabel(b.type, b.number)}
                          </Link>
                        )),
                        ...a.stateBills.map((b) => (
                          <Link key={b.id} href={`/state/bills/${b.id}`} title={b.title}>
                            {stateName(b.state)} {b.identifier}
                          </Link>
                        )),
                      ]
                        .slice(0, 6)
                        .flatMap((el, i) => (i ? [", ", el] : [el]))}
                      {a.bills.length + a.stateBills.length > 6 ? ` and ${a.bills.length + a.stateBills.length - 6} more` : ""}
                    </span>
                  </span>
                  <span className="rows__fact label">{a.outlet}</span>
                  <time className="rows__when meta" dateTime={a.publishedAt.toISOString()}>
                    {formatDay(a.publishedAt)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">{page > 1 ? "There are no more articles." : "No articles have been found yet."}</p>
          )}
          {(page > 1 || more) && (
            <nav className="pager source" aria-label="More articles">
              {page > 1 && (
                <Link className="btn btn--quiet" href={link(scope, page - 1)}>
                  Newer {NEWS_PER_PAGE}
                </Link>
              )}
              {more && (
                <Link className="btn btn--quiet" href={link(scope, page + 1)}>
                  Older {NEWS_PER_PAGE}
                </Link>
              )}
            </nav>
          )}
          <p className="source meta">
            {rows.length > 0 && `Showing ${first} to ${first + rows.length - 1}. `}
            An article is listed when its headline or summary gives a bill&rsquo;s number or one of its names, or its text does so early or more than
            once.{STATE_NEWS_ON ? ` State bills are looked for only in outlets that cover one state, ${states} states in all, and only that state’s.` : ""} No person
            reads the article to check, so one may be linked to a bill it is not about. Only the headline, outlet, date and address are kept.
          </p>
        </div>
      </section>
    </>
  );
}
