import { describe, expect, it } from "vitest";
import { billPartners, minShared, voteLists } from "../src/lib/works-with";

describe("voting the same way", () => {
  const pair = (memberId: string, party: string, same: number, both = 100) => ({ memberId, party, same, both });

  it("needs a quarter of the member's roll calls in common, and never fewer than 20", () => {
    expect(minShared(10)).toBe(20);
    expect(minShared(400)).toBe(100);
    expect(minShared(401)).toBe(101);
  });

  it("splits by party, ranks by share and leaves out thin comparisons", () => {
    const lists = voteLists(
      [
        pair("R1", "Republican", 40),
        pair("R2", "Republican", 55),
        pair("R3", "Republican", 20, 20), // all the same, but too few roll calls
        pair("D1", "Democrat", 99),
        pair("D2", "Democrat", 80),
        pair("D3", "Democrat", 180, 200),
        pair("I1", "Independent", 60),
      ],
      "Democrat",
      200,
      2,
    );
    expect(lists.byParty).toBe(true);
    expect(lists.compared).toBe(6);
    expect(lists.otherMost.map((p) => p.memberId)).toEqual(["I1", "R2"]);
    expect(lists.ownLeast.map((p) => p.memberId)).toEqual(["D2", "D3"]);
    expect(lists.most).toEqual([]);
  });

  it("does not split by party for an independent", () => {
    const lists = voteLists([pair("R1", "Republican", 40), pair("D1", "Democrat", 90), pair("D2", "Democrat", 70)], "Independent", 100, 2);
    expect(lists.byParty).toBe(false);
    expect(lists.most.map((p) => p.memberId)).toEqual(["D1", "D2"]);
    expect(lists.least.map((p) => p.memberId)).toEqual(["R1", "D2"]);
    expect(lists.otherMost).toEqual([]);
  });

  it("breaks a tie in share by the larger number of roll calls", () => {
    const lists = voteLists([pair("A", "Republican", 50, 100), pair("B", "Republican", 100, 200)], "Democrat", 100, 2);
    expect(lists.otherMost.map((p) => p.memberId)).toEqual(["B", "A"]);
  });
});

describe("signing on to each other's bills", () => {
  it("joins both directions and puts the busiest pairs first", () => {
    const rows = billPartners(
      [
        { memberId: "A", bills: 3 },
        { memberId: "B", bills: 1 },
      ],
      [
        { memberId: "B", bills: 6 },
        { memberId: "C", bills: 4 },
        { memberId: "D", bills: 2 },
      ],
    );
    expect(rows).toEqual([
      { memberId: "B", signedMine: 1, signedTheirs: 6 },
      { memberId: "C", signedMine: 0, signedTheirs: 4 },
      { memberId: "A", signedMine: 3, signedTheirs: 0 },
      { memberId: "D", signedMine: 0, signedTheirs: 2 },
    ]);
  });
});
