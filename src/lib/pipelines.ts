/**
 * The data loads, and how to tell from the log of their runs whether each is
 * up to date. Pure: the page reads the log and hands it over with the time.
 */

export interface Pipeline {
  /** The job's name in the run log (`pnpm ingest <job>`). */
  job: string;
  name: string;
  /** What on the site depends on it. */
  feeds: string;
  /** The loads in the same daily run whose records this one builds on. If one of them fails, this one is not tried. */
  needs?: string[];
}

/**
 * The loads the daily run makes, in the order it makes them. When one fails,
 * the loads that build on its records are held up with it and the rest carry
 * on. src/ingest/run.ts runs them from this list.
 */
export const DAILY: Pipeline[] = [
  { job: "members", needs: [], name: "Members of Congress", feeds: "Member pages and the address lookup" },
  { job: "member-offices", needs: ["members"], name: "Members' offices", feeds: "Office addresses and phone numbers" },
  { job: "committees", needs: ["members"], name: "Committee seats", feeds: "Who sits on which committee" },
  { job: "bills", needs: ["members"], name: "Bills and their actions", feeds: "Bill pages, sponsors and how far bills get" },
  { job: "house-votes", needs: ["members"], name: "House votes", feeds: "How Representatives voted" },
  { job: "senate-votes", needs: ["members"], name: "Senate votes", feeds: "How Senators voted" },
  { job: "zip-districts", needs: [], name: "ZIP codes and districts", feeds: "Finding a district from a ZIP code" },
  { job: "campaign-money", needs: ["members"], name: "Campaign money", feeds: "Members' money pages" },
  { job: "house-trades", needs: ["members"], name: "House members' stock trades", feeds: "Trades on members' money pages" },
  { job: "floor-remarks", needs: ["members", "bills"], name: "Floor remarks", feeds: "What members said on the floor" },
  { job: "hearings", needs: ["members"], name: "Hearing transcripts", feeds: "Hearing pages and search" },
  { job: "law-rules", needs: ["bills"], name: "Rules written under laws", feeds: "After laws pass" },
  { job: "law-spending", needs: ["bills"], name: "Spending under laws", feeds: "After laws pass" },
  { job: "bill-texts", needs: ["bills"], name: "Bill texts", feeds: "Plain-English summaries and the biggest laws" },
  { job: "omnibus", needs: ["bill-texts"], name: "Biggest laws, section by section", feeds: "Biggest laws" },
];
export const DAILY_ORDER = DAILY.map((p) => p.job);

/** The failed load that keeps `job` from being tried: one it needs, directly or through another. Null when nothing does. */
export function blocker(job: string, failed: ReadonlySet<string>): string | null {
  for (const need of DAILY.find((p) => p.job === job)?.needs ?? []) {
    if (failed.has(need)) return need;
    const further = blocker(need, failed);
    if (further) return further;
  }
  return null;
}

/** Loaded every day on its own, after the daily run. */
export const STATE_DAILY: Pipeline = { job: "state-updates", name: "State bills and votes", feeds: "State bill, legislator and topic pages" };

/** Run by name when needed; none is expected on any day. */
export const BY_HAND: Pipeline[] = [
  { job: "lobbying", name: "Lobbying reports", feeds: "Lobbying on members' money pages" },
  { job: "all-bill-texts", name: "Every bill's text", feeds: "Matching sections of the biggest laws to earlier bills" },
  { job: "state", name: "State legislatures, full reload", feeds: "State bill, legislator and topic pages" },
];

export interface Run {
  job: string;
  startedAt: Date;
  finishedAt: Date | null;
  /** Null while the run is going, or when it died without saying. */
  ok: boolean | null;
  error: string | null;
}

/**
 * - ok: the last run worked and is recent enough.
 * - failing: the last run failed, or started and never finished.
 * - held: an earlier load in the same daily run failed, so this one was not tried.
 * - late: the last run worked, but too long ago, and nothing says why.
 * - running: a run is going now.
 * - never: no run on record.
 * - hand: run by hand; its last run worked.
 */
export type Health = "ok" | "failing" | "held" | "late" | "running" | "never" | "hand";

export interface Verdict {
  pipeline: Pipeline;
  health: Health;
  /** When the load last finished without an error. */
  fetchedAt: Date | null;
  /** The latest run, whatever came of it. */
  last: Run | null;
  /** Failed runs in a row up to the latest. */
  failures: number;
  /** The earlier load whose failure is holding this one up. */
  heldBy?: Pipeline;
}

const HOUR = 3_600_000;
/** A daily load is late once its last good run is this old: a day, and half a day's grace. */
export const LATE_HOURS = 36;
/** A run with no result after this long is taken to have died. */
export const STALLED_HOURS = 12;

/** One load's health. `runs` are that job's, latest first; `daily` is false for a load run by hand. */
export function judge(pipeline: Pipeline, runs: Run[], now: Date, daily: boolean): Verdict {
  const last = runs[0] ?? null;
  const fetchedAt = runs.find((r) => r.ok)?.finishedAt ?? null;
  let failures = 0;
  for (const r of runs) {
    if (r.ok) break;
    if (r.ok === false || now.getTime() - r.startedAt.getTime() >= STALLED_HOURS * HOUR) failures++;
  }
  const health = ((): Health => {
    if (!last) return "never";
    if (last.ok === false) return "failing";
    if (last.ok === null) return now.getTime() - last.startedAt.getTime() < STALLED_HOURS * HOUR ? "running" : "failing";
    if (!daily) return "hand";
    return fetchedAt && now.getTime() - fetchedAt.getTime() <= LATE_HOURS * HOUR ? "ok" : "late";
  })();
  return { pipeline, health, fetchedAt, last, failures };
}

/**
 * The daily run's loads, in order. A load is held up when one it needs is
 * failing and it has not been tried since that failure: the run skipped it.
 */
export function judgeDaily(runs: Run[], now: Date): Verdict[] {
  const verdicts = DAILY.map((p) => judge(p, runs.filter((r) => r.job === p.job), now, true));
  const by = new Map(verdicts.map((v) => [v.pipeline.job, v]));
  const failing = new Set(verdicts.filter((v) => v.health === "failing").map((v) => v.pipeline.job));
  return verdicts.map((v) => {
    if (v.health !== "ok" && v.health !== "late" && v.health !== "never") return v;
    const cause = by.get(blocker(v.pipeline.job, failing) ?? "");
    return cause && (!v.last || v.last.startedAt < cause.last!.startedAt) ? { ...v, health: "held" as const, heldBy: cause.pipeline } : v;
  });
}

/** Loads run by hand that are on the list, then any other job found in the log. */
export function judgeByHand(runs: Run[], now: Date): Verdict[] {
  const known = new Set([...DAILY_ORDER, STATE_DAILY.job, ...BY_HAND.map((p) => p.job)]);
  const others = [...new Set(runs.map((r) => r.job))].filter((j) => !known.has(j)).sort();
  return [...BY_HAND, ...others.map((job) => ({ job, name: job, feeds: "" }))].map((p) => judge(p, runs.filter((r) => r.job === p.job), now, false));
}

export const HEALTH_WORDS: Record<Health, string> = {
  ok: "Up to date",
  failing: "Failing",
  held: "Held up",
  late: "Out of date",
  running: "Running now",
  never: "Never run",
  hand: "Run by hand",
};
/** Whether the data behind a load is older than it should be. */
export const isStale = (h: Health) => h === "failing" || h === "held" || h === "late";

/**
 * A run's error for a public page: its first line only, with anything that
 * could be a secret or a place on the server taken out, and cut short.
 */
export function safeError(error: string | null | undefined, max = 180): string {
  if (!error) return "";
  const line = (error.split("\n").find((l) => l.trim()) ?? "")
    .trim()
    .replace(/^(\w*Error):\s*/, "")
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, "$1")
    .replace(/\b[\w-]*(key|token|secret|password|passwd|auth)[\w-]*\s*[=:]\s*\S+/gi, "[removed]")
    .replace(/(^|\s)\/(?:[\w.@-]+\/)+[\w.@-]*/g, "$1[path]");
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** "just now", "3 hours ago", "15 days ago". */
export function agoWords(then: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - then.getTime()) / 60_000));
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (minutes < 2) return "just now";
  if (minutes < 90) return count(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 36) return count(hours, "hour");
  return count(Math.round(hours / 24), "day");
}

/**
 * A legislature out of session is looked at once a week, not daily (see
 * `dueForUpdate` in src/ingest/parsers/openstates.ts), so it is late only
 * after a week and half a day's grace.
 */
export const OUT_OF_SESSION_LATE_HOURS = 7 * 24 + 12;

/** State legislatures whose check for changes is older than it should be for one in or out of session, the oldest first. */
export function lateStates<T extends { state: string; updatesCheckedAt: Date | null; inSession: boolean }>(states: T[], now: Date): T[] {
  return states
    .filter((s) => !s.updatesCheckedAt || now.getTime() - s.updatesCheckedAt.getTime() > (s.inSession ? LATE_HOURS : OUT_OF_SESSION_LATE_HOURS) * HOUR)
    .sort((a, b) => (a.updatesCheckedAt?.getTime() ?? 0) - (b.updatesCheckedAt?.getTime() ?? 0) || a.state.localeCompare(b.state));
}
