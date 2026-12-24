import { describe, expect, it } from "vitest";
import { MIN_BILLS_TO_CHART, scaleEnd, stepShares } from "../src/lib/funnel";
import { buildStrips, type TimelineMonth } from "../src/lib/money";
import shapes from "../src/data/state-shapes.json";

const month = (year: number, m: number, more: Partial<TimelineMonth> = {}): TimelineMonth => ({
  key: `${year}-${String(m).padStart(2, "0")}`, year, month: m, quarter: Math.ceil(m / 3), given: 0, gifts: 0, votes: 0, introduced: 0, reported: 0, trades: 0, lobbying: null, ...more,
});

describe("the funnel bars", () => {
  it("gives each step as a share of the bills introduced", () => {
    expect(stepShares({ reached: [200, 50, 20, 10, 6, 4] })).toEqual({ committee: 0.25, chamber: 0.1, law: 0.02 });
  });

  it("draws nothing for a group too small to chart", () => {
    expect(stepShares({ reached: [MIN_BILLS_TO_CHART - 1, 10, 5, 2, 1, 1] })).toBeNull();
    expect(stepShares({ reached: [MIN_BILLS_TO_CHART, 0, 0, 0, 0, 0] })).toEqual({ committee: 0, chamber: 0, law: 0 });
  });

  it("ends the scale at the first round figure that fits the longest bar", () => {
    const s = (committee: number) => ({ committee, chamber: 0, law: 0 });
    expect(scaleEnd([s(0.12), null, s(0.27)])).toBe(0.3);
    expect(scaleEnd([s(0.05)])).toBe(0.05);
    expect(scaleEnd([s(0.8)])).toBe(1);
    expect(scaleEnd([null])).toBe(0.05);
  });
});

describe("the money strips", () => {
  const timeline = [
    month(2025, 11, { given: 500, votes: 10, lobbying: 4 }),
    month(2025, 12, { given: -200, votes: 30, lobbying: 4 }),
    month(2026, 1, { given: 2000, votes: 30, trades: 3, lobbying: 8 }),
    month(2026, 2, { given: 1000, lobbying: 8 }),
    month(2026, 3, { lobbying: 8 }),
    month(2026, 4),
  ];

  it("gives one strip per kind of record on the same months, with trades for House members only", () => {
    expect(buildStrips(timeline, true).map((s) => s.key)).toEqual(["given", "votes", "introduced", "reported", "trades", "lobbying"]);
    expect(buildStrips(timeline, false).map((s) => s.key)).toEqual(["given", "votes", "introduced", "reported", "lobbying"]);
    for (const s of buildStrips(timeline, true)) expect(s.cells.reduce((n, c) => n + c.span, 0), s.key).toBe(timeline.length);
  });

  it("scales each strip to its own tallest bar and says when that was", () => {
    const [given, votes, introduced] = buildStrips(timeline, true);
    expect(given.peak).toBe(2000);
    expect(given.peakWhen).toBe("January 2026");
    expect(given.cells.map((c) => c.height)).toEqual([0.25, 0, 1, 0.5, 0, 0]);
    // Money handed back is drawn as nothing, but the figure is kept for the label.
    expect(given.cells[1].value).toBe(-200);
    // Two months tie: the first is named.
    expect(votes.peakWhen).toBe("December 2025");
    expect(introduced).toMatchObject({ peak: 0, peakWhen: null });
    expect(introduced.cells.every((c) => c.height === 0)).toBe(true);
  });

  it("draws lobbying one bar to a quarter, over the months of it that are shown, and marks quarters not loaded", () => {
    const lobbying = buildStrips(timeline, true).at(-1)!;
    expect(lobbying.cells.map((c) => [c.span, c.value, c.height, c.when])).toEqual([
      [2, 4, 0.5, "October to December 2025"],
      [3, 8, 1, "January to March 2026"],
      [1, null, 0, "April to June 2026"],
    ]);
    expect(lobbying.peakWhen).toBe("January to March 2026");
  });
});

describe("the state outlines", () => {
  it("cover the fifty states and the District of Columbia on the same drawing as the district map", () => {
    const drawn = Object.keys(shapes.shapes);
    expect(drawn).toHaveLength(51);
    expect(drawn).toContain("DC");
    expect(drawn).not.toContain("PR");
    expect([shapes.width, shapes.height]).toEqual([960, 600]);
    for (const d of Object.values(shapes.shapes)) expect(d.startsWith("M")).toBe(true);
  });
});
