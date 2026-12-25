import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { stateName } from "@/lib/format";
import { agoWords, HEALTH_WORDS, reason, type Verdict } from "@/lib/pipelines";
import { loadStatus } from "@/lib/status";

export const metadata: Metadata = {
  title: "Data status",
  description: "When each source behind this site was last fetched, and which data is out of date.",
  alternates: { canonical: "/status" },
  robots: { index: false, follow: true },
};

export default function StatusPage() {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Status />
    </Suspense>
  );
}

const MOMENT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const moment = (d: Date) => `${MOMENT.format(d)} UTC`;

function When({ at, now }: { at: Date | null; now: Date }) {
  if (!at) return <span className="meta">Never</span>;
  return (
    <>
      <time dateTime={at.toISOString()}>{agoWords(at, now)}</time> <span className="meta">{moment(at)}</span>
    </>
  );
}

function Loads({ verdicts, now, caption }: { verdicts: Verdict[]; now: Date; caption: string }) {
  return (
    <div className="table-wrap">
      <table className="stack status">
        <caption className="status__caption">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th scope="col">Status</th>
            <th scope="col">Last fetched</th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        <tbody>
          {verdicts.map((v) => (
            <tr key={v.pipeline.job}>
              <th scope="row" className="what">
                {v.pipeline.name}
                {v.pipeline.feeds && <span className="status__feeds meta">{v.pipeline.feeds}</span>}
              </th>
              <td data-label="Status">
                <span className={`status__mark status__mark--${v.health}`}>{HEALTH_WORDS[v.health]}</span>
              </td>
              <td data-label="Last fetched">
                <When at={v.fetchedAt} now={now} />
              </td>
              <td data-label="Note" className="status__note">
                {reason(v, now)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Status() {
  // Read at the time of asking, never from a stored copy: a status page that is itself out of date is worse than none.
  await connection();
  const now = new Date();
  const { daily, state, written, byHand, expected, stale, states, sitting, behind, grew } = await loadStatus(now);

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>Data status</h1>
            <p className="lead">When each source behind this site was last fetched, and which data is out of date. Read from the log of runs as of {moment(now)}.</p>
          </div>
          <dl className="facts">
            <div>
              <dt>Jobs expected every day</dt>
              <dd>{expected.length}</dd>
            </div>
            <div>
              <dt>Up to date</dt>
              <dd>{expected.filter((v) => v.health === "ok" || v.health === "running").length}</dd>
            </div>
            <div>
              <dt>Out of date</dt>
              <dd>{stale.length}</dd>
            </div>
            <div>
              <dt>Never run</dt>
              <dd>{expected.filter((v) => v.health === "never").length}</dd>
            </div>
          </dl>
          {stale.length > 0 ? (
            <p className="gist">
              Out of date: {stale.map((v) => v.pipeline.name).join("; ")}.
            </p>
          ) : (
            <p className="gist">Every daily job ran on time without an error. A check each day sends a message to the person who runs the site when that stops being true.</p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Congress, every day</h2>
            <p className="lead">One run a day at 09:00 UTC makes these loads in this order. If one fails, the loads that build on its records wait for the next day and the rest carry on.</p>
          </div>
          <Loads verdicts={daily} now={now} caption="The daily loads of Congress data" />
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>State legislatures, every day</h2>
            <p className="lead">
              A second run at 11:00 UTC asks Open States what changed since the last time: every day for a legislature in session, once a week
              for one that is not.
            </p>
          </div>
          <Loads verdicts={[state]} now={now} caption="The daily load of state legislature data" />
          <p className="gist">
            {`${sitting} of ${states.length} legislatures look to be in session and are checked daily; the other ${states.length - sitting} are checked weekly. `}
            {behind.length === 0 ? "All were checked on time." : `${behind.length} ${behind.length === 1 ? "was" : "were"} not checked on time.`}
          </p>
          {behind.length > 0 && behind.length <= 20 && (
            <div className="table-wrap">
              <table className="stack status">
                <caption className="status__caption">Legislatures not checked on time</caption>
                <thead>
                  <tr>
                    <th scope="col">Legislature not checked on time</th>
                    <th scope="col">In session</th>
                    <th scope="col">Last checked for changes</th>
                  </tr>
                </thead>
                <tbody>
                  {behind.map((s) => (
                    <tr key={s.state}>
                      <th scope="row" className="what">
                        {stateName(s.state)}
                      </th>
                      <td data-label="In session">{s.inSession ? "Yes, checked daily" : "No, checked weekly"}</td>
                      <td data-label="Last checked for changes">
                        <When at={s.updatesCheckedAt} now={now} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Written from the data</h2>
            <p className="lead">
              Summaries of bills in Congress are written after the daily loads. Summaries and topics for state bills are written on
              another machine and copied here, so that job gets three days before it counts as out of date. Each adds something only
              when there is something new to work on; the second table shows when each last did.
            </p>
          </div>
          <Loads verdicts={written} now={now} caption="The jobs that write summaries and topics" />
          <div className="table-wrap">
            <table className="stack status">
              <caption className="status__caption">When each kind of written data last grew</caption>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Last added to</th>
                </tr>
              </thead>
              <tbody>
                {grew.map((w) => (
                  <tr key={w.name}>
                    <th scope="row" className="what">
                      {w.name}
                    </th>
                    <td data-label="Last added to">
                      <When at={w.at} now={now} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {byHand.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Run by hand</h2>
              <p className="lead">These take hours and are run by name when needed, so none is expected on any day.</p>
            </div>
            <Loads verdicts={byHand} now={now} caption="Loads run by hand" />
          </div>
        </section>
      )}
    </>
  );
}
