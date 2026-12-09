import { describe, expect, it } from "vitest";
import { roughDollars } from "../src/lib/law-facts";
import { lawCitationQuery, parseDistrictSpending, parseRulesPage, parseTrackingCodes } from "../src/ingest/parsers/after-law";

describe("rules that cite a law", () => {
  it("searches for the three ways a law number is written", () => {
    expect(lawCitationQuery("119-21")).toBe('"Public Law 119-21" | "Pub. L. 119-21" | "P.L. 119-21"');
  });

  it("reads a page of Federal Register results", () => {
    const page = JSON.stringify({
      next_page_url: "https://www.federalregister.gov/api/v1/documents?page=2",
      results: [
        {
          document_number: "2026-22944", type: "Proposed Rule", title: "Modification to  Work Requirements", abstract: " The proposed rule would codify. ",
          publication_date: "2026-11-10", html_url: "https://www.federalregister.gov/documents/2026/11/10/2026-22944/x",
          agencies: [{ raw_name: "DEPARTMENT OF AGRICULTURE", name: "Agriculture Department" }, { raw_name: "FOOD AND NUTRITION SERVICE" }, { name: "Agriculture Department" }],
        },
        { document_number: "2026-1", type: "Notice", title: "A notice", publication_date: "2026-11-10", html_url: "https://example.test/" },
        { document_number: "2026-2", type: "Rule", title: "No date", html_url: "https://example.test/" },
      ],
    });
    const { rules, nextUrl } = parseRulesPage(page);
    expect(nextUrl).toBe("https://www.federalregister.gov/api/v1/documents?page=2");
    expect(rules).toEqual([
      {
        id: "2026-22944", type: "Proposed Rule", title: "Modification to Work Requirements", abstract: "The proposed rule would codify.",
        agencies: ["Agriculture Department", "FOOD AND NUTRITION SERVICE"], publishedAt: new Date("2026-11-10T00:00:00Z"),
        url: "https://www.federalregister.gov/documents/2026/11/10/2026-22944/x",
      },
    ]);
    expect(parseRulesPage("{}")).toEqual({ rules: [], nextUrl: null });
  });
});

describe("spending tracked under a law", () => {
  it("groups the Treasury's codes by law and drops codes that cover several laws", () => {
    const codes = parseTrackingCodes(
      JSON.stringify({
        codes: [
          { code: "Z", public_law: "Emergency P.L. 117-58" },
          { code: "1", public_law: "Non-emergency P.L. 117-58" },
          { code: "O", public_law: "Non-emergency P.L. 116-136|Non-emergency P.L. 116-139" },
          { code: "Q", public_law: "Not Designated Nonemergency/Emergency/Disaster/Wildfire Suppression" },
          { code: "AAN", public_law: "Emergency P.L. 119-75" },
        ],
      }),
    );
    expect([...codes]).toEqual([
      ["117-58", ["Z", "1"]],
      ["119-75", ["AAN"]],
    ]);
  });

  it("reads districts, at-large seats, delegates and money in no one district", () => {
    const rows = parseDistrictSpending(
      JSON.stringify({
        results: [
          { shape_code: "5401", aggregated_amount: 770233451.03, total_outlays: 404301051.74 },
          { shape_code: "0200", aggregated_amount: 10, total_outlays: 4 },
          { shape_code: "1198", aggregated_amount: 20, total_outlays: 0 },
          { shape_code: "0690", aggregated_amount: 5, total_outlays: 1 },
          { shape_code: "", aggregated_amount: 250000, total_outlays: 0 },
          { shape_code: "1213", aggregated_amount: -334450.2, total_outlays: null },
        ],
      }),
    );
    expect(rows).toEqual([
      { state: "WV", district: 1, obligated: BigInt(770233451), outlays: BigInt(404301052) },
      { state: "AK", district: 0, obligated: BigInt(10), outlays: BigInt(4) },
      { state: "DC", district: 0, obligated: BigInt(20), outlays: BigInt(0) },
      { state: "CA", district: null, obligated: BigInt(5), outlays: BigInt(1) },
      { state: null, district: null, obligated: BigInt(250000), outlays: BigInt(0) },
      { state: "FL", district: 13, obligated: BigInt(-334450), outlays: BigInt(0) },
    ]);
  });

  it("rounds sums for reading", () => {
    expect(roughDollars(477091973365)).toBe("$477 billion");
    expect(roughDollars(4_230_000_000)).toBe("$4.2 billion");
    expect(roughDollars(310_400_000)).toBe("$310 million");
    expect(roughDollars(2_340_000)).toBe("$2.3 million");
    expect(roughDollars(12_400)).toBe("$12,400");
    expect(roughDollars(-2_196_742)).toBe("-$2.2 million");
  });
});

import { shadeBreaks, shadeOf } from "../src/lib/law-facts";

describe("shades of the spending map", () => {
  it("splits districts into groups of about the same size", () => {
    const amounts = [5, 1, 9, 3, 7, 2, 8, 4, 10, 6];
    const breaks = shadeBreaks(amounts);
    expect(breaks).toEqual([3, 5, 7, 9]);
    expect(amounts.map((n) => shadeOf(n, breaks)).sort()).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("ignores money taken back and districts with nothing", () => {
    expect(shadeBreaks([-50, 0, 10, 20, 30, 40, 50])).toEqual([20, 30, 40, 50]);
    expect(shadeOf(-50, [20])).toBeNull();
    expect(shadeOf(0, [20])).toBeNull();
    expect(shadeOf(undefined, [20])).toBeNull();
  });
  it("uses fewer shades when amounts repeat or are few", () => {
    expect(shadeBreaks([7, 7, 7, 7])).toEqual([]);
    expect(shadeOf(7, [])).toBe(0);
    expect(shadeBreaks([])).toEqual([]);
    const lopsided = shadeBreaks([1, 1, 1, 1, 1, 1, 1, 1, 1, 1000]);
    expect(lopsided).toEqual([1000]);
    expect(shadeOf(1, lopsided)).toBe(0);
    expect(shadeOf(1000, lopsided)).toBe(1);
  });
});
