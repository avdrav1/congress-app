import { describe, expect, it } from "vitest";
import { billKind, castOf, dayOf, milestones, readerUrl, stateBillId, stateOfJurisdiction, stateSessionId, tally } from "../src/ingest/parsers/openstates";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("Open States records", () => {
  it("reads the state from a jurisdiction id and ignores cities", () => {
    expect(stateOfJurisdiction("ocd-jurisdiction/country:us/state:ga/government")).toBe("GA");
    expect(stateOfJurisdiction("ocd-jurisdiction/country:us/district:dc/government")).toBe("DC");
    expect(stateOfJurisdiction("ocd-jurisdiction/country:us/territory:pr/government")).toBe("PR");
    expect(stateOfJurisdiction("ocd-jurisdiction/country:us/state:ga/place:atlanta/government")).toBeNull();
  });

  it("makes ids that are safe in a web address", () => {
    expect(stateSessionId("GA", "2025_26")).toBe("ga-2025_26");
    expect(stateSessionId("NY", "2025-2026")).toBe("ny-2025_2026");
    expect(stateBillId("ga-2025_26", "HB 651")).toBe("ga-2025_26-hb651");
    expect(stateBillId("ca-20252026", "ACA 8")).toBe("ca-20252026-aca8");
    expect(stateBillId("mn-2025_26", "HF 12/SF 9")).toBe("mn-2025_26-hf12sf9");
  });

  it("reads dates written with or without a time", () => {
    expect(dayOf("2026-06-23")).toEqual(day("2026-06-23"));
    expect(dayOf("2026-06-23T13:00:00+00:00")).toEqual(day("2026-06-23"));
    expect(dayOf("")).toBeNull();
    expect(dayOf(null)).toBeNull();
    expect(dayOf("2026-13-40")).toBeNull();
  });

  it("names the kind of measure", () => {
    expect(billKind(["resolution"])).toBe("resolution");
    expect(billKind(["bill", "appropriation"])).toBe("bill");
    expect(billKind([])).toBe("bill");
    expect(billKind(null)).toBe("bill");
  });

  it("keeps yes and no and calls the rest other", () => {
    expect(castOf("yes")).toBe("yes");
    expect(castOf("no")).toBe("no");
    for (const option of ["other", "absent", "excused", "abstain", "not voting"]) expect(castOf(option)).toBe("other");
    expect(tally([{ option: "yes", value: 156 }, { option: "no", value: 14 }, { option: "absent", value: 4 }, { option: "excused", value: 2 }])).toEqual({ yes: 156, no: 14, other: 6 });
    expect(tally([])).toEqual({ yes: 0, no: 0, other: 0 });
  });

  it("reads how far a bill got from its actions, and infers nothing", () => {
    const steps = [
      { date: day("2025-02-26"), kinds: ["introduction"], chamber: "lower" },
      { date: day("2025-03-06"), kinds: ["passage", "reading-3"], chamber: "lower" },
      { date: day("2025-04-02"), kinds: ["passage"], chamber: "upper" },
      { date: day("2025-04-04"), kinds: ["passage"], chamber: "lower" },
      { date: day("2025-05-14"), kinds: ["executive-signature"], chamber: "executive" },
      { date: day("2026-07-01"), kinds: [], chamber: null },
    ];
    expect(milestones(steps)).toEqual({
      passedLowerDate: day("2025-03-06"),
      passedUpperDate: day("2025-04-02"),
      signedDate: day("2025-05-14"),
      vetoedDate: null,
      becameLawDate: null,
    });
    expect(milestones([{ date: day("2025-05-01"), kinds: ["executive-veto"], chamber: "executive" }]).vetoedDate).toEqual(day("2025-05-01"));
    expect(milestones([])).toEqual({ passedLowerDate: null, passedUpperDate: null, signedDate: null, vetoedDate: null, becameLawDate: null });
  });

  it("picks the bill's page for readers over web-service addresses", () => {
    expect(
      readerUrl([
        "http://webservices.legis.ga.gov/GGAServices/Members/Service.svc?wsdl",
        "http://webservices.legis.ga.gov/GGAServices/Legislation/Service.svc?wsdl",
        "https://www.legis.ga.gov/legislation/70850",
      ]),
    ).toBe("https://www.legis.ga.gov/legislation/70850");
    expect(readerUrl(["https://www.legis.ga.gov/api/legislation/document/20252026/249092"])).toBeNull();
    expect(readerUrl([])).toBeNull();
  });
});

import { billFromApi } from "../src/ingest/parsers/openstates";

describe("a bill from the Open States API", () => {
  const person = { id: "ocd-person/1", name: "Amanda Cappelletti", party: "Democratic", current_role: { title: "Senator", district: "17", org_classification: "upper" } };
  const b = billFromApi({
    id: "ocd-bill/abc",
    session: "2025-2026",
    identifier: "SB 475",
    title: "An Act  amending\nTitle 35",
    classification: ["bill"],
    subject: [],
    updated_at: "2026-12-08T16:14:52.619640+00:00",
    from_organization: { classification: "upper" },
    first_action_date: "2025-03-20",
    latest_action_date: "2025-07-21T04:00:00+00:00",
    latest_action_description: "Act No. 38 of 2025",
    sources: [{ url: "https://www.palegis.us/legislation/bills/2025/sb475" }],
    actions: [
      { description: "Referred to Health", date: "2025-03-20", classification: ["referral-committee"], order: 0, organization: { classification: "upper" } },
      { description: "Third consideration and final passage", date: "2025-06-03", classification: ["passage"], order: 1, organization: { classification: "upper" } },
      { description: "Approved by the Governor", date: "2025-07-21T04:00:00+00:00", classification: ["executive-signature"], order: 2, organization: { classification: "executive" } },
      { description: "No date", date: "", order: 3 },
    ],
    sponsorships: [{ name: "Amanda Cappelletti", primary: true, person }, { name: "Health Committee" }],
    votes: [
      {
        id: "ocd-vote/1",
        motion_text: "Final passage",
        motion_classification: ["passage"],
        start_date: "2025-06-03T00:00:00+00:00",
        result: "pass",
        organization: { classification: "upper" },
        counts: [{ option: "yes", value: 2 }, { option: "no", value: 0 }, { option: "excused", value: 1 }],
        votes: [
          { option: "yes", voter_name: "Cappelletti", voter: person },
          { option: "yes", voter_name: "Smith", voter: { id: "ocd-person/2", name: "Pat Smith" } },
          { option: "excused", voter_name: "Jones", voter: null },
        ],
      },
      { id: "ocd-vote/2", motion_text: "No date", start_date: "", result: "fail" },
    ],
  });

  it("keeps the bill's facts and reads its milestones", () => {
    expect(b.session).toBe("2025-2026");
    expect(b.updatedAt.toISOString()).toBe("2026-12-08T16:14:52.619Z");
    expect(b.bill).toMatchObject({
      ocdId: "ocd-bill/abc", identifier: "SB 475", title: "An Act amending Title 35", kind: "bill", chamber: "upper",
      introducedDate: day("2025-03-20"), latestActionDate: day("2025-07-21"),
      passedUpperDate: day("2025-06-03"), passedLowerDate: null, signedDate: day("2025-07-21"),
      sourceUrl: "https://www.palegis.us/legislation/bills/2025/sb475",
    });
  });

  it("drops undated actions and votes, and keeps who voted how", () => {
    expect(b.actions).toHaveLength(3);
    expect(b.sponsors).toEqual([
      { name: "Amanda Cappelletti", legislatorId: "ocd-person/1", primary: true },
      { name: "Health Committee", legislatorId: null, primary: false },
    ]);
    expect(b.votes).toHaveLength(1);
    expect(b.votes[0]).toMatchObject({ id: "ocd-vote/1", chamber: "upper", passed: true, yes: 2, no: 0, other: 1 });
    expect(b.votes[0].positions).toEqual([
      { legislatorId: "ocd-person/1", voterName: "Cappelletti", cast: "yes" },
      { legislatorId: "ocd-person/2", voterName: "Smith", cast: "yes" },
      { legislatorId: null, voterName: "Jones", cast: "other" },
    ]);
    expect(b.people.map((p) => p.id)).toEqual(["ocd-person/1", "ocd-person/2"]);
  });
});

import { stateDistrictsFromGeocoder } from "../src/lib/district";
import { chamberName, districtKey, seatCovers, furthestStep, legislatorPath, stateCastLabel, stateDistrictLabel } from "../src/lib/state-facts";

describe("state districts", () => {
  it("reads both districts from a geocoder answer", () => {
    const geographies = {
      "2026 State Legislative Districts - Upper": [{ GEOID: "13036", BASENAME: "36" }],
      "2026 State Legislative Districts - Lower": [{ GEOID: "13058", BASENAME: "58" }],
      "120th Congressional Districts": [{ GEOID: "1305", BASENAME: "5" }],
    };
    expect(stateDistrictsFromGeocoder(geographies, "GA")).toEqual({ state: "GA", upper: "36", lower: "58" });
    expect(stateDistrictsFromGeocoder({ "2026 State Legislative Districts - Upper": [{ BASENAME: "7" }] }, "NE")).toEqual({ state: "NE", upper: "7", lower: null });
    expect(stateDistrictsFromGeocoder({}, "DC")).toEqual({ state: "DC", upper: null, lower: null });
  });

  it("matches a district however the two sources write it", () => {
    expect(districtKey("36")).toBe(districtKey("036"));
    expect(districtKey("State Senate District 36")).toBe("36");
    expect(districtKey("Barnstable-Dukes-Nantucket")).toBe(districtKey("Barnstable, Dukes and Nantucket"));
    expect(districtKey("Cheshire 01")).toBe(districtKey("Cheshire 1"));
    expect(districtKey("Ward 4")).toBe(districtKey("4"));
    expect(districtKey("Chittenden Southeast")).toBe(districtKey("Chittenden South East"));
    expect(seatCovers("34B", "34")).toBe(true);
    expect(seatCovers("3A", "3B")).toBe(false);
    expect(seatCovers("36", "3")).toBe(false);
    expect(seatCovers("At-Large", "7")).toBe(true);
    expect(seatCovers("At-Large", null)).toBe(true);
    expect(seatCovers("7", null)).toBe(false);
    expect(districtKey("First Suffolk")).toBe(districtKey("1st Suffolk"));
    expect(districtKey("Chittenden-3")).toBe(districtKey("Chittenden 3"));
    expect(districtKey("Hampden, Hampshire & Worcester")).toBe(districtKey("Hampden, Hampshire and Worcester"));
    expect(districtKey("3A")).toBe(districtKey("03A"));
    expect(districtKey("36")).not.toBe(districtKey("3"));
    expect(districtKey(null)).toBe("");
  });

  it("words chambers, votes and steps plainly", () => {
    const ga = { name: "Georgia General Assembly", upperName: "Senate", lowerName: "House" };
    expect(chamberName("Georgia", ga, "upper")).toBe("Georgia Senate");
    expect(chamberName("California", { name: "California State Legislature", upperName: "Senate", lowerName: "Assembly" }, "lower")).toBe("California Assembly");
    expect(chamberName("Nebraska", { name: "Nebraska Legislature", upperName: null, lowerName: null }, "legislature")).toBe("Nebraska Legislature");
    expect(stateCastLabel("yes")).toBe("Yes");
    expect(stateCastLabel("other")).toBe("Neither yes nor no");
    expect(stateDistrictLabel("36")).toBe("district 36");
    expect(stateDistrictLabel("Chittenden-3")).toBe("Chittenden-3");
    expect(legislatorPath("ocd-person/4b16c1d1-0000-4000-8000-000000000000")).toBe("/state/legislators/4b16c1d1-0000-4000-8000-000000000000");
    const none = { passedLowerDate: null, passedUpperDate: null, signedDate: null, vetoedDate: null, becameLawDate: null };
    expect(furthestStep(none, ga)).toBeNull();
    expect(furthestStep({ ...none, passedLowerDate: day("2025-03-04") }, ga)).toBe("Passed the House");
    expect(furthestStep({ ...none, passedLowerDate: day("2025-03-04"), passedUpperDate: day("2025-04-04") }, ga)).toBe("Passed the House and the Senate");
    expect(furthestStep({ ...none, passedLowerDate: day("2025-03-04"), signedDate: day("2026-05-12") }, ga)).toBe("Signed by the governor");
  });
});

import { dueForUpdate, inSession } from "../src/ingest/parsers/openstates";

describe("which legislatures the daily update reads", () => {
  const now = new Date("2026-12-09T11:00:00Z");
  const quiet = { latestAction: day("2026-06-23"), lastChange: new Date("2026-07-15T08:00:00Z"), sessionStarts: [day("2025-01-13"), day("2026-06-18")] };

  it("calls a legislature in session when a bill moved lately or a session is opening", () => {
    expect(inSession(quiet, now)).toBe(false);
    expect(inSession({ ...quiet, latestAction: day("2026-12-01") }, now)).toBe(true);
    expect(inSession({ ...quiet, latestAction: day("2026-11-20") }, now)).toBe(false);
    expect(inSession({ ...quiet, sessionStarts: [day("2026-12-07")] }, now)).toBe(true);
    expect(inSession({ ...quiet, sessionStarts: [day("2026-12-20")] }, now)).toBe(true);
    expect(inSession({ ...quiet, sessionStarts: [day("2027-01-11"), null] }, now)).toBe(false);
    expect(inSession({ ...quiet, lastChange: new Date("2026-12-08T16:14:52Z") }, now)).toBe(true);
    expect(inSession({ latestAction: null, lastChange: null, sessionStarts: [] }, now)).toBe(false);
  });

  it("reads one in session every day and one out of session once a week", () => {
    const yesterday = new Date("2026-12-08T11:00:00Z");
    expect(dueForUpdate({ ...quiet, lastChecked: null }, now)).toBe(true);
    expect(dueForUpdate({ ...quiet, lastChecked: yesterday }, now)).toBe(false);
    expect(dueForUpdate({ ...quiet, lastChecked: new Date("2026-12-02T11:05:00Z") }, now)).toBe(true);
    expect(dueForUpdate({ ...quiet, lastChecked: new Date("2026-12-04T11:00:00Z") }, now)).toBe(false);
    expect(dueForUpdate({ ...quiet, latestAction: day("2026-12-05"), lastChecked: yesterday }, now)).toBe(true);
  });
});

import { addDays } from "../src/lib/digest";
import { digestMail, STATE_VOTES_IN_EMAIL } from "../src/lib/digest-email";
import type { StateDigest } from "../src/lib/state-digest";

describe("state votes in the weekly email", () => {
  const weekStart = new Date("2026-03-23T00:00:00Z");
  const empty = { weekStart, weekEnd: addDays(weekStart, 6), members: [], votes: [], voteCount: 0, laws: [], moved: [], sponsored: [] };
  const vote = (n: number) => ({
    id: `ocd-vote/${n}`, chamber: "upper", votedAt: day("2026-03-25"), motion: n === 0 ? "AGREE TO HOUSE <AMENDMENT>" : `Motion ${n}`,
    passed: true, yes: 49, no: 1, other: 4,
    bill: { id: "ga-2025_26-hb651", identifier: "HB 651", title: "Motor vehicles; school zones." },
    positions: [{ legislatorId: "ocd-person/1", cast: "yes" }],
  });
  const stateDigest: StateDigest = {
    state: "GA",
    legislature: { name: "Georgia General Assembly", upperName: "Senate", lowerName: "House" },
    legislators: [
      { id: "ocd-person/1", name: "Nan Orrock", chamber: "upper", district: "36", title: "Senator", party: "Democratic" },
      { id: "ocd-person/2", name: "Park Cannon", chamber: "lower", district: "58", title: "Representative", party: "Democratic" },
    ],
    votes: [vote(0)],
    tookPart: 1,
    voteCount: 12,
  };
  const to = { email: "a@example.com", token: "tok", state: "GA", district: 5 };

  it("lists each roll call with the legislators who voted on it", () => {
    const mail = digestMail(to, empty, {}, stateDigest);
    expect(mail.text).toContain("HOW YOUR STATE LEGISLATORS VOTED");
    expect(mail.text).toContain("Georgia Senate, Mar 25, 2026. HB 651, Motor vehicles; school zones. Passed, 49 to 1. Nan Orrock: Yes");
    expect(mail.text).not.toContain("Park Cannon");
    expect(mail.text).toContain("/state/bills/ga-2025_26-hb651");
    expect(mail.text).toContain("Congress and the Georgia General Assembly, Mar 23, 2026 to Mar 29, 2026");
    expect(mail.text).not.toContain("Neither chamber held a roll call");
    expect(mail.html).toContain("AGREE TO HOUSE &lt;AMENDMENT&gt;");
    expect(mail.html).toContain("Open States");
  });

  it("caps a busy week and says how many more there were", () => {
    const busy = { ...stateDigest, votes: Array.from({ length: 40 }, (_, n) => vote(n)), tookPart: 212 };
    const mail = digestMail(to, empty, {}, busy);
    expect(mail.text).toContain(`Motion ${STATE_VOTES_IN_EMAIL - 1}`);
    expect(mail.text).not.toContain(`Motion ${STATE_VOTES_IN_EMAIL}\n`);
    expect(mail.text).toContain(`And ${212 - STATE_VOTES_IN_EMAIL} more`);
  });

  it("leaves the email as it was when there are no state votes", () => {
    const mail = digestMail(to, empty, {}, { ...stateDigest, votes: [], tookPart: 0 });
    expect(mail.text).not.toContain("STATE LEGISLATORS");
    expect(mail.text).toContain("Congress, Mar 23, 2026");
    expect(digestMail(to, empty).text).toBe(mail.text);
  });
});

import { readClaudeCodeOutput, stateSystemPrompt } from "../src/lib/state-summarize";

describe("state summaries through Claude Code", () => {
  it("builds the state instructions from the federal ones", () => {
    const prompt = stateSystemPrompt();
    expect(prompt).toContain("bills in state legislatures");
    expect(prompt).not.toContain("before the United States Congress");
    expect(prompt).toContain("two to four points");
    expect(prompt).not.toContain("two to five points");
    expect(prompt).toContain("must never mention the file");
  });

  const line = (o: object) => JSON.stringify(o);
  it("reads the summary, the cost and how much of the limit is used", () => {
    const r = readClaudeCodeOutput(
      [
        line({ type: "system", subtype: "init" }),
        line({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: { seven_day: { utilization: 0.08, status: "allowed" } } } }),
        line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.05, usage: { input_tokens: 2, cache_creation_input_tokens: 900, output_tokens: 300 }, structured_output: { headline: " Names a state bird. ", points: ["One.", " ", "Two."] } }),
      ].join("\n"),
    );
    expect(r.summary).toEqual({ headline: "Names a state bird.", points: ["One.", "Two."] });
    expect(r.error).toBeNull();
    expect(r.listCost).toBe(0.05);
    expect(r.inputTokens).toBe(902);
    expect(r.windows).toEqual({ seven_day: 0.08 });
    expect(r.limit).toBe(false);
  });
  it("recognises a usage limit and a reply without a summary", () => {
    const limited = readClaudeCodeOutput(line({ type: "result", subtype: "success", is_error: true, api_error_status: 429, result: "You have hit your usage limit" }));
    expect(limited.summary).toBeNull();
    expect(limited.limit).toBe(true);
    const rejected = readClaudeCodeOutput(line({ type: "rate_limit_event", rate_limit_info: { status: "rejected", unifiedWindows: { five_hour: { utilization: 1, status: "rejected" } } } }));
    expect(rejected.limit).toBe(true);
    expect(readClaudeCodeOutput(line({ type: "result", subtype: "success", is_error: false, structured_output: { headline: "", points: [] } })).error).toMatch(/did not contain/);
    expect(readClaudeCodeOutput("not json").error).toMatch(/no result/);
  });
});

import { bestLink, cleanPdfText, htmlToText, isAmendmentNote, pickFullVersion, versionRank } from "../src/lib/state-text";

describe("which of a state bill's documents is the bill", () => {
  it("knows an amendment by its label", () => {
    for (const note of ["Senate Amendment 2", "House Committee Amendment, #1204, EDUC, Adopted", "Senate Proposal of Amendment (Unofficial)", "Senate Amendments to A-Engrossed", "Sen Floor Amend 1 AM 39 0461", "Motion to Adopt - Adopted Roll Call 1126", "Senate Floor Bureau Note, #807, Edmonds, Adopted", "SA 2 to HB 190", "von Gillern AM3035", "Amendment #2026-0412h"]) {
      expect(isAmendmentNote(note), note).toBe(true);
    }
  });

  it("does not mistake an amended bill for an amendment", () => {
    for (const note of ["Introduced", "Enrolled", "01/30/26 - Amended Senate", "As Amended by Senate Committee", "{As Amended by House Committee of the Whole}", "Senate Substitute Amendment 1", "SECOND ENGROSSMENT with House Amendments", "HB0123.002.001_Amendments-in-Context_final-full.pdf", "Printer's No. PN1131", null, ""]) {
      expect(isAmendmentNote(note), String(note)).toBe(false);
    }
  });

  it("ranks later versions above earlier ones", () => {
    const inOrder = ["HB12 Original", "HB12 Engrossed", "HB12 Reengrossed", "HB12 Re-Reengrossed", "HB12 Enrolled", "HB12 Act 301"];
    const ranks = inOrder.map((n) => versionRank(n)!);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    expect(versionRank("B-Engrossed")!).toBeGreaterThan(versionRank("A-Engrossed")!);
    expect(versionRank("SECOND ENGROSSMENT")!).toBeGreaterThan(versionRank("FIRST ENGROSSMENT")!);
    expect(versionRank("Printer's No. PN2210")!).toBeGreaterThan(versionRank("Printer's No. PN1131")!);
    expect(versionRank("As Passed by Both House and Senate (Official)")!).toBeGreaterThan(versionRank("As Passed by Both House and Senate (Unofficial)")!);
    expect(versionRank("As Enacted")!).toBeGreaterThan(versionRank("As Passed by Both House and Senate (Official)")!);
  });

  it("passes over documents that are not a version of the bill", () => {
    for (const note of ["Act Summary", "Fiscal Note", "Senate Amendment 1", "Minority Report A-Engrossed", "Conference Committee Report, #5, House Adopted", "Amended Excerpts 1/30/2026 10:56:35"]) {
      expect(versionRank(note), note).toBeNull();
    }
  });

  it("picks the newest full version and its PDF", () => {
    const pdf = (name: string) => ({ url: `https://example.gov/${name}.pdf`, mediaType: "application/pdf" });
    const picked = pickFullVersion([
      { note: "Introduced", date: "", links: [pdf("int"), { url: "https://example.gov/int.html", mediaType: "text/html" }] },
      { note: "Senate Amendment 1", date: "", links: [pdf("sa1")] },
      { note: "Enrolled", date: "", links: [{ url: "https://example.gov/enr.html", mediaType: "text/html" }, pdf("enr")] },
      { note: "Engrossed", date: "", links: [pdf("eng")] },
      { note: "Act Summary", date: "", links: [pdf("summary")] },
    ]);
    expect(picked).toEqual({ url: "https://example.gov/enr.pdf", note: "Enrolled" });
  });

  it("finds nothing when only amendments or unreadable files are listed", () => {
    expect(pickFullVersion([{ note: "House Amendment 3", date: "", links: [{ url: "https://example.gov/a.pdf", mediaType: "application/pdf" }] }])).toBeNull();
    expect(pickFullVersion([{ note: "Introduced", date: "", links: [{ url: "https://example.gov/a.doc", mediaType: "application/msword" }] }])).toBeNull();
    expect(bestLink([])).toBeNull();
  });

  it("drops margin line numbers and page numbers from a PDF's text", () => {
    const raw = "HOUSE BILL 12\n1      AN ACT\n2      relating to schools.\n3\n\n- 1 -\n\fPage 2 of 9\n 12    Section 1. In 2026 the board\n       shall report.";
    expect(cleanPdfText(raw)).toBe("HOUSE BILL 12\nAN ACT\nrelating to schools.\n\nSection 1. In 2026 the board\n       shall report.");
  });

  it("reads the words out of a web page", () => {
    expect(htmlToText("<html><head><title>x</title><style>p{}</style></head><body><p>Section 1.&nbsp;A &amp; B</p><p>&#167; 2 &ldquo;shall&rdquo;</p><script>var a=1</script></body></html>")).toBe("Section 1. A & B\n§ 2 “shall”");
  });
});
