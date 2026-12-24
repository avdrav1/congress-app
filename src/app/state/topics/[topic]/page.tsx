import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StateTopicMap } from "@/components/state-topic-map";
import { TopicNote } from "@/components/topic-note";
import { formatDay, stateName } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { furthestStep } from "@/lib/state-facts";
import { getStateTopicBills, getStateTopicCells } from "@/lib/state-queries";
import { MIN_STATE_BILLS, percentWords, stateRows, statePath, stateTopic, timesWords, topicInWords, type StateRow } from "@/lib/state-topics";

export async function generateMetadata({ params }: PageProps<"/state/topics/[topic]">): Promise<Metadata> {
  const topic = stateTopic((await params).topic);
  return topic
    ? { title: `${topic.label} in state legislatures`, description: `Bills on ${topicInWords(topic)} in the current sessions of the state legislatures, state by state.`, alternates: { canonical: `/state/topics/${topic.slug}` } }
    : { title: "Topic not found" };
}

export default function StateTopicPage({ params }: PageProps<"/state/topics/[topic]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Topic params={params} />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");
type TopicBills = Awaited<ReturnType<typeof getStateTopicBills>>;

function BillRows({ bills }: { bills: TopicBills }) {
  return (
    <ul className="rows">
      {bills.map((b) => {
        const fact = furthestStep(b, b.session.legislature);
        return (
          <li key={b.id}>
            <span className="rows__title">
              <Link href={`/state/bills/${b.id}`}>{b.title}</Link>
              {b.latestActionText && <span className="rows__gist">Latest action: {b.latestActionText}</span>}
            </span>
            <span className="rows__fact label">
              {stateName(b.state)}, {b.identifier}
              {fact ? `, ${fact.toLowerCase()}` : ""}
            </span>
            <time className="rows__when meta">{formatDay(b.latestActionDate)}</time>
          </li>
        );
      })}
    </ul>
  );
}

/** One state's figures in a sentence, for the visitor's own state. */
function yours(r: StateRow, label: string): string {
  const place = stateName(r.state);
  if (r.share === null) return `In ${place}, ${number(r.filed)} of ${number(r.all)} bills are on ${label}: too few bills to work out a share.`;
  return `In ${place}, ${number(r.filed)} of ${number(r.all)} bills are on ${label} (${percentWords(r.share)})${r.times !== null ? `, ${timesWords(r.times)}` : ""}.`;
}

async function Topic({ params }: Pick<PageProps<"/state/topics/[topic]">, "params">) {
  const topic = stateTopic((await params).topic);
  if (!topic) notFound();
  const [cells, moved, laws, district] = await Promise.all([getStateTopicCells(), getStateTopicBills(topic.slug, false), getStateTopicBills(topic.slug, true), readDistrict()]);
  const { rows, middle, total, coverage } = stateRows(cells, topic.slug);
  const label = topicInWords(topic);
  const mine = district ? rows.find((r) => r.state === district.state) : undefined;

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>{topic.label}</h1>
            <p className="lead">Bills on {label} in the current sessions of the state legislatures. Covers {topic.covers}.</p>
          </div>
          {total && total.filed > 0 && (
            <dl className="facts">
              <div>
                <dt>Bills filed</dt>
                <dd>{number(total.filed)}</dd>
              </div>
              <div>
                <dt>Share of all bills</dt>
                <dd>{total.share !== null ? percentWords(total.share) : "Too few to say"}</dd>
              </div>
              <div>
                <dt>Passed a chamber</dt>
                <dd>{number(total.passed)}</dd>
              </div>
              <div>
                <dt>Became law</dt>
                <dd>{number(total.law)}</dd>
              </div>
            </dl>
          )}
          <p className="source label">
            <Link href="/state/topics">All topics</Link>
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>State by state</h2>
            <p className="lead">
              The share of each legislature&rsquo;s bills that are on {label}, the largest first.
              {middle !== null ? ` In the middle state it is ${percentWords(middle)}.` : ""}
            </p>
          </div>
          {mine && (
            <p className="gist">
              {yours(mine, label)} <Link href={statePath(mine.state)}>All of {stateName(mine.state)}&rsquo;s topics</Link>
            </p>
          )}
          {rows.some((r) => r.share) && <StateTopicMap rows={rows} label={label} highlight={district?.state} />}
          {rows.length ? (
            <div className="table-wrap">
              <table className="stack">
                <thead>
                  <tr>
                    <th scope="col">Legislature</th>
                    <th scope="col">Bills on this topic</th>
                    <th scope="col">Share of its bills</th>
                    <th scope="col">Against the middle state</th>
                    <th scope="col">Passed a chamber</th>
                    <th scope="col">Became law</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.state}>
                      <th scope="row" className="what">
                        <Link href={statePath(r.state)}>{stateName(r.state)}</Link>
                      </th>
                      <td className="figure" data-label="Bills on this topic">
                        {number(r.filed)} <span className="meta">of {number(r.all)}</span>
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
          ) : (
            <p className="note">No legislature has enough bills sorted yet to compare.</p>
          )}
          <p className="source meta">
            A share is worked out only for a legislature with at least {MIN_STATE_BILLS} bills counted. A large share can reflect a short
            session with few bills as much as a push on the topic, so read it beside the count. &ldquo;Passed a chamber&rdquo; includes bills
            that went on to become law.
          </p>
          <TopicNote coverage={coverage} />
        </div>
      </section>

      {laws.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Latest to become law</h2>
              <p className="lead">Bills on {label} that a governor signed or that became law, the most recent action first.</p>
            </div>
            <BillRows bills={laws} />
          </div>
        </section>
      )}

      {moved.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Latest to move</h2>
              <p className="lead">Bills on {label} in any state, the most recent action first.</p>
            </div>
            <BillRows bills={moved} />
          </div>
        </section>
      )}
    </>
  );
}
