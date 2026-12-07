import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseBillStatus } from "../src/ingest/parsers/billstatus";
import { parseLegislators } from "../src/ingest/parsers/legislators";
import { isHouseVote, parseHouseVote, parseSenateVote, parseSenateVoteMenu } from "../src/ingest/parsers/votes";
import { normaliseCast } from "../src/ingest/parsers/xml";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("parseBillStatus", () => {
  it("reads a simple bill", () => {
    const b = parseBillStatus(fixture("BILLSTATUS-119hr144.xml"));
    expect(b.id).toBe("119-hr-144");
    expect(b.title).toBe("Tennessee Valley Authority Salary Transparency Act");
    expect(b.originChamber).toBe("HOUSE");
    expect(b.introducedDate?.toISOString()).toBe("2025-01-03T00:00:00.000Z");
    expect(b.sponsorId).toBe("C001068");
    expect(b.policyArea).toBe("Government Operations and Politics");
    expect(b.subjects).toContain("Government employee pay, benefits, personnel management");
    expect(b.latestActionDate?.toISOString().slice(0, 10)).toBe("2025-01-16");
    expect(b.committees.map((c) => c.systemCode)).toContain("ssev00");
    expect(b.cosponsors.find((c) => c.memberId === "B001309")).toMatchObject({ isOriginal: true });
    expect(b.actions.length).toBeGreaterThan(0);
    expect(b.actions.every((a) => a.text.length > 0)).toBe(true);
    expect(b.versions.some((v) => v.type === "Referred in Senate" && v.url?.startsWith("https://"))).toBe(true);
    expect(b.summaryHtml).toContain("Tennessee Valley Authority");
    expect(b.lawNumber).toBeNull();
    expect(b.sourceUrl).toBe("https://www.congress.gov/bill/119th-congress/house-bill/144");
  });

  it("reads an enacted bill with hundreds of amendments", () => {
    const b = parseBillStatus(fixture("BILLSTATUS-119hr1.xml"));
    expect(b.id).toBe("119-hr-1");
    expect(b.lawNumber).toBe("119-21");
    expect(b.lawType).toBe("Public Law");
    expect(b.amendments).toHaveLength(493);
    const a = b.amendments.find((x) => x.id === "119-samdt-2851");
    expect(a).toMatchObject({ type: "samdt", number: 2851, chamber: "SENATE", sponsorId: "P000145" });
    expect(a?.submittedDate?.toISOString().slice(0, 10)).toBe("2025-07-01");
    expect(b.actions).toHaveLength(59);
    expect(b.actions[0]).toMatchObject({ seq: 0, text: "Became Public Law No: 119-21." });
    expect(b.versions).toHaveLength(6);
    // Amendment ids are unique, so they can be inserted in one batch.
    expect(new Set(b.amendments.map((x) => x.id)).size).toBe(b.amendments.length);
  });

  it("rejects other documents", () => {
    expect(() => parseBillStatus("<foo/>")).toThrow();
  });
});

describe("parseHouseVote", () => {
  const v = parseHouseVote(fixture("house-roll-2026-074.xml"));

  it("reads the vote header", () => {
    expect(v).toMatchObject({
      congress: 119,
      chamber: "HOUSE",
      session: 2,
      rollNumber: 74,
      question: "On Agreeing to the Resolution",
      result: "Passed",
      measureRef: "H RES 1075",
      yeas: 208,
      nays: 187,
      present: 0,
      notVoting: 37,
    });
    // 2:18 PM Eastern in February is UTC-5.
    expect(v.votedAt.toISOString()).toBe("2026-02-24T19:18:00.000Z");
  });

  it("reads every member position and the tallies agree", () => {
    expect(v.positions).toHaveLength(432);
    expect(v.positions[0]).toMatchObject({ memberRef: "A000370", party: "D", state: "NC" });
    expect(v.positions.filter((p) => p.cast === "YEA")).toHaveLength(v.yeas);
    expect(v.positions.filter((p) => p.cast === "NAY")).toHaveLength(v.nays);
    expect(v.positions.filter((p) => p.cast === "NOT_VOTING")).toHaveLength(v.notVoting);
  });

  it("recognises the Clerk's error stub for a missing roll", () => {
    expect(isHouseVote('<xml>Error sanitizing file "roll999.xml". Please try again.</xml>')).toBe(false);
    expect(isHouseVote(fixture("house-roll-2026-074.xml"))).toBe(true);
  });
});

describe("parseSenateVote", () => {
  const v = parseSenateVote(fixture("senate-vote-119-2-00125.xml"));

  it("reads the vote header", () => {
    expect(v).toMatchObject({
      congress: 119,
      chamber: "SENATE",
      session: 2,
      rollNumber: 125,
      question: "On the Nomination",
      result: "Nomination Confirmed",
      measureRef: "PN806-1",
      amendmentRef: null,
      yeas: 46,
      nays: 43,
    });
    // 5:36 PM Eastern in May is UTC-4.
    expect(v.votedAt.toISOString()).toBe("2026-05-18T21:36:00.000Z");
  });

  it("reads member positions keyed by LIS id", () => {
    expect(v.positions.length).toBeGreaterThanOrEqual(99);
    expect(v.positions.find((p) => p.memberRef === "S428")).toMatchObject({ cast: "NAY", party: "D", state: "MD" });
    expect(v.positions.filter((p) => p.cast === "YEA")).toHaveLength(46);
    expect(v.positions.filter((p) => p.cast === "NAY")).toHaveLength(43);
  });
});

describe("parseSenateVoteMenu", () => {
  it("lists roll numbers in ascending order", () => {
    const xml = `<vote_summary><congress>119</congress><votes>
      <vote><vote_number>00002</vote_number></vote><vote><vote_number>00001</vote_number></vote>
    </votes></vote_summary>`;
    expect(parseSenateVoteMenu(xml)).toEqual([1, 2]);
    expect(parseSenateVoteMenu("<vote_summary><votes><vote><vote_number>00007</vote_number></vote></votes></vote_summary>")).toEqual([7]);
  });
});

describe("normaliseCast", () => {
  it("maps both chambers' wording", () => {
    expect(normaliseCast("Aye")).toBe("YEA");
    expect(normaliseCast("Yea")).toBe("YEA");
    expect(normaliseCast("No")).toBe("NAY");
    expect(normaliseCast("Nay")).toBe("NAY");
    expect(normaliseCast("Not Voting")).toBe("NOT_VOTING");
    expect(normaliseCast("Present, Giving Live Pair")).toBe("PRESENT");
    expect(normaliseCast("Jeffries")).toBe("OTHER");
    expect(normaliseCast("Guilty")).toBe("OTHER");
  });
});

describe("parseLegislators", () => {
  const json = JSON.stringify([
    {
      id: { bioguide: "C000127", lis: "S275", fec: ["S8WA00194"], govtrack: 300018, icpsr: 39310 },
      name: { first: "Maria", last: "Cantwell", official_full: "Maria Cantwell" },
      bio: { birthday: "1958-10-13" },
      terms: [
        { type: "rep", start: "1993-01-05", end: "1995-01-03", state: "WA", district: 1, party: "Democrat" },
        { type: "sen", start: "2025-01-03", end: "2031-01-03", state: "WA", class: 1, party: "Democrat", url: "https://www.cantwell.senate.gov", phone: "202-224-3441" },
      ],
    },
    {
      id: { bioguide: "H001096" },
      name: { first: "Harriet", last: "Hageman" },
      terms: [{ type: "rep", start: "2025-01-03", end: "2027-01-03", state: "WY", district: 0, party: "Republican" }],
    },
    {
      id: { bioguide: "X000001" },
      name: { first: "Long", last: "Gone" },
      terms: [{ type: "rep", start: "1901-01-03", end: "1903-01-03", state: "OH", district: 3, party: "Whig" }],
    },
  ]);

  it("takes current fields from the latest term", () => {
    const [cantwell, hageman] = parseLegislators(json, new Date("2023-01-03"));
    expect(cantwell).toMatchObject({
      bioguideId: "C000127",
      lisId: "S275",
      chamber: "SENATE",
      state: "WA",
      district: null,
      senateClass: 1,
      party: "Democrat",
      phone: "202-224-3441",
    });
    expect(cantwell.terms).toHaveLength(2);
    expect(cantwell.terms[0]).toMatchObject({ chamber: "HOUSE", district: 1 });
    expect(hageman).toMatchObject({ chamber: "HOUSE", district: 0, fullName: "Harriet Hageman", lisId: null });
  });

  it("drops people who left before the cutoff", () => {
    expect(parseLegislators(json, new Date("2023-01-03")).map((m) => m.bioguideId)).not.toContain("X000001");
    expect(parseLegislators(json).map((m) => m.bioguideId)).toContain("X000001");
  });
});
