import { describe, expect, it } from "vitest";
import { agoWords, blocker, DAILY, DAILY_ORDER, isStale, judge, judgeByHand, judgeDaily, lateStates, safeError, STATE_DAILY, type Run } from "../src/lib/pipelines";

const now = new Date("2026-12-24T14:00:00Z");
const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3_600_000);
const run = (job: string, hoursAgo: number, ok: boolean | null = true, error: string | null = null): Run => ({ job, startedAt: at(hoursAgo), finishedAt: ok === null ? null : at(hoursAgo - 0.01), ok, error });
/** A good run of every daily load, `hoursAgo` hours back. */
const day = (hoursAgo: number, but: Record<string, boolean | null | "skip"> = {}): Run[] =>
  DAILY_ORDER.flatMap((job) => (but[job] === "skip" ? [] : [run(job, hoursAgo, but[job] === undefined ? true : (but[job] as boolean | null))]));
const health = (runs: Run[]) => Object.fromEntries(judgeDaily(runs, now).map((v) => [v.pipeline.job, v.health]));

describe("judging one load", () => {
  const p = STATE_DAILY;
  it("is up to date after a good run within a day and a half, and out of date after", () => {
    expect(judge(p, [run(p.job, 3)], now, true)).toMatchObject({ health: "ok", failures: 0 });
    expect(judge(p, [run(p.job, 35)], now, true).health).toBe("ok");
    expect(judge(p, [run(p.job, 40)], now, true).health).toBe("late");
  });

  it("is failing after a failed run, and keeps the time of the last good one", () => {
    const v = judge(p, [run(p.job, 3, false, "boom"), run(p.job, 27, false), run(p.job, 51)], now, true);
    expect(v).toMatchObject({ health: "failing", failures: 2 });
    expect(v.fetchedAt!.getTime()).toBeCloseTo(at(51).getTime(), -5);
  });

  it("takes a run with no result for running at first and dead later", () => {
    expect(judge(p, [run(p.job, 1, null), run(p.job, 25)], now, true)).toMatchObject({ health: "running", failures: 0 });
    expect(judge(p, [run(p.job, 20, null), run(p.job, 44)], now, true)).toMatchObject({ health: "failing", failures: 1 });
  });

  it("knows a load that never ran, and expects nothing daily of one run by hand", () => {
    expect(judge(p, [], now, true)).toMatchObject({ health: "never", fetchedAt: null, last: null });
    expect(judge(p, [run(p.job, 24 * 30)], now, false).health).toBe("hand");
    expect(judge(p, [run(p.job, 24 * 30, false)], now, false).health).toBe("failing");
  });
});

describe("judging the daily run", () => {
  it("finds every load up to date after a clean run", () => {
    expect(Object.values(health(day(5))).every((h) => h === "ok")).toBe(true);
  });

  it("holds up only the loads that build on the one that failed", () => {
    // Today bills failed. The run carried on with everything that does not need bills.
    const needBills = ["floor-remarks", "law-rules", "law-spending", "bill-texts", "omnibus"];
    const today = day(5, { bills: false, ...Object.fromEntries(needBills.map((j) => [j, "skip" as const])) });
    const h = health([...today, ...day(29)]);
    expect(h.members).toBe("ok");
    expect(h.bills).toBe("failing");
    expect(h["house-votes"]).toBe("ok");
    expect(h["house-trades"]).toBe("ok");
    for (const job of needBills) expect(h[job], job).toBe("held");
    // Omnibus needs bill texts, which need bills: the cause named is the load that failed.
    expect(judgeDaily([...today, ...day(29)], now).find((v) => v.pipeline.job === "omnibus")!.heldBy!.job).toBe("bills");
  });

  it("leaves a load failing on its own account, and out of date when nothing it needs failed", () => {
    // Stock trades have failed for days; hearings do not need them but have not run in weeks.
    const runs = [...day(5, { "house-trades": false, hearings: "skip" }), run("house-trades", 29, false), run("hearings", 400)];
    const v = Object.fromEntries(judgeDaily(runs, now).map((x) => [x.pipeline.job, x]));
    expect(v["house-trades"]).toMatchObject({ health: "failing", failures: 2 });
    expect(v.hearings.health).toBe("late");
    expect(v["floor-remarks"].health).toBe("ok");
    expect(isStale(v.hearings.health) && isStale(v["house-trades"].health) && !isStale(v.members.health)).toBe(true);
  });

  it("does not call a load held when it ran after the failure", () => {
    const h = health([run("bills", 5, false), run("bill-texts", 2), ...day(29)]);
    expect(h["bill-texts"]).toBe("ok");
    expect(h["law-rules"]).toBe("held");
  });

  it("finds what a load is waiting on, through other loads, and nothing for one that stands alone", () => {
    expect(blocker("omnibus", new Set(["bills"]))).toBe("bills");
    expect(blocker("omnibus", new Set(["members"]))).toBe("members");
    expect(blocker("house-votes", new Set(["bills", "house-trades"]))).toBeNull();
    expect(blocker("zip-districts", new Set(DAILY_ORDER))).toBeNull();
    expect(blocker("members", new Set(["members"]))).toBeNull();
  });

  it("lists every load a load needs before it in the run", () => {
    for (const p of DAILY) for (const need of p.needs ?? []) expect(DAILY_ORDER.indexOf(need), `${p.job} needs ${need}`).toBeLessThan(DAILY_ORDER.indexOf(p.job));
  });
});

describe("loads run by hand", () => {
  it("lists the known ones and any other job found in the log", () => {
    const v = judgeByHand([run("lobbying", 300), run("mystery", 10, false), run("bills", 5)], now);
    expect(v.map((x) => [x.pipeline.job, x.health])).toEqual([["lobbying", "hand"], ["all-bill-texts", "never"], ["state", "never"], ["mystery", "failing"]]);
  });
});

describe("what a failed run said, for a public page", () => {
  it("keeps the first line and drops the stack", () => {
    expect(safeError("Error: house-trades needs the pdftotext command. Install poppler.\n    at pdfText (/srv/congress-app/src/x.ts:1:1)")).toBe("house-trades needs the pdftotext command. Install poppler.");
  });
  it("takes out query strings, keys and places on the server", () => {
    expect(safeError("Error: Giving up on https://api.example.gov/v1/x?api_key=SECRET123&page=2 after 5 attempts")).toBe("Giving up on https://api.example.gov/v1/x after 5 attempts");
    expect(safeError("TypeError: bad api_key=abc123 in request")).toBe("bad [removed] in request");
    expect(safeError("Error: ENOENT: no such file, open /srv/congress-app/data/raw/x.zip")).not.toContain("/srv");
    expect(safeError("Error: password: hunter2 rejected")).not.toContain("hunter2");
  });
  it("cuts a long line short and says nothing for no error", () => {
    expect(safeError(`Error: ${"x".repeat(500)}`).length).toBe(180);
    expect(safeError(null)).toBe("");
  });
});

describe("saying how long ago", () => {
  it("uses minutes, then hours, then days", () => {
    expect(agoWords(at(0), now)).toBe("just now");
    expect(agoWords(at(0.5), now)).toBe("30 minutes ago");
    expect(agoWords(at(1.5), now)).toBe("2 hours ago");
    expect(agoWords(at(29), now)).toBe("29 hours ago");
    expect(agoWords(at(24 * 15), now)).toBe("15 days ago");
    expect(agoWords(at(48), now)).toBe("2 days ago");
  });
});

describe("state legislatures not checked on time", () => {
  it("expects a daily check of one in session and a weekly check of one that is not", () => {
    const states = [
      { state: "OH", updatesCheckedAt: at(3), inSession: true },
      { state: "TX", updatesCheckedAt: at(40), inSession: true },
      { state: "DE", updatesCheckedAt: at(6 * 24), inSession: false },
      { state: "GA", updatesCheckedAt: at(8 * 24), inSession: false },
      { state: "PR", updatesCheckedAt: null, inSession: false },
    ];
    expect(lateStates(states, now).map((s) => s.state)).toEqual(["PR", "GA", "TX"]);
  });
});
