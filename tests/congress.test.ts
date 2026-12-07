import { describe, expect, it } from "vitest";
import {
  congressForDate,
  congressRange,
  congressStartYear,
  parseMeasureRef,
  sessionsStarted,
  sessionYear,
} from "../src/lib/congress";
import { districtFromCensus } from "../src/lib/states";
import { dateOnly, zonedToUtc } from "../src/lib/time";

describe("congress numbering", () => {
  it("maps dates to Congress numbers, including the January rollover", () => {
    expect(congressStartYear(119)).toBe(2025);
    expect(congressForDate(new Date("2026-12-07T12:00:00Z"))).toBe(119);
    expect(congressForDate(new Date("2027-01-02T23:59:00Z"))).toBe(119);
    expect(congressForDate(new Date("2027-01-03T00:00:00Z"))).toBe(120);
    expect(congressForDate(new Date("2025-01-03T00:00:00Z"))).toBe(119);
    expect(congressForDate(new Date("2024-06-01T00:00:00Z"))).toBe(118);
  });

  it("gives ranges and session years", () => {
    expect(congressRange(120).start.toISOString()).toBe("2027-01-03T00:00:00.000Z");
    expect(congressRange(120).end.toISOString()).toBe("2029-01-03T00:00:00.000Z");
    expect(sessionYear(119, 2)).toBe(2026);
    expect(sessionsStarted(119, new Date("2025-06-01"))).toEqual([1]);
    expect(sessionsStarted(119, new Date("2026-12-07"))).toEqual([1, 2]);
    expect(sessionsStarted(120, new Date("2026-12-07"))).toEqual([]);
  });
});

describe("parseMeasureRef", () => {
  it("recognises bills in both chambers' notation", () => {
    expect(parseMeasureRef("H RES 1075")).toEqual({ type: "hres", number: 1075 });
    expect(parseMeasureRef("H R 4626")).toEqual({ type: "hr", number: 4626 });
    expect(parseMeasureRef("H.R. 1")).toEqual({ type: "hr", number: 1 });
    expect(parseMeasureRef("S. 5")).toEqual({ type: "s", number: 5 });
    expect(parseMeasureRef("S.J.Res. 12")).toEqual({ type: "sjres", number: 12 });
    expect(parseMeasureRef("H CON RES 14")).toEqual({ type: "hconres", number: 14 });
    expect(parseMeasureRef("S.Res. 979")).toEqual({ type: "sres", number: 979 });
  });

  it("returns null for things that are not bills", () => {
    for (const ref of ["PN806-1", "QUORUM", "JOURNAL", "S.Amdt. 2851", "", null, undefined]) {
      expect(parseMeasureRef(ref)).toBeNull();
    }
  });
});

describe("time helpers", () => {
  it("converts Eastern wall-clock time across DST", () => {
    expect(zonedToUtc(2026, 1, 15, 9, 30).toISOString()).toBe("2026-01-15T14:30:00.000Z");
    expect(zonedToUtc(2026, 7, 15, 9, 30).toISOString()).toBe("2026-07-15T13:30:00.000Z");
    expect(zonedToUtc(2026, 11, 1, 23, 0).toISOString()).toBe("2026-11-02T04:00:00.000Z");
  });

  it("keeps the calendar date of midnight-Eastern timestamps", () => {
    expect(dateOnly("2025-07-01T04:00:00Z")?.toISOString()).toBe("2025-07-01T00:00:00.000Z");
    expect(dateOnly("")).toBeNull();
    expect(dateOnly("nonsense")).toBeNull();
  });
});

describe("districtFromCensus", () => {
  it("treats at-large and delegate codes as district 0", () => {
    expect(districtFromCensus("37")).toBe(37);
    expect(districtFromCensus("00")).toBe(0);
    expect(districtFromCensus("98")).toBe(0);
    expect(districtFromCensus("ZZ")).toBeNull();
  });
});
