/**
 * The state of every data load, read from the log of runs. Shared by the
 * status page and the daily check that sends a message when something is out
 * of date, so the two can never disagree.
 */
import { inSession } from "../ingest/parsers/openstates";
import { db } from "./db";
import { isStale, judge, judgeByHand, judgeDaily, judgeWritten, lateStates, problems, STATE_DAILY, type Run } from "./pipelines";

export async function loadStatus(now: Date) {
  const [rows, legislatures, sessionStarts, billSummary, stateSummary, stateTopic] = await Promise.all([
    db.ingestRun.findMany({ orderBy: { startedAt: "desc" }, take: 4000, select: { job: true, startedAt: true, finishedAt: true, ok: true, error: true } }),
    // Each legislature with the newest action on any of its bills, leaving out dates still to come: the signs the daily load goes by.
    db.$queryRaw<{ state: string; updatesCheckedAt: Date | null; dataThrough: Date | null; latestAction: Date | null }[]>`
      select l.state, l."updatesCheckedAt", l."dataThrough",
        (select max(b."latestActionDate") from "StateBill" b where b.state = l.state and b."latestActionDate" <= current_date + 1) as "latestAction"
      from "StateLegislature" l order by l.state`,
    db.stateSession.findMany({ select: { state: true, startDate: true } }),
    db.billSummary.aggregate({ _max: { createdAt: true } }),
    db.stateBillSummary.aggregate({ _max: { createdAt: true } }),
    db.stateBillTopic.aggregate({ _max: { createdAt: true } }),
  ]);
  // In or out of session by the daily load's own test, so each legislature is held to what the load does.
  const states = legislatures.map((l) => ({
    state: l.state,
    updatesCheckedAt: l.updatesCheckedAt,
    inSession: inSession({ latestAction: l.latestAction, lastChange: l.dataThrough, sessionStarts: sessionStarts.filter((s) => s.state === l.state).map((s) => s.startDate) }, now),
  }));
  const runs: Run[] = rows;
  const daily = judgeDaily(runs, now);
  const state = judge(STATE_DAILY, runs.filter((r) => r.job === STATE_DAILY.job), now, true);
  const written = judgeWritten(runs, now);
  const expected = [...daily, state, ...written];
  const behind = lateStates(states, now);
  return {
    daily,
    state,
    written,
    byHand: judgeByHand(runs, now).filter((v) => v.last),
    expected,
    stale: expected.filter((v) => isStale(v.health)),
    states,
    sitting: states.filter((s) => s.inSession).length,
    behind,
    problems: problems(expected, behind, now),
    /** When each kind of written data last grew, whatever the log says. */
    grew: [
      { name: "Plain-English summaries of bills in Congress", at: billSummary._max.createdAt },
      // The words of state bills are kept only on the machine that writes the summaries, so there is no date for them here.
      { name: "Plain-English summaries of state bills", at: stateSummary._max.createdAt },
      { name: "State bill topics", at: stateTopic._max.createdAt },
    ],
  };
}
