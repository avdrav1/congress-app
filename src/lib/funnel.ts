/**
 * How far bills get. Each bill is placed at the furthest step it reached, read
 * from the action codes the Library of Congress attaches to its history.
 *
 * Only bills and joint resolutions are counted: they are the measures that can
 * become law. Simple and concurrent resolutions never go to the president, so
 * counting them would make every rate look lower than it is.
 */

export const LAWMAKING_TYPES = ["hr", "s", "hjres", "sjres"] as const;

export const STAGES = [
  { key: "introduced", label: "Introduced", detail: "A member put the bill forward." },
  {
    key: "committee",
    label: "Got past committee",
    detail: "A committee reported it or was discharged from it, or a chamber took it up without one.",
  },
  { key: "chamber", label: "Passed one chamber", detail: "The House or the Senate passed it." },
  {
    key: "both",
    label: "Passed both chambers",
    detail: "Both passed it, though not always with the same wording.",
  },
  { key: "president", label: "Sent to the president", detail: "Both chambers agreed on one text." },
  { key: "law", label: "Became law", detail: "Signed, left unsigned for ten days in session, or passed over a veto." },
] as const;

export type StageIndex = 0 | 1 | 2 | 3 | 4 | 5;

/** Action codes that say something about how far a bill got. */
export const STAGE_CODES = [
  "1010", "5000", "5500", "8000", "9000", "14000", "14500", "17000", "18000", "28000", "36000", "41000",
] as const;

const PAST_COMMITTEE = ["1010", "5000", "5500", "9000", "14000", "14500", "18000"];

/** The furthest step a bill reached, as an index into STAGES. */
export function stageOf(codes: Iterable<string>, isLaw: boolean): StageIndex {
  const has = new Set(codes);
  if (isLaw || has.has("36000") || has.has("41000")) return 5;
  if (has.has("28000")) return 4;
  if (has.has("8000") && has.has("17000")) return 3;
  if (has.has("8000") || has.has("17000")) return 2;
  if (PAST_COMMITTEE.some((c) => has.has(c))) return 1;
  return 0;
}

/** For each step, how many bills got at least that far. `reached[0]` is every bill counted. */
export interface Tally {
  reached: number[];
}

export function emptyTally(): Tally {
  return { reached: STAGES.map(() => 0) };
}

export function addToTally(tally: Tally, stage: StageIndex): void {
  for (let s = 0; s <= stage; s++) tally.reached[s]++;
}

/** Bills that reached a step and went no further. */
export function stoppedAt(tally: Tally, stage: number): number {
  return tally.reached[stage] - (tally.reached[stage + 1] ?? 0);
}

/** A share of a total as a percentage in words a reader can take in: "12%", "1.6%", "under 0.1%". */
export function share(part: number, total: number): string {
  if (!total) return "";
  const pct = (100 * part) / total;
  if (part === 0) return "0%";
  if (pct < 0.1) return "under 0.1%";
  if (pct < 9.95) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

export interface BillForFunnel {
  policyArea: string | null;
  law: boolean;
  codes: string[];
  committees: string[];
}

export interface FunnelGroup {
  key: string;
  tally: Tally;
}

export interface Funnel {
  overall: Tally;
  /** By subject, largest first. Bills with no subject assigned yet are under "". */
  topics: FunnelGroup[];
  /** By committee code. A bill sent to several committees is counted under each. */
  committees: FunnelGroup[];
}

export function buildFunnel(bills: BillForFunnel[]): Funnel {
  const overall = emptyTally();
  const topics = new Map<string, Tally>();
  const committees = new Map<string, Tally>();
  const into = (map: Map<string, Tally>, key: string) => {
    let t = map.get(key);
    if (!t) map.set(key, (t = emptyTally()));
    return t;
  };
  for (const b of bills) {
    const stage = stageOf(b.codes, b.law);
    addToTally(overall, stage);
    addToTally(into(topics, b.policyArea ?? ""), stage);
    for (const c of new Set(b.committees)) addToTally(into(committees, c), stage);
  }
  const sorted = (map: Map<string, Tally>) =>
    [...map].map(([key, tally]) => ({ key, tally })).sort((a, b) => b.tally.reached[0] - a.tally.reached[0] || a.key.localeCompare(b.key));
  return { overall, topics: sorted(topics), committees: sorted(committees) };
}

/* ---------- The steps drawn as bars ---------- */

/** A group with fewer bills than this gets no bars: one bill more or less would move them too far. */
export const MIN_BILLS_TO_CHART = 25;

export interface StepShares {
  /** Shares of the bills introduced, 0 to 1. Each is at most the one before. */
  committee: number;
  chamber: number;
  law: number;
}

/** How much of a group got past committee, passed a chamber and became law; null when the group is too small to chart. */
export function stepShares(tally: Tally): StepShares | null {
  const total = tally.reached[0];
  if (total < MIN_BILLS_TO_CHART) return null;
  return { committee: tally.reached[1] / total, chamber: tally.reached[2] / total, law: tally.reached[5] / total };
}

const SCALE_ENDS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1];

/** Where the chart's scale ends: the first round figure at or above the largest share drawn, so no bar is cut off. */
export function scaleEnd(shares: (StepShares | null)[]): number {
  const top = Math.max(0, ...shares.map((s) => s?.committee ?? 0));
  return SCALE_ENDS.find((e) => e >= top) ?? 1;
}
