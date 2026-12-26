import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SessionChange } from "@/components/session-change";
import { TopicBars } from "@/components/topic-bars";
import { TopicNote } from "@/components/topic-note";
import { STATE_NAMES, stateName } from "@/lib/format";
import { addressed } from "@/lib/site";
import { getSessionTopicCells, getStateTopicCells } from "@/lib/state-queries";
import { MIN_RECENT_BILLS, MIN_STATE_BILLS, sessionChanges, percentWords, RECENT_DAYS, roundEnd, standouts, statePath, timesWords, topicInWords, topicsOfState, type StateTopicRow } from "@/lib/state-topics";

/** The state an address names: two lower-case letters of a state on record. */
function stateOf(segment: string): string | null {
  const state = segment.toUpperCase();
  return /^[a-z]{2}$/.test(segment) && STATE_NAMES[state] ? state : null;
}

export async function generateMetadata({ params }: PageProps<"/state/[state]">): Promise<Metadata> {
  const state = stateOf((await params).state);
  if (!state) return { title: "State not found" };
  const place = stateName(state);
  return {
    title: `What the ${place} legislature is working on`,
    description: `Bills in the current session of the ${place} legislature, counted by topic and set beside the other states: what is filed most, what passed and what became law.`,
    ...addressed(statePath(state)),
  };
}

export default function StatePage({ params }: PageProps<"/state/[state]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <State params={params} />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");

/** "health (2.1 times the usual share), taxes (…) and housing (…)" */
function listed(rows: StateTopicRow[]): string {
  const parts = rows.map((r) => `${topicInWords(r.topic)} (${timesWords(r.times!)})`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
}

async function State({ params }: Pick<PageProps<"/state/[state]">, "params">) {
  const state = stateOf((await params).state);
  if (!state) notFound();
  const place = stateName(state);
  const [cells, sessionCells] = await Promise.all([getStateTopicCells(), getSessionTopicCells()]);
  const { counted, rows, all, passed, law, recent, coverage } = topicsOfState(cells, state);
  const change = sessionChanges(sessionCells.filter((c) => c.state === state))[0] ?? null;
  const shares = all >= MIN_STATE_BILLS;
  const above = standouts(rows);
  // With shares the bars are fractions of the state's bills, so the middle state can be marked on them; without, plain counts.
  const of = (n: number) => (shares ? n / all : n);
  const end = roundEnd(Math.max(...rows.map((r) => Math.max(of(r.filed), shares ? (r.middle ?? 0) : 0)), 0));
  const tick = (v: number) => (shares ? percentWords(v) : number(Math.round(v)));

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>What the {place} legislature is working on</h1>
            <p className="lead">Bills in the sessions the {place} legislature lists as current, counted by topic and set beside the other states.</p>
          </div>
          {counted && (
            <dl className="facts">
              <div>
                <dt>Bills counted</dt>
                <dd>{number(all)}</dd>
              </div>
              <div>
                <dt>Introduced in the last {RECENT_DAYS} days</dt>
                <dd>{number(recent)}</dd>
              </div>
              <div>
                <dt>Passed a chamber</dt>
                <dd>{number(passed)}</dd>
              </div>
              <div>
                <dt>Became law</dt>
                <dd>{number(law)}</dd>
              </div>
            </dl>
          )}
          <p className="source label">
            <Link href={`/state/bills?state=${state}`}>Search {place} bills</Link>
            {" · "}
            <Link href="/state/topics">All states, by topic</Link>
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          {!counted ? (
            <p className="note">
              {place} is not counted yet: it has no bills in a session listed as current, or too few of them have been sorted into topics.
            </p>
          ) : (
            <>
              <div className="head">
                <h2>By topic</h2>
                <p className="lead">
                  {shares
                    ? `The share of ${place}’s ${number(all)} bills on each topic, the topic with the most bills first. The tick on each bar is the share in the middle state.`
                    : `${place} has ${number(all)} bills counted, too few to work out shares, so the bars are plain counts.`}
                </p>
              </div>
              {shares && (
                <p className="gist">
                  {above.length
                    ? `Set beside the other states, ${place} files most heavily on ${listed(above)}.`
                    : `No topic takes a much larger share of ${place}’s bills than it does in the middle state.`}
                </p>
              )}
              <TopicBars
                rows={rows.map((r) => ({
                  key: r.topic.slug,
                  name: r.topic.label,
                  href: `/state/topics/${r.topic.slug}`,
                  filed: of(r.filed),
                  passed: of(r.passed),
                  law: of(r.law),
                  mark: shares ? r.middle : null,
                  fig: `${number(r.filed)} filed${r.share !== null ? `, ${percentWords(r.share)}` : ""}`,
                  says: `${number(r.filed)} bills filed${r.share !== null ? `, ${percentWords(r.share)} of the state's bills` : ""}${shares && r.middle !== null ? `; ${percentWords(r.middle)} in the middle state` : ""}; ${number(r.passed)} passed a chamber, ${number(r.law)} became law`,
                }))}
                end={end}
                axis={shares ? `Share of ${place}’s bills` : "Bills"}
                ticks={[shares ? "0%" : "0", tick(end / 2), tick(end)]}
                mark={shares ? "the middle state’s share" : undefined}
                label={`${place}'s bills by topic`}
              />
              <div className="table-wrap">
                <table className="stack">
                  <thead>
                    <tr>
                      <th scope="col">Topic</th>
                      <th scope="col">Bills filed</th>
                      <th scope="col">Share of its bills</th>
                      <th scope="col">Against the middle state</th>
                      <th scope="col">Passed a chamber</th>
                      <th scope="col">Became law</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.topic.slug}>
                        <th scope="row" className="what">
                          <Link href={`/state/topics/${r.topic.slug}`}>{r.topic.label}</Link>
                        </th>
                        <td className="figure" data-label="Bills filed">
                          {number(r.filed)}
                        </td>
                        <td className="figure" data-label="Share of its bills">
                          {r.share !== null ? percentWords(r.share) : <span className="meta">Too few bills</span>}
                        </td>
                        <td data-label="Against the middle state">{r.times !== null ? timesWords(r.times) : <span className="meta">Not worked out</span>}</td>
                        <td className="figure" data-label="Passed a chamber">
                          {number(r.passed)}
                        </td>
                        <td className="figure" data-label="Became law">
                          {number(r.law)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="source meta">
                The middle state is the one with as many states above it as below on that topic. A share is worked out only for a legislature
                with at least {MIN_STATE_BILLS} bills counted. Legislatures meet on different calendars, so a session that has just opened
                {recent < MIN_RECENT_BILLS ? "" : " or is in full swing"} can look different from one that is ending. &ldquo;Passed a
                chamber&rdquo; includes bills that went on to become law.
              </p>
            </>
          )}
          <TopicNote coverage={coverage} />
        </div>
      </section>

      {change && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Compared with last session</h2>
              <p className="lead">
                The share of {place}&rsquo;s bills on each topic in its latest regular session, set beside the regular session before it. The
                topic that gained the most is first.
              </p>
            </div>
            <SessionChange place={place} change={change} />
          </div>
        </section>
      )}
    </>
  );
}
