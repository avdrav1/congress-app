import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TopicNote } from "@/components/topic-note";
import { getStateTopicCells } from "@/lib/state-queries";
import { MIN_RECENT_BILLS, percentWords, RECENT_DAYS, topicRows } from "@/lib/state-topics";

export const metadata: Metadata = {
  title: "What state legislatures are working on",
  description: "Bills in the current sessions of the state legislatures, counted by topic: how many were filed, in how many states, and how many passed.",
  alternates: { canonical: "/state/topics" },
};

export default function StateTopicsPage() {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Topics />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");

async function Topics() {
  const { rows, sorted, recent, coverage } = topicRows(await getStateTopicCells());
  const lately = recent >= MIN_RECENT_BILLS;
  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>What state legislatures are working on</h1>
            <p className="lead">
              Bills in the current sessions of the state legislatures, counted by topic. Choose a topic to see which states are filing the
              most on it.
            </p>
          </div>
          <p className="source label">
            <Link href="/state/bills">Search state bills by title or number</Link>
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          {sorted === 0 ? (
            <p className="note">No state bills have been sorted into topics yet.</p>
          ) : (
            <>
              <div className="head">
                <h2>By topic</h2>
                <p className="lead">
                  {number(sorted)} bills in {coverage.counted.length} legislatures, the topic with the most bills first.
                  {lately ? ` ${number(recent)} of them were introduced in the last ${RECENT_DAYS} days.` : ""}
                </p>
              </div>
              <div className="table-wrap">
                <table className="stack">
                  <thead>
                    <tr>
                      <th scope="col">Topic</th>
                      <th scope="col">Bills filed</th>
                      {lately && <th scope="col">Last {RECENT_DAYS} days</th>}
                      <th scope="col">Legislatures</th>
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
                          {number(r.filed)} {r.share !== null && <span className="meta">{percentWords(r.share)}</span>}
                        </td>
                        {lately && (
                          <td className="figure" data-label={`Last ${RECENT_DAYS} days`}>
                            {number(r.recent)} {r.recentShare !== null && <span className="meta">{percentWords(r.recentShare)}</span>}
                          </td>
                        )}
                        <td className="figure" data-label="Legislatures">
                          {r.states}
                        </td>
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
                {`Percentages are shares of all the bills counted here${lately ? `, or of those introduced in the last ${RECENT_DAYS} days` : ""}. `}
                Legislatures meet on different calendars, and many are between sessions for part of the year, so a low count can mean a
                legislature has not met lately. &ldquo;Passed a chamber&rdquo; includes bills that went on to become law.
              </p>
            </>
          )}
          <TopicNote coverage={coverage} />
        </div>
      </section>
    </>
  );
}
