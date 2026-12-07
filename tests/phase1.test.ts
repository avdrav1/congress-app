import { describe, expect, it } from "vitest";
import { parseCommitteeSeats } from "../src/ingest/parsers/committees";
import { billText } from "../src/ingest/parsers/billtext";
import { addDays, describeStep, parseWeek, weekKey, weekStartFor, type Digest } from "../src/lib/digest";
import { digestMail } from "../src/lib/digest-email";
import { areasFor, cleanIssues, issueForArea, ISSUES } from "../src/lib/issues";

describe("issues", () => {
  it("drops unknown slugs and duplicates and keeps list order", () => {
    expect(cleanIssues(["taxes", "nope", "health", "taxes", ""])).toEqual(["health", "taxes"]);
  });
  it("maps issues to policy areas and back", () => {
    expect(areasFor(["crime"])).toEqual(["Crime and Law Enforcement", "Law"]);
    expect(issueForArea("Energy")?.slug).toBe("environment");
    expect(issueForArea(null)).toBeNull();
  });
  it("assigns each policy area to one issue only", () => {
    const areas = ISSUES.flatMap((i) => i.areas);
    expect(new Set(areas).size).toBe(areas.length);
  });
});

describe("digest weeks", () => {
  it("finds the Monday of the week in Washington", () => {
    // 03:30 UTC on Monday 7 Dec is still Sunday evening in Washington.
    expect(weekKey(weekStartFor(new Date("2026-12-07T03:30:00Z")))).toBe("2026-11-30");
    expect(weekKey(weekStartFor(new Date("2026-12-07T15:00:00Z")))).toBe("2026-12-07");
    expect(weekKey(weekStartFor(new Date("2026-12-04T04:55:00Z")))).toBe("2026-11-30");
    // Across a year boundary.
    expect(weekKey(weekStartFor(new Date("2027-01-02T12:00:00Z")))).toBe("2026-12-28");
  });
  it("accepts only real Mondays", () => {
    expect(parseWeek("2026-11-30")?.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(parseWeek("2026-12-01")).toBeNull();
    expect(parseWeek("2026-02-30")).toBeNull();
    expect(parseWeek("last week")).toBeNull();
    expect(parseWeek(undefined)).toBeNull();
  });
  it("adds days", () => {
    expect(weekKey(addDays(new Date("2026-11-30T00:00:00Z"), 7))).toBe("2026-12-07");
  });
});

describe("describeStep", () => {
  it("names the steps that move a bill", () => {
    expect(describeStep({ type: "BecameLaw", actionCode: "36000", text: "Became Public Law No: 119-1." })?.step).toBe("Became law");
    expect(describeStep({ type: "Floor", actionCode: "8000", text: "Passed/agreed to in House" })).toEqual({ rank: 3, step: "Passed the House" });
    expect(describeStep({ type: "Committee", actionCode: "5000", text: "Reported by the Committee" })?.rank).toBe(2);
  });
  it("ignores procedure", () => {
    expect(describeStep({ type: "Floor", actionCode: "H38310", text: "Motion to reconsider laid on the table." })).toBeNull();
    expect(describeStep({ type: "IntroReferral", actionCode: null, text: "Referred to the Committee." })).toBeNull();
  });
});

describe("billText", () => {
  it("keeps the words of the bill and drops markup and metadata", () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE bill><bill><metadata><dublinCore><dc:title>ignore me</dc:title></dublinCore></metadata>
      <legis-body><section><enum>1.</enum><header>Short title</header><text>This Act may be cited as the <quote>Test &amp; Trial Act</quote>.</text></section>
      <section><enum>2.</enum><text>Section 5 is amended by striking &#8220;$5&#8221; and inserting <quote>$10</quote>.</text></section></legis-body></bill>`;
    const text = billText(xml);
    expect(text).not.toContain("ignore me");
    expect(text).not.toMatch(/[<>]/);
    expect(text).toContain("This Act may be cited as the Test & Trial Act.");
    expect(text).toContain("striking “$5” and inserting $10.");
    expect(text.split("\n")).toContain("Short title");
  });
});

describe("parseCommitteeSeats", () => {
  it("keeps full committees and skips subcommittees and unknown codes", () => {
    const committees = JSON.stringify([{ thomas_id: "HSAG", name: "House Committee on Agriculture", url: "https://agriculture.house.gov/" }]);
    const membership = JSON.stringify({
      HSAG: [
        { name: "A", bioguide: "T000467", rank: 1, title: "Chair" },
        { name: "B", bioguide: "S001157", rank: 2 },
      ],
      HSAG15: [{ name: "A", bioguide: "T000467", rank: 1 }],
      XXXX: [{ name: "C", bioguide: "C000001" }],
    });
    expect(parseCommitteeSeats(committees, membership)).toEqual([
      { memberId: "T000467", committeeId: "HSAG", committeeName: "House Committee on Agriculture", committeeUrl: "https://agriculture.house.gov/", title: "Chair", rank: 1 },
      { memberId: "S001157", committeeId: "HSAG", committeeName: "House Committee on Agriculture", committeeUrl: "https://agriculture.house.gov/", title: null, rank: 2 },
    ]);
  });
});

describe("digestMail", () => {
  const weekStart = new Date("2026-11-30T00:00:00Z");
  const digest: Digest = {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    members: [{ bioguideId: "A000001", fullName: "Pat <Example>", party: "Independent", state: "VT", district: 0, chamber: "HOUSE" }],
    votes: [
      {
        id: "119-h-2-1", chamber: "HOUSE", rollNumber: 1, votedAt: new Date("2026-12-02T20:00:00Z"), question: "On Passage",
        description: null, result: "Passed", measureRef: "H R 1", yeas: 220, nays: 210, sourceUrl: "https://clerk.house.gov/evs/2026/roll001.xml",
        bill: { id: "119-hr-1", type: "hr", number: 1, title: "A & B Act" },
        positions: [{ memberId: "A000001", cast: "YEA", rawCast: "Yea" }],
      },
    ],
    voteCount: 1,
    laws: [],
    moved: [],
    sponsored: [],
  };
  const mail = digestMail({ email: "a@example.com", token: "tok", state: "VT", district: 0 }, digest);

  it("says how the member voted and links to stop", () => {
    expect(mail.subject).toBe("Your Congress this week: Nov 30, 2026 to Dec 6, 2026");
    expect(mail.text).toContain("Pat <Example>: Yes");
    expect(mail.text).toContain("Passed, 220 to 210");
    expect(mail.text).toContain("/unsubscribe?token=tok");
    expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });
  it("escapes record text in the HTML part", () => {
    expect(mail.html).toContain("Pat &lt;Example&gt;: Yes");
    expect(mail.html).toContain("A &amp; B Act");
    expect(mail.html).not.toContain("<Example>");
  });
});
