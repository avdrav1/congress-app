import { describe, expect, it } from "vitest";
import { readClaudeCodeEvents } from "../src/lib/claude-code";
import { ISSUES } from "../src/lib/issues";
import {
  coverage, median, MIN_RECENT_BILLS, MIN_STATE_BILLS, OTHER, percentWords, portion, readBillLines, readTopics, STATE_TOPICS, stateRows, stateTopic, timesWords,
  TITLE_MAX, TOPIC_SCHEMA, topicPrompt, topicRows, topicSystemPrompt, type TopicCell,
  levelOf, MIN_GAP_BILLS, MIN_STANDOUT_BILLS, roundEnd, standouts, statePath, topicGrid, topicsOfState, pointsWords, sessionChanges, topicShifts, type SessionCell } from "../src/lib/state-topics";

const cell = (state: string, topic: string | null, filed: number, more: Partial<TopicCell> = {}): TopicCell => ({ state, topic, filed, recent: 0, passed: 0, law: 0, ...more });

describe("the state topic list", () => {
  it("is the issues visitors follow plus one place for the rest, each described for the model", () => {
    expect(STATE_TOPICS.map((t) => t.slug)).toEqual([...ISSUES.map((i) => i.slug), OTHER]);
    for (const t of STATE_TOPICS) expect(t.covers.length, t.slug).toBeGreaterThan(10);
    expect(stateTopic("health")?.label).toBe("Health");
    expect(stateTopic("nonsense")).toBeNull();
    expect(stateTopic(null)).toBeNull();
  });

  it("names every topic in the instructions and in the answer form, and takes no side", () => {
    const system = topicSystemPrompt();
    for (const t of STATE_TOPICS) expect(system).toContain(`- ${t.slug}: `);
    expect(JSON.parse(TOPIC_SCHEMA).properties.labels.items.properties.topic.enum).toEqual(STATE_TOPICS.map((t) => t.slug));
    expect(system).toMatch(/never says whether the bill is good or bad/);
  });
});

describe("asking for topics", () => {
  it("numbers the bills from 1, one to a line, with long titles cut", () => {
    const prompt = topicPrompt([
      { state: "GA", title: "Motor vehicles;\n  school zone cameras" },
      { state: "TX", title: "x".repeat(TITLE_MAX + 50) },
    ]);
    const lines = prompt.split("\n").filter((l) => /^\d+\. /.test(l));
    expect(lines[0]).toBe("1. [GA] Motor vehicles; school zone cameras");
    expect(lines[1]).toBe(`2. [TX] ${"x".repeat(TITLE_MAX)}`);
    expect(prompt).toMatch(/^Sort these 2 bills\./);
  });

  it("keeps answers that name a bill in the list and a topic on the list", () => {
    const got = readTopics({ labels: [{ n: 1, topic: "health" }, { n: 3, topic: "taxes" }, { n: 4, topic: "taxes" }, { n: 0, topic: "taxes" }, { n: 2, topic: "sports" }, { n: 1.5, topic: "crime" }, null] }, 3);
    expect([...got]).toEqual([[0, "health"], [2, "taxes"]]);
  });

  it("drops a bill answered twice with different topics, and keeps one answered twice the same", () => {
    const got = readTopics({ labels: [{ n: 1, topic: "health" }, { n: 1, topic: "crime" }, { n: 2, topic: "jobs" }, { n: 2, topic: "jobs" }] }, 2);
    expect([...got]).toEqual([[1, "jobs"]]);
  });

  it("reads a list of bills from JSON lines and passes over anything else", () => {
    const text = ['{"id":"ga-2027_28-hb1","state":"GA","title":"Taxes; a \\"new\\" credit"}', "", "psql: notice", '{"id":"x","state":"GA"}', "{broken", '{"id":"tx-90-sb2","state":"TX","title":"Water"}'].join("\n");
    expect(readBillLines(text)).toEqual([
      { id: "ga-2027_28-hb1", state: "GA", title: 'Taxes; a "new" credit' },
      { id: "tx-90-sb2", state: "TX", title: "Water" },
    ]);
  });

  it("gives nothing for an answer in the wrong form", () => {
    expect(readTopics(undefined, 5).size).toBe(0);
    expect(readTopics({ labels: "health" }, 5).size).toBe(0);
  });

  it("reads the answer out of what Claude Code prints", () => {
    const line = (o: object) => JSON.stringify(o);
    const ok = readClaudeCodeEvents(line({ type: "result", subtype: "success", is_error: false, structured_output: { labels: [{ n: 1, topic: "housing" }] }, usage: { input_tokens: 10, output_tokens: 4 } }));
    expect(ok.error).toBeNull();
    expect([...readTopics(ok.output, 1)]).toEqual([[0, "housing"]]);
    const limited = readClaudeCodeEvents(line({ type: "result", subtype: "success", is_error: true, api_error_status: 429, result: "You have hit your usage limit" }));
    expect(limited.limit).toBe(true);
    expect(limited.output).toBeUndefined();
  });
});

describe("counting topics", () => {
  it("finds the middle value", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it("gives no share below the minimum, and none of nothing", () => {
    expect(portion(5, 49, 50)).toBeNull();
    expect(portion(5, 50, 50)).toBe(0.1);
    expect(portion(0, 0, 0)).toBeNull();
  });

  it("writes percentages without false precision", () => {
    expect(percentWords(0)).toBe("0%");
    expect(percentWords(0.0004)).toBe("under 0.1%");
    expect(percentWords(0.0345)).toBe("3.5%");
    expect(percentWords(0.07)).toBe("7%");
    expect(percentWords(0.234)).toBe("23%");
  });

  it("puts a ratio to the middle state in words", () => {
    expect(timesWords(1.1)).toBe("about the usual share");
    expect(timesWords(0.8)).toBe("about the usual share");
    expect(timesWords(2.26)).toBe("2.3 times the usual share");
    expect(timesWords(0.42)).toBe("0.4 times the usual share");
    expect(timesWords(0.01)).toBe("far below the usual share");
  });

  it("counts a state only once nearly all of its bills are sorted", () => {
    const c = coverage([cell("GA", "health", 90), cell("GA", null, 10), cell("TX", "health", 80), cell("TX", null, 20), cell("AL", null, 40)]);
    expect(c).toEqual({ bills: 240, sorted: 170, counted: ["GA"], waiting: ["AL", "TX"] });
  });

  it("totals each topic over the counted states only, most bills first and the catch-all last", () => {
    const cells = [
      cell("GA", "health", 60, { recent: 30, passed: 10, law: 4 }),
      cell("GA", "taxes", 40, { recent: 20, passed: 5, law: 1 }),
      cell("GA", OTHER, 100, { recent: 50 }),
      cell("NY", "taxes", 300, { recent: 100, passed: 20, law: 2 }),
      cell("TX", "health", 500),
      cell("TX", null, 500),
    ];
    const { rows, sorted, recent, coverage: c } = topicRows(cells);
    expect(c.counted).toEqual(["GA", "NY"]);
    expect(sorted).toBe(500);
    expect(recent).toBe(200);
    expect(rows.slice(0, 2).map((r) => [r.topic.slug, r.filed, r.states, r.passed, r.law, r.recent])).toEqual([
      ["taxes", 340, 2, 25, 3, 120],
      ["health", 60, 1, 10, 4, 30],
    ]);
    expect(rows[0].share).toBeCloseTo(0.68);
    expect(rows[0].recentShare).toBeCloseTo(0.6);
    expect(rows.at(-1)?.topic.slug).toBe(OTHER);
    expect(rows.at(-1)?.filed).toBe(100);
    expect(rows.find((r) => r.topic.slug === "housing")).toMatchObject({ filed: 0, states: 0, share: 0 });
  });

  it("gives no share of recent bills when few were introduced", () => {
    const { rows } = topicRows([cell("GA", "health", 200, { recent: MIN_RECENT_BILLS - 1 })]);
    expect(rows[0].recentShare).toBeNull();
    expect(rows[0].share).toBe(1);
  });

  it("compares each state's share with the middle state's", () => {
    const cells = [
      cell("GA", "health", 10), cell("GA", "taxes", 90),
      cell("NY", "health", 40), cell("NY", "taxes", 160),
      cell("TX", "health", 60), cell("TX", "taxes", 140),
      cell("WY", "health", 3), cell("WY", "taxes", MIN_STATE_BILLS - 4),
      cell("OH", "taxes", 100),
      cell("FL", "health", 900), cell("FL", null, 900),
    ];
    const { rows, middle, total } = stateRows(cells, "health");
    // Shares: TX 0.3, NY 0.2, GA 0.1, OH 0; Wyoming has too few bills and Florida is not sorted far enough.
    expect(middle).toBeCloseTo(0.15);
    expect(rows.map((r) => r.state)).toEqual(["TX", "NY", "GA", "OH", "WY"]);
    expect(rows[0]).toMatchObject({ filed: 60, all: 200, share: 0.3 });
    expect(rows[0].times).toBeCloseTo(2);
    expect(rows[3]).toMatchObject({ state: "OH", filed: 0, share: 0, times: 0 });
    expect(rows[4]).toMatchObject({ state: "WY", filed: 3, share: null, times: null });
    expect(total?.filed).toBe(113);
  });

  it("works out no ratio when the middle state has none", () => {
    const { rows, middle } = stateRows([cell("GA", "taxes", 100), cell("NY", "taxes", 100), cell("TX", "health", 60), cell("TX", "taxes", 40)], "health");
    expect(middle).toBe(0);
    expect(rows[0]).toMatchObject({ state: "TX", times: null });
  });
});

describe("one state's topics", () => {
  // Three states of 100 bills each. Health is 40%, 20% and 10% of them, so the middle state is at 20%.
  const cells = [
    cell("OH", "health", 40, { passed: 10, law: 4, recent: 6 }), cell("OH", "taxes", 55, { passed: 5, law: 1 }), cell("OH", OTHER, 5),
    cell("TX", "health", 20), cell("TX", "taxes", 80),
    cell("VT", "health", 10), cell("VT", "taxes", 90),
    cell("WY", "health", 3), cell("WY", null, 60),
  ];

  it("sets each topic beside the middle state and adds the state up", () => {
    const oh = topicsOfState(cells, "OH");
    expect(oh.counted).toBe(true);
    expect([oh.all, oh.passed, oh.law, oh.recent]).toEqual([100, 15, 5, 6]);
    expect(oh.rows.length).toBe(STATE_TOPICS.length);
    expect(oh.rows.slice(0, 2).map((r) => r.topic.slug)).toEqual(["taxes", "health"]);
    expect(oh.rows.at(-1)!.topic.slug).toBe(OTHER);
    const health = oh.rows.find((r) => r.topic.slug === "health")!;
    expect(health).toMatchObject({ filed: 40, share: 0.4, middle: 0.2, times: 2, passed: 10, law: 4 });
    expect(oh.rows.find((r) => r.topic.slug === "housing")).toMatchObject({ filed: 0, share: 0, passed: 0 });
  });

  it("does not count a state that is not sorted far enough, or has no bills", () => {
    expect(topicsOfState(cells, "WY")).toMatchObject({ counted: false, rows: [], all: 0 });
    expect(topicsOfState(cells, "ZZ").counted).toBe(false);
  });

  it("names the topics well above the usual share, but never on a handful of bills", () => {
    const oh = topicsOfState(cells, "OH");
    expect(standouts(oh.rows).map((r) => r.topic.slug)).toEqual(["health"]);
    expect(standouts(topicsOfState(cells, "TX").rows)).toEqual([]);
    const few = oh.rows.map((r) => (r.topic.slug === "health" ? { ...r, filed: MIN_STANDOUT_BILLS - 1 } : r));
    expect(standouts(few)).toEqual([]);
    const other = oh.rows.map((r) => (r.topic.slug === OTHER ? { ...r, filed: 50, times: 9 } : r));
    expect(standouts(other).map((r) => r.topic.slug)).toEqual(["health"]);
  });

  it("ends a chart's scale on a round figure that no bar passes", () => {
    expect(roundEnd(0)).toBe(1);
    expect(roundEnd(17_300)).toBe(20_000);
    expect(roundEnd(20_000)).toBe(20_000);
    expect(roundEnd(2_100)).toBe(2_500);
    expect(roundEnd(0.4)).toBeCloseTo(0.5);
    expect(roundEnd(0.07)).toBeCloseTo(0.1);
    expect(roundEnd(6)).toBe(10);
  });

  it("addresses a state by its two letters in lower case", () => {
    expect(statePath("OH")).toBe("/state/oh");
  });
});

describe("the state-by-topic grid", () => {
  it("puts a ratio to the middle state on one of five levels", () => {
    expect(levelOf(2.4, 48, 20)).toBe(2);
    expect(levelOf(1.5, 30, 20)).toBe(1);
    expect(levelOf(1.1, 110, 100)).toBe(0);
    expect(levelOf(0.6, 12, 20)).toBe(-1);
    expect(levelOf(0.2, 4, 20)).toBe(-2);
    expect(levelOf(0, 0, 20)).toBe(-2);
  });

  it("calls a difference of a few bills the usual share, however large the ratio", () => {
    expect(levelOf(3, 3, 1)).toBe(0);
    expect(levelOf(0, 0, MIN_GAP_BILLS - 1)).toBe(0);
    expect(levelOf(0, 0, MIN_GAP_BILLS)).toBe(-2);
  });

  it("sets every counted state against every topic, the largest topic first", () => {
    // Health is 40%, 20% and 10% of three states' 100 bills: the middle is 20%.
    const cells = [
      cell("OH", "health", 40), cell("OH", "taxes", 60),
      cell("TX", "health", 20), cell("TX", "taxes", 80),
      cell("VT", "health", 10), cell("VT", "taxes", 90),
      cell("GU", "health", 4), cell("GU", "taxes", 6),
      cell("WY", "health", 3), cell("WY", null, 60),
    ];
    const grid = topicGrid(cells);
    expect(grid.topics.slice(0, 2).map((t) => t.slug)).toEqual(["taxes", "health"]);
    expect(grid.topics.at(-1)!.slug).toBe(OTHER);
    expect(grid.states.map((s) => s.state)).toEqual(["GU", "OH", "TX", "VT"]);
    const health = (state: string) => grid.states.find((s) => s.state === state)!.cells[1];
    expect(health("OH")).toMatchObject({ filed: 40, share: 0.4, times: 2, level: 2 });
    expect(health("TX").level).toBe(0);
    expect(health("VT").level).toBe(-1);
    // Too few bills for a share, so no level; and a topic no state has is left blank everywhere.
    expect(health("GU")).toMatchObject({ filed: 4, share: null, level: null });
    expect(grid.states.every((s) => s.cells.length === STATE_TOPICS.length && s.cells[5].level === null)).toBe(true);
  });
});

describe("this session beside the last", () => {
  const side = (state: string, n: number, counts: Record<string, number>, unsorted = 0, active = n === 1): SessionCell[] =>
    [...Object.entries(counts), ...(unsorted ? [[null, unsorted] as const] : [])].map(([topic, filed]) => ({
      state,
      n,
      session: n === 1 ? "2026 Regular Session" : "2025 Regular Session",
      start: new Date(n === 1 ? "2026-01-14" : "2025-01-08"),
      end: null,
      active,
      topic: topic as string | null,
      filed: filed as number,
    }));

  it("works out each topic's share then and now, the largest rise first", () => {
    const cells = [...side("OH", 1, { housing: 30, health: 40, taxes: 30 }), ...side("OH", 2, { housing: 20, health: 120, taxes: 60 })];
    const [oh] = sessionChanges(cells);
    expect(oh).toMatchObject({ state: "OH", ready: true, now: { bills: 100, sorted: 100, active: true }, before: { bills: 200, sorted: 200, active: false } });
    expect(oh.rows[0].topic.slug).toBe("housing");
    const housing = oh.rows[0];
    expect(housing).toMatchObject({ now: 30, before: 20, nowShare: 0.3, beforeShare: 0.1, level: 2 });
    expect(housing.points).toBeCloseTo(0.2);
    const health = oh.rows.at(-1)!;
    expect(health).toMatchObject({ topic: { slug: "health" }, level: -1 });
    expect(health.points).toBeCloseTo(-0.2);
    expect(oh.rows.find((r) => r.topic.slug === "taxes")!.level).toBe(0);
    expect(oh.rows.some((r) => r.topic.slug === "other")).toBe(false);
  });

  it("calls a change of a few bills no change, and a topic new this session a rise", () => {
    const [a] = sessionChanges([...side("SD", 1, { health: 96, housing: 4 }), ...side("SD", 2, { health: 99, housing: 1 })]);
    expect(a.rows.find((r) => r.topic.slug === "housing")!.level).toBe(0);
    const [b] = sessionChanges([...side("SD", 1, { health: 80, housing: 20 }), ...side("SD", 2, { health: 100 })]);
    expect(b.rows.find((r) => r.topic.slug === "housing")!.level).toBe(2);
  });

  it("waits until both sessions are sorted far enough, and needs two sessions", () => {
    const [waiting] = sessionChanges([...side("TX", 1, { health: 100 }), ...side("TX", 2, { health: 50 }, 50)]);
    expect(waiting).toMatchObject({ ready: false, rows: [], before: { bills: 100, sorted: 50 } });
    expect(sessionChanges(side("WY", 1, { health: 100 }))).toEqual([]);
  });

  it("counts across legislatures where each topic rose and fell", () => {
    const changes = sessionChanges([
      ...side("OH", 1, { housing: 30, health: 70 }),
      ...side("OH", 2, { housing: 10, health: 90 }),
      ...side("PA", 1, { housing: 40, health: 60 }),
      ...side("PA", 2, { housing: 20, health: 80 }),
      ...side("TX", 1, { health: 100 }),
      ...side("TX", 2, { health: 50 }, 50),
    ]);
    const { rows, compared, waiting } = topicShifts(changes);
    expect({ compared, waiting }).toEqual({ compared: 2, waiting: 1 });
    expect(rows[0]).toMatchObject({ topic: { slug: "housing" }, up: 2, down: 0 });
    expect(rows[0].middle).toBeCloseTo(0.2);
    expect(rows.at(-1)).toMatchObject({ topic: { slug: "health" }, up: 0, down: 2 });
  });

  it("puts a change in share into words", () => {
    expect(pointsWords(0.021)).toBe("up 2.1 points");
    expect(pointsWords(-0.004)).toBe("down 0.4 points");
    expect(pointsWords(0.01)).toBe("up 1 point");
    expect(pointsWords(0.0002)).toBe("no change");
  });
});
