import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/lib/db";
import { stateName } from "@/lib/format";
import { agoWords, HEALTH_WORDS, isStale, judge, judgeByHand, judgeDaily, lateStates, LATE_HOURS, safeError, STATE_DAILY, type Run, type Verdict } from "@/lib/pipelines";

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

/** What went wrong, or what the load is waiting on, in a sentence. */
function why(v: Verdict, now: Date): string {
  const tried = v.last ? ` Last tried ${agoWords(v.last.startedAt, now)}.` : "";
  switch (v.health) {
    case "failing": {
      const said = safeError(v.last?.error);
      const times = v.failures > 1 ? `Failed ${v.failures} times in a row.` : "The last run failed.";
      return `${times}${said ? ` It said: ${said}` : v.last?.ok === null ? " It started and never finished." : ""}`;
    }
    case "held":
      return `Not tried since “${v.heldBy!.name}” failed: it builds on those records.${tried}`;
    case "late":
      return `No run in the last ${LATE_HOURS} hours, and the log does not say why.${tried}`;
    case "running":
      return `Started ${v.last ? agoWords(v.last.startedAt, now) : "just now"}.`;
    case "never":
      return "No run is on record.";
    default:
      return "";
  }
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
                {why(v, now)}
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
  const [rows, states, billSummary, stateText, stateSummary, stateTopic] = await Promise.all([
    db.ingestRun.findMany({ orderBy: { startedAt: "desc" }, take: 4000, select: { job: true, startedAt: true, finishedAt: true, ok: true, error: true } }),
    db.stateLegislature.findMany({ select: { state: true, updatesCheckedAt: true }, orderBy: { state: "asc" } }),
    db.billSummary.aggregate({ _max: { createdAt: true } }),
    db.stateBillFullText.aggregate({ _max: { fetchedAt: true } }),
    db.stateBillSummary.aggregate({ _max: { createdAt: true } }),
    db.stateBillTopic.aggregate({ _max: { createdAt: true } }),
  ]);
  const now = new Date();
  const runs: Run[] = rows;
  const daily = judgeDaily(runs, now);
  const state = judge(STATE_DAILY, runs.filter((r) => r.job === STATE_DAILY.job), now, true);
  const byHand = judgeByHand(runs, now).filter((v) => v.last);
  const expected = [...daily, state];
  const stale = expected.filter((v) => isStale(v.health));
  const behind = lateStates(states, now);
  const written = [
    { name: "Plain-English summaries of bills in Congress", at: billSummary._max.createdAt },
    { name: "State bill texts", at: stateText._max.fetchedAt },
    { name: "Plain-English summaries of state bills", at: stateSummary._max.createdAt },
    { name: "State bill topics", at: stateTopic._max.createdAt },
  ];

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
              <dt>Loads expected every day</dt>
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
            <p className="gist">Every daily load ran without an error in the last {LATE_HOURS} hours.</p>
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
            <p className="lead">A second run at 11:00 UTC asks Open States what changed in each legislature since the last time.</p>
          </div>
          <Loads verdicts={[state]} now={now} caption="The daily load of state legislature data" />
          <p className="gist">
            {behind.length === 0
              ? `All ${states.length} legislatures were checked for changes in the last ${LATE_HOURS} hours.`
              : behind.length === states.length
                ? `None of the ${states.length} legislatures was checked for changes in the last ${LATE_HOURS} hours.`
                : `${states.length - behind.length} of ${states.length} legislatures were checked for changes in the last ${LATE_HOURS} hours.`}
          </p>
          {behind.length > 0 && behind.length < states.length && (
            <div className="table-wrap">
              <table className="stack status">
                <caption className="status__caption">Legislatures not checked lately</caption>
                <thead>
                  <tr>
                    <th scope="col">Legislature not checked lately</th>
                    <th scope="col">Last checked for changes</th>
                  </tr>
                </thead>
                <tbody>
                  {behind.map((s) => (
                    <tr key={s.state}>
                      <th scope="row" className="what">
                        {stateName(s.state)}
                      </th>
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
              Summaries, topics and state bill texts are added only when there is something new to work on, and no log is kept of the runs. So this
              shows when each last added anything, not whether it is behind.
            </p>
          </div>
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
                {written.map((w) => (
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
