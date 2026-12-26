import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TopicBars } from "@/components/topic-bars";
import { TopicGrid } from "@/components/topic-grid";
import { TopicNote } from "@/components/topic-note";
import { TopicShifts } from "@/components/topic-shifts";
import { stateName } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { getSessionTopicCells, getStateTopicCells } from "@/lib/state-queries";
import { MIN_RECENT_BILLS, percentWords, RECENT_DAYS, roundEnd, statePath, topicGrid, topicRows, MIN_COMPARED, pointsWords, sessionChanges, topicShifts } from "@/lib/state-topics";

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
  const [cells, district, sessionCells] = await Promise.all([getStateTopicCells(), readDistrict(), getSessionTopicCells()]);
  const shifts = topicShifts(sessionChanges(sessionCells));
  const { rows, sorted, recent, coverage } = topicRows(cells);
  const lately = recent >= MIN_RECENT_BILLS;
  const end = roundEnd(Math.max(...rows.map((r) => r.filed), 0));
  const yours = district && coverage.counted.includes(district.state) ? district.state : null;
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
            {yours && (
              <>
                <Link href={statePath(yours)}>What the {stateName(yours)} legislature is working on</Link>
                {" · "}
              </>
            )}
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
              <TopicBars
                rows={rows.map((r) => ({
                  key: r.topic.slug,
                  name: r.topic.label,
                  href: `/state/topics/${r.topic.slug}`,
                  filed: r.filed,
                  passed: r.passed,
                  law: r.law,
                  fig: `${number(r.filed)} filed${r.filed ? `, ${percentWords(r.law / r.filed)} became law` : ""}`,
                  says: `${number(r.filed)} bills filed, ${number(r.passed)} passed a chamber, ${number(r.law)} became law`,
                }))}
                end={end}
                axis="Bills"
                ticks={["0", number(end / 2), number(end)]}
                label="Bills filed, passed and made law, by topic"
              />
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

      {shifts.compared >= MIN_COMPARED && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Since last session</h2>
              <p className="lead">
                In how many legislatures each topic takes a larger or a smaller share of the bills than it did in the regular session
                before. {shifts.compared} {shifts.compared === 1 ? "legislature has" : "legislatures have"} both sessions sorted
                {shifts.waiting > 0 ? `; ${shifts.waiting} more will be added as their earlier sessions are sorted` : ""}. Each
                legislature&rsquo;s own page has its figures.
              </p>
            </div>
            <TopicShifts rows={shifts.rows} compared={shifts.compared} />
            <div className="table-wrap">
              <table className="stack">
                <thead>
                  <tr>
                    <th scope="col">Topic</th>
                    <th scope="col">Share fell</th>
                    <th scope="col">Share rose</th>
                    <th scope="col">Change in the middle legislature</th>
                  </tr>
                </thead>
                <tbody>
                  {shifts.rows.map((r) => (
                    <tr key={r.topic.slug}>
                      <th scope="row" className="what">
                        <Link href={`/state/topics/${r.topic.slug}`}>{r.topic.label}</Link>
                      </th>
                      <td className="figure" data-label="Share fell">
                        {r.down} of {shifts.compared}
                      </td>
                      <td className="figure" data-label="Share rose">
                        {r.up} of {shifts.compared}
                      </td>
                      <td className="figure" data-label="Change in the middle legislature">
                        {r.middle !== null ? pointsWords(r.middle) : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="source meta">
              Each legislature&rsquo;s latest regular session is set beside its regular session before that; special sessions are left out.
              Shares are compared, not counts, and a rise or fall is counted only when it comes to at least five bills and a quarter of the
              earlier share. Sessions still open can change as more bills are filed.
            </p>
          </div>
        </section>
      )}

      {coverage.counted.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>State by topic</h2>
              <p className="lead">
                Where each legislature files more or less on a topic than the middle state does. Choose a legislature for its own figures.
              </p>
            </div>
            <TopicGrid grid={topicGrid(cells)} highlight={yours} />
          </div>
        </section>
      )}
    </>
  );
}
