/**
 * Topics for state bills. States label their bills in tens of thousands of
 * different ways, or not at all, so a language model sorts each bill into one
 * short list from its title. The list is the one visitors follow for Congress,
 * plus a place for what fits none. The counting below is what the topic pages show.
 */
import { ISSUES } from "./issues";

export const STATE_TOPIC_MODEL = process.env.STATE_TOPIC_MODEL || "claude-haiku-5-5";
export const OTHER = "other";
/** Kinds of measure that are sorted. Resolutions, appointments and memorials are left out: most change no law. */
export const TOPIC_KINDS = ["bill", "proposed bill", "constitutional amendment"];
/** Titles longer than this are cut before they are sent; the subject is in the opening words. */
export const TITLE_MAX = 400;

/** What each topic takes in, written for the model. Keyed by the issue's slug. */
const COVERS: Record<string, string> = {
  "civil-rights": "discrimination, free speech, religious liberty, privacy from government, rights of people with disabilities",
  crime: "crimes and penalties, police, courts and judges, civil lawsuits, prisons, probation, firearms",
  disasters: "disaster preparation and relief, emergency powers, fire and rescue services",
  economy: "the state budget and general appropriations, banking, insurance other than health insurance, business rules, consumer protection, licensed trades and professions outside health care, alcohol, cannabis sales, gambling",
  education: "schools, teachers, colleges and universities, student aid, libraries",
  environment: "pollution, wildlife, hunting and fishing, parks and public land, water, energy, electric and gas utilities",
  families: "child welfare, child custody and support, marriage and divorce, adoption, child care, public assistance, services for older people",
  farming: "farms, livestock, crops, food safety, pesticides",
  foreign: "other countries, trade across borders, foreign ownership of land or businesses",
  government: "elections and voting, campaign finance, the legislature, state agencies and boards, public records and meetings, ethics, how cities and counties are run in general",
  health: "health care, hospitals, doctors, nurses and the other health professions and their licensing boards, health insurance, Medicaid, public health, medicines and drugs, mental health, abortion",
  housing: "housing, landlords and tenants, zoning and land use, homelessness, real estate sales",
  immigration: "immigrants, immigration enforcement, citizenship status",
  jobs: "wages, workplace safety, unions, workers' compensation, unemployment insurance, public employees' pay and pensions",
  military: "the National Guard, veterans, military families, homeland security",
  native: "tribes, tribal land and tribal governments",
  technology: "the internet, personal data held by companies, artificial intelligence, telephone and broadband service, scientific research",
  taxes: "income, sales, property and other taxes, tax credits and exemptions",
  transportation: "roads and bridges, vehicles, drivers' licenses, traffic rules, transit, railroads, airports, ports",
};
const OTHER_COVERS =
  "a measure about one named city, county or local district only, whatever its subject; naming a road or building; a state symbol, holiday or commemoration; a purely technical correction of the code; or a title too vague to tell what the bill does";

export interface StateTopic {
  slug: string;
  label: string;
  covers: string;
}

export const STATE_TOPICS: StateTopic[] = [
  ...ISSUES.map((i) => ({ slug: i.slug, label: i.label, covers: COVERS[i.slug] ?? "" })),
  { slug: OTHER, label: "Local and other", covers: OTHER_COVERS },
];
const BY_SLUG = new Map(STATE_TOPICS.map((t) => [t.slug, t]));

export function stateTopic(slug: string | null | undefined): StateTopic | null {
  return (slug && BY_SLUG.get(slug)) || null;
}

/* ---------- Asking the model ---------- */

export function topicSystemPrompt(): string {
  return `You sort bills from state legislatures in the United States into topics for a public, non-partisan website. You are given a numbered list. Each line has the state and the bill's title exactly as the legislature wrote it.

Give every bill exactly one topic from this list, the one its main purpose falls under:

${STATE_TOPICS.map((t) => `- ${t.slug}: ${t.covers}`).join("\n")}

Rules:
- Judge by what the bill does, not by which agency carries it out and not by where in the code it sits.
- A bill that pays for one purpose takes that purpose's topic. A general budget or appropriations bill is "economy".
- A tax change is "taxes" even when it is meant to help a particular group or industry.
- A crime or penalty is "crime" unless the title makes plain that the bill is mainly about something else.
- A bill that applies to one named city, county or local district is "${OTHER}" whatever it is about, because it is not a statewide measure. A bill about a kind of place ("counties", "cities over 100,000") is statewide and takes its subject's topic.
- Do not guess. When a title says nothing about the subject ("An act relating to state government", "Technical corrections"), answer "${OTHER}".
- The topic says what a bill is about. It never says whether the bill is good or bad, and the wording of a title must not sway you.

Answer for every number, once each, with the topic's name exactly as written before the colon.`;
}

export const TOPIC_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    labels: {
      type: "array",
      items: {
        type: "object",
        properties: { n: { type: "integer", description: "The bill's number in the list." }, topic: { type: "string", enum: STATE_TOPICS.map((t) => t.slug) } },
        required: ["n", "topic"],
        additionalProperties: false,
      },
    },
  },
  required: ["labels"],
  additionalProperties: false,
});

/** The numbered list sent to the model. Line breaks inside a title are closed up so one bill stays on one line. */
export function topicPrompt(bills: { state: string; title: string }[]): string {
  const lines = bills.map((b, i) => `${i + 1}. [${b.state}] ${b.title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX)}`);
  return `Sort these ${bills.length} bills.\n\n${lines.join("\n")}`;
}

/**
 * Reads the model's answer for a list of `count` bills: position in the list
 * (from 0) to topic. A number outside the list, a topic not on the list, or a
 * number answered twice with different topics is dropped, and that bill is
 * simply asked about again on a later run.
 */
export function readTopics(output: unknown, count: number): Map<number, string> {
  const found = new Map<number, string>();
  const clashed = new Set<number>();
  const labels = (output as { labels?: unknown } | null | undefined)?.labels;
  if (!Array.isArray(labels)) return found;
  for (const item of labels) {
    const { n, topic } = (item ?? {}) as { n?: unknown; topic?: unknown };
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > count) continue;
    if (typeof topic !== "string" || !BY_SLUG.has(topic)) continue;
    const at = n - 1;
    if (found.has(at) && found.get(at) !== topic) clashed.add(at);
    found.set(at, topic);
  }
  for (const at of clashed) found.delete(at);
  return found;
}

export interface TopicBill {
  id: string;
  state: string;
  title: string;
}

/** Bills from a file of JSON lines; a line that is not a bill is passed over. */
export function readBillLines(text: string): TopicBill[] {
  const rows: TopicBill[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try {
      const o = JSON.parse(line) as Partial<TopicBill>;
      if (typeof o.id === "string" && typeof o.state === "string" && typeof o.title === "string" && o.id && o.title) rows.push({ id: o.id, state: o.state, title: o.title });
    } catch {
      // not a bill
    }
  }
  return rows;
}

/* ---------- Counting ---------- */

/** A state is counted once this share of its bills is sorted, so a half-sorted state does not skew a comparison. */
export const SORTED_ENOUGH = 0.9;
/** No share is worked out for a state with fewer sorted bills than this. */
export const MIN_STATE_BILLS = 50;
/** Nor a share of recent bills from fewer than this. */
export const MIN_RECENT_BILLS = 100;
export const RECENT_DAYS = 30;

/** Bills in current sessions in one state on one topic; topic null means not sorted yet. */
export interface TopicCell {
  state: string;
  topic: string | null;
  filed: number;
  /** Of those, introduced in the last RECENT_DAYS days. */
  recent: number;
  /** Passed at least one chamber, including those that went on to become law. */
  passed: number;
  law: number;
}

export interface Coverage {
  /** Bills of the kinds that are sorted. */
  bills: number;
  sorted: number;
  /** States sorted far enough to be counted, in alphabetical order. */
  counted: string[];
  /** States with bills in a current session that are not counted yet. */
  waiting: string[];
}

export function coverage(cells: TopicCell[]): Coverage {
  const by = new Map<string, { bills: number; sorted: number }>();
  for (const c of cells) {
    const s = by.get(c.state) ?? { bills: 0, sorted: 0 };
    s.bills += c.filed;
    if (c.topic) s.sorted += c.filed;
    by.set(c.state, s);
  }
  const counted: string[] = [];
  const waiting: string[] = [];
  let bills = 0;
  let sorted = 0;
  for (const [state, s] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    bills += s.bills;
    sorted += s.sorted;
    (s.bills > 0 && s.sorted / s.bills >= SORTED_ENOUGH ? counted : waiting).push(state);
  }
  return { bills, sorted, counted, waiting };
}

/** The middle value; the mean of the middle two for an even count; null for none. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** A share as a fraction, or null when there are too few to say. */
export function portion(part: number, whole: number, min: number): number | null {
  return whole >= min && whole > 0 ? part / whole : null;
}

/** "12%", "0.4%", "under 0.1%"; an em dash is the caller's business. */
export function percentWords(p: number): string {
  const x = p * 100;
  if (x === 0) return "0%";
  if (x < 0.1) return "under 0.1%";
  return x < 10 ? `${(Math.round(x * 10) / 10).toString()}%` : `${Math.round(x)}%`;
}

export interface TopicRow {
  topic: StateTopic;
  filed: number;
  /** Share of all sorted bills in the counted states. */
  share: number | null;
  /** Counted states with at least one bill on the topic. */
  states: number;
  passed: number;
  law: number;
  recent: number;
  /** Share of the bills introduced in the last RECENT_DAYS days; null when too few were introduced to say. */
  recentShare: number | null;
}

/** One row per topic over the counted states, the most bills first; "other" always last. */
export function topicRows(cells: TopicCell[]): { rows: TopicRow[]; sorted: number; recent: number; coverage: Coverage } {
  const cover = coverage(cells);
  const counted = new Set(cover.counted);
  const mine = cells.filter((c) => c.topic && counted.has(c.state));
  const sorted = mine.reduce((n, c) => n + c.filed, 0);
  const recent = mine.reduce((n, c) => n + c.recent, 0);
  const rows = STATE_TOPICS.map((topic) => {
    const of = mine.filter((c) => c.topic === topic.slug);
    const sum = (f: (c: TopicCell) => number) => of.reduce((n, c) => n + f(c), 0);
    const filed = sum((c) => c.filed);
    const lately = sum((c) => c.recent);
    return {
      topic,
      filed,
      share: portion(filed, sorted, MIN_STATE_BILLS),
      states: of.filter((c) => c.filed > 0).length,
      passed: sum((c) => c.passed),
      law: sum((c) => c.law),
      recent: lately,
      recentShare: portion(lately, recent, MIN_RECENT_BILLS),
    };
  }).sort((a, b) => Number(a.topic.slug === OTHER) - Number(b.topic.slug === OTHER) || b.filed - a.filed || a.topic.label.localeCompare(b.topic.label));
  return { rows, sorted, recent, coverage: cover };
}

export interface StateRow {
  state: string;
  filed: number;
  /** Sorted bills in the state on any topic. */
  all: number;
  /** This topic's share of the state's sorted bills; null when the state has too few. */
  share: number | null;
  /** That share over the middle state's: 2 means twice the usual. Null when either is missing or the middle is zero. */
  times: number | null;
  passed: number;
  law: number;
}

/** One row per counted state for a topic, the largest share first, then the states with too few bills for a share. */
export function stateRows(cells: TopicCell[], slug: string): { rows: StateRow[]; middle: number | null; total: TopicRow | null; coverage: Coverage } {
  const all = topicRows(cells);
  const counted = new Set(all.coverage.counted);
  const totals = new Map<string, number>();
  const here = new Map<string, TopicCell>();
  for (const c of cells) {
    if (!c.topic || !counted.has(c.state)) continue;
    totals.set(c.state, (totals.get(c.state) ?? 0) + c.filed);
    if (c.topic === slug) here.set(c.state, c);
  }
  const plain = [...totals].map(([state, n]) => {
    const c = here.get(state);
    const filed = c?.filed ?? 0;
    return { state, filed, all: n, share: portion(filed, n, MIN_STATE_BILLS), passed: c?.passed ?? 0, law: c?.law ?? 0 };
  });
  const middle = median(plain.map((r) => r.share).filter((s): s is number => s !== null));
  const rows = plain
    .map((r) => ({ ...r, times: r.share !== null && middle ? r.share / middle : null }))
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1) || b.filed - a.filed || a.state.localeCompare(b.state));
  return { rows, middle, total: all.rows.find((r) => r.topic.slug === slug) ?? null, coverage: all.coverage };
}

/** A ratio to the middle state in words: "about the usual share", "2.3 times the usual share", "0.4 times the usual share". */
export function timesWords(times: number): string {
  if (times >= 0.8 && times <= 1.25) return "about the usual share";
  if (times < 0.05) return "far below the usual share";
  return `${(Math.round(times * 10) / 10).toString()} times the usual share`;
}

/* ---------- One state ---------- */

/** One topic in one state, beside the middle state. */
export interface StateTopicRow {
  topic: StateTopic;
  filed: number;
  /** Share of the state's sorted bills; null when the state has too few. */
  share: number | null;
  /** The same share in the middle state; null when no state has enough bills. */
  middle: number | null;
  times: number | null;
  passed: number;
  law: number;
}

export interface StateTopics {
  /** False when the state has no bills in a current session or is not sorted far enough to count. */
  counted: boolean;
  /** One row per topic, the most bills first; "other" last. Empty when the state is not counted. */
  rows: StateTopicRow[];
  /** The state's sorted bills, and how many of them passed a chamber, became law, or were introduced lately. */
  all: number;
  passed: number;
  law: number;
  recent: number;
  coverage: Coverage;
}

/** Everything a state is working on, topic by topic, each beside the middle state's share. */
export function topicsOfState(cells: TopicCell[], state: string): StateTopics {
  const cover = coverage(cells);
  if (!cover.counted.includes(state)) return { counted: false, rows: [], all: 0, passed: 0, law: 0, recent: 0, coverage: cover };
  const mine = cells.filter((c) => c.topic && c.state === state);
  const sum = (f: (c: TopicCell) => number) => mine.reduce((n, c) => n + f(c), 0);
  const rows = STATE_TOPICS.map((topic) => {
    const { rows: states, middle } = stateRows(cells, topic.slug);
    const r = states.find((s) => s.state === state);
    return { topic, filed: r?.filed ?? 0, share: r?.share ?? null, middle, times: r?.times ?? null, passed: r?.passed ?? 0, law: r?.law ?? 0 };
  }).sort((a, b) => Number(a.topic.slug === OTHER) - Number(b.topic.slug === OTHER) || b.filed - a.filed || a.topic.label.localeCompare(b.topic.label));
  return { counted: true, rows, all: sum((c) => c.filed), passed: sum((c) => c.passed), law: sum((c) => c.law), recent: sum((c) => c.recent), coverage: cover };
}

/** A topic stands out only with at least this many bills behind it: three bills in a small state can be several times the usual share. */
export const MIN_STANDOUT_BILLS = 10;
const STANDOUT_TIMES = 1.25;

/** The topics a state files on well above the usual share, the furthest above first. "Local and other" is never one. */
export function standouts(rows: StateTopicRow[], most = 3): StateTopicRow[] {
  return rows
    .filter((r) => r.topic.slug !== OTHER && r.filed >= MIN_STANDOUT_BILLS && r.times !== null && r.times > STANDOUT_TIMES)
    .sort((a, b) => b.times! - a.times! || b.filed - a.filed)
    .slice(0, most);
}

/** Where a bar chart's scale ends: the first round figure (1, 2, 2.5 or 5 times a power of ten) at or above the largest value. */
export function roundEnd(top: number): number {
  if (!(top > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(top));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= top * (1 - 1e-9)) return step * power;
  return 10 * power;
}

/** A topic's name for the middle of a sentence: only its first letter is lowered, so "Native American affairs" keeps its capitals. */
export const topicInWords = (t: StateTopic) => t.label.charAt(0).toLowerCase() + t.label.slice(1);

/** A state's address on this site: its two letters in lower case. */
export const statePath = (state: string) => `/state/${state.toLowerCase()}`;

/* ---------- Every state by every topic ---------- */

/** How a state's share of a topic sits beside the middle state's: -2 well below, -1 below, 0 about the usual, 1 above, 2 well above. */
export type Level = -2 | -1 | 0 | 1 | 2;
/** A share within this many bills of the middle state's counts as the usual one: two bills in a short session can be three times the usual share. */
export const MIN_GAP_BILLS = 5;
export const LEVEL_WORDS: Record<Level, string> = {
  [-2]: "under half the usual share",
  [-1]: "below the usual share",
  [0]: "about the usual share",
  [1]: "above the usual share",
  [2]: "twice the usual share or more",
};

/** The level for a ratio to the middle state, given how many bills the state filed on the topic and how many the usual share would have been. */
export function levelOf(times: number, filed: number, usual: number): Level {
  if (Math.abs(filed - usual) < MIN_GAP_BILLS) return 0;
  if (times >= 2) return 2;
  if (times > 1.25) return 1;
  if (times >= 0.8) return 0;
  return times >= 0.5 ? -1 : -2;
}

export interface GridCell {
  filed: number;
  share: number | null;
  times: number | null;
  /** Null when no share could be worked out for the state, or the middle state has none of the topic. */
  level: Level | null;
}
export interface TopicGrid {
  /** The columns: the topic with the most bills first, "other" last. */
  topics: StateTopic[];
  /** One row per counted state, in the order given (their codes, unless the caller sorts them); `cells` runs with `topics`. */
  states: { state: string; all: number; cells: GridCell[] }[];
}

/** Every counted state against every topic, each cell set beside the middle state. */
export function topicGrid(cells: TopicCell[]): TopicGrid {
  const { rows, coverage: cover } = topicRows(cells);
  const topics = rows.map((r) => r.topic);
  const columns = topics.map((t) => {
    const { rows: of, middle } = stateRows(cells, t.slug);
    return { by: new Map(of.map((r) => [r.state, r])), middle };
  });
  const states = cover.counted.map((state) => ({
    state,
    all: columns[0]?.by.get(state)?.all ?? 0,
    cells: columns.map(({ by, middle }) => {
      const r = by.get(state);
      if (!r) return { filed: 0, share: null, times: null, level: null };
      // The usual count is what the middle state's share would come to among this state's bills.
      return { filed: r.filed, share: r.share, times: r.times, level: r.times !== null && middle ? levelOf(r.times, r.filed, middle * r.all) : null };
    }),
  }));
  return { topics, states };
}

/* ---------- This session beside the last ---------- */

/**
 * The two sessions compared in each legislature: its latest regular session
 * with enough bills to work out shares, and the regular session before that
 * (n = 1 and 2). Special sessions are left out, by the flag and by name,
 * because some states do not set the flag; they are called for one purpose and
 * would say nothing about what a legislature turns to by itself. A session
 * that has just opened takes its place once it has MIN_STATE_BILLS bills.
 * SQL, because the sorting job and the pages must pick the same sessions.
 */
export const COMPARED_SESSIONS_SQL = `
  select id, state, name, active, "startDate", "endDate", n from (
    select s.id, s.state, s.name, s.active, s."startDate", s."endDate",
      row_number() over (partition by s.state order by s."startDate" desc, s.id desc) as n
    from "StateSession" s
    where not s.special and s.name !~* 'special|called|extraordinary' and s."startDate" is not null
      and (select count(*) from "StateBill" b where b."sessionId" = s.id and b.kind in (${TOPIC_KINDS.map((k) => `'${k}'`).join(", ")})) >= ${MIN_STATE_BILLS}
  ) ranked where n <= 2`;

/** Bills in one of a legislature's two compared sessions on one topic; topic null means not sorted yet. */
export interface SessionCell {
  state: string;
  /** 1 for the latest session, 2 for the one before. */
  n: number;
  session: string;
  start: Date | null;
  end: Date | null;
  /** Whether the legislature lists the session as current. */
  active: boolean;
  topic: string | null;
  filed: number;
}

export interface SessionSide {
  name: string;
  start: Date | null;
  end: Date | null;
  active: boolean;
  /** Bills of the kinds that are sorted, and how many of them are. */
  bills: number;
  sorted: number;
}

/** One topic's share of a legislature's bills in the latest session beside the one before. */
export interface ChangeRow {
  topic: StateTopic;
  now: number;
  before: number;
  nowShare: number;
  beforeShare: number;
  /** The change in share, in percentage points: 0.02 is two points more. */
  points: number;
  /** Set against the earlier share the way a state is set against the middle state: 0 unless the change is at least MIN_GAP_BILLS bills. */
  level: Level;
}

export interface StateChange {
  state: string;
  now: SessionSide;
  before: SessionSide;
  /** Both sessions are sorted far enough to compare. */
  ready: boolean;
  /** The largest rise first, the largest fall last; "other" left out. Empty until ready. */
  rows: ChangeRow[];
}

export const CHANGE_WORDS: Record<Level, string> = {
  [-2]: "under half its earlier share",
  [-1]: "a smaller share",
  [0]: "about the same share",
  [1]: "a larger share",
  [2]: "twice its earlier share or more",
};

/** A change in share in words: "up 2.1 points", "down 0.4 points", "no change". */
export function pointsWords(points: number): string {
  const x = Math.round(Math.abs(points) * 1000) / 10;
  if (x === 0) return "no change";
  return `${points > 0 ? "up" : "down"} ${x} point${x === 1 ? "" : "s"}`;
}

/** Each legislature that has two sessions to compare, in alphabetical order of its code. */
export function sessionChanges(cells: SessionCell[]): StateChange[] {
  const states = [...new Set(cells.map((c) => c.state))].sort();
  return states.flatMap((state) => {
    const side = (n: number): SessionSide | null => {
      const of = cells.filter((c) => c.state === state && c.n === n);
      if (!of.length) return null;
      const bills = of.reduce((sum, c) => sum + c.filed, 0);
      return { name: of[0].session, start: of[0].start, end: of[0].end, active: of[0].active, bills, sorted: of.filter((c) => c.topic).reduce((sum, c) => sum + c.filed, 0) };
    };
    const now = side(1);
    const before = side(2);
    if (!now || !before) return [];
    const enough = (s: SessionSide) => s.sorted >= MIN_STATE_BILLS && s.sorted / s.bills >= SORTED_ENOUGH;
    const ready = enough(now) && enough(before);
    const count = (n: number, slug: string) => cells.find((c) => c.state === state && c.n === n && c.topic === slug)?.filed ?? 0;
    const rows = !ready
      ? []
      : STATE_TOPICS.filter((t) => t.slug !== OTHER)
          .map((topic): ChangeRow => {
            const a = count(1, topic.slug);
            const b = count(2, topic.slug);
            const nowShare = a / now.sorted;
            const beforeShare = b / before.sorted;
            const times = beforeShare > 0 ? nowShare / beforeShare : nowShare > 0 ? Infinity : 1;
            // What the earlier share would come to among this session's bills.
            return { topic, now: a, before: b, nowShare, beforeShare, points: nowShare - beforeShare, level: levelOf(times, a, beforeShare * now.sorted) };
          })
          .sort((x, y) => y.points - x.points || x.topic.label.localeCompare(y.topic.label));
    return [{ state, now, before, ready, rows }];
  });
}

/** The count across legislatures is shown only once this many can be compared: "rose in 2 of 3" says nothing. */
export const MIN_COMPARED = 10;

/** How one topic moved across the legislatures that can be compared. */
export interface TopicShift {
  topic: StateTopic;
  /** Legislatures where it takes a larger share than last session, and a smaller one. */
  up: number;
  down: number;
  /** The change in the middle legislature, in percentage points as a fraction. */
  middle: number | null;
}

/** One row per topic over the legislatures ready to compare, the topic that rose in the most of them first. */
export function topicShifts(changes: StateChange[]): { rows: TopicShift[]; compared: number; waiting: number } {
  const ready = changes.filter((c) => c.ready);
  const rows = STATE_TOPICS.filter((t) => t.slug !== OTHER)
    .map((topic) => {
      const of = ready.map((c) => c.rows.find((r) => r.topic.slug === topic.slug)!);
      return { topic, up: of.filter((r) => r.level > 0).length, down: of.filter((r) => r.level < 0).length, middle: median(of.map((r) => r.points)) };
    })
    .sort((a, b) => b.up - b.down - (a.up - a.down) || b.up - a.up || a.topic.label.localeCompare(b.topic.label));
  return { rows, compared: ready.length, waiting: changes.length - ready.length };
}
