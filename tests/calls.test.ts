import { describe, expect, it } from "vitest";
import { parseDistrictOffices } from "../src/ingest/parsers/offices";
import { adminAllowed } from "../src/lib/admin";
import {
  MIN_SAMPLE,
  REASON_MAX,
  REPORTS_PER_MEMBER_PER_DAY,
  STARTS_PER_DAY,
  STARTS_PER_MEMBER_PER_DAY,
  cleanReason,
  cleanReport,
  dayHash,
  dayKey,
  mayReport,
  mayStart,
  represents,
  share,
  shareWords,
  stillOpen,
  stripStaffNames,
  suggestedQuestion,
  summarize,
  voteAbout,
} from "../src/lib/calls";

const reports = (spec: Record<string, number>) =>
  Object.entries(spec).map(([key, n]) => {
    const [outcome, position] = key.split("/");
    return { outcome, position: position ?? null, n };
  });

describe("summarize", () => {
  it("counts calls placed, answered and given a position", () => {
    const s = summarize(reports({ "SPOKE/YES": 4, "SPOKE/NO": 2, "SPOKE/FOLLOW_UP": 1, VOICEMAIL: 5, NO_ANSWER: 2, DID_NOT_CALL: 9 }));
    expect(s.attempted).toBe(14);
    expect(s.answered).toEqual({ n: 7, of: 14, percent: 50 });
    expect(s.gavePosition).toEqual({ n: 4, of: 7, percent: 57 });
    expect(s).toMatchObject({ voicemail: 5, noAnswer: 2, followUp: 1 });
  });
  it("leaves out calls that were never made and rows never reported", () => {
    const s = summarize([
      { outcome: "DID_NOT_CALL", position: null },
      { outcome: null, position: null },
    ]);
    expect(s.attempted).toBe(0);
    expect(s.answered.percent).toBeNull();
  });
  it("counts each report once when no weight is given", () => {
    expect(summarize([{ outcome: "SPOKE", position: "YES" }, { outcome: "VOICEMAIL", position: null }]).attempted).toBe(2);
  });
  it("holds each percentage back until its own count reaches the minimum", () => {
    // Enough calls for an answer rate, too few answered for a position rate.
    const s = summarize(reports({ "SPOKE/YES": 3, "SPOKE/NO": 1, VOICEMAIL: 6 }));
    expect(s.answered.percent).toBe(40);
    expect(s.gavePosition).toEqual({ n: 3, of: 4, percent: null });
    expect(summarize(reports({ "SPOKE/YES": MIN_SAMPLE - 1 })).answered.percent).toBeNull();
    expect(summarize(reports({ "SPOKE/YES": MIN_SAMPLE })).answered.percent).toBe(100);
  });
  it("does not let a position count for a call nobody answered", () => {
    expect(summarize([{ outcome: "VOICEMAIL", position: "YES", n: 8 }]).gavePosition).toEqual({ n: 0, of: 0, percent: null });
  });
});

describe("share", () => {
  it("always carries its count", () => {
    expect(shareWords(share(4, 9))).toBe("44% (4 of 9)");
    expect(shareWords(share(1, 3))).toBe("1 of 3");
    expect(share(0, 0, 0).percent).toBeNull();
  });
});

describe("limits", () => {
  it("allows a few reports about one member a day, by connection and by browser", () => {
    const max = REPORTS_PER_MEMBER_PER_DAY;
    expect(mayReport({ ipForMember: 0, deviceForMember: 0 })).toBe(true);
    expect(mayReport({ ipForMember: max - 1, deviceForMember: max - 1 })).toBe(true);
    // A new browser on the same connection, and the same browser on a new connection, are both stopped.
    expect(mayReport({ ipForMember: max, deviceForMember: 0 })).toBe(false);
    expect(mayReport({ ipForMember: 0, deviceForMember: max })).toBe(false);
  });
  it("caps how many call cards can be opened", () => {
    expect(mayStart({ ipForMember: 0, deviceForMember: 0, ipTotal: 0 })).toBe(true);
    expect(mayStart({ ipForMember: STARTS_PER_MEMBER_PER_DAY, deviceForMember: 0, ipTotal: STARTS_PER_MEMBER_PER_DAY })).toBe(false);
    expect(mayStart({ ipForMember: 0, deviceForMember: STARTS_PER_MEMBER_PER_DAY, ipTotal: 0 })).toBe(false);
    expect(mayStart({ ipForMember: 0, deviceForMember: 0, ipTotal: STARTS_PER_DAY })).toBe(false);
  });
  it("hashes a visitor differently each day and never keeps the value", () => {
    const today = dayHash("secret", "2026-12-23", "ip:203.0.113.9");
    expect(today).toBe(dayHash("secret", "2026-12-23", "ip:203.0.113.9"));
    expect(today).not.toBe(dayHash("secret", "2026-12-24", "ip:203.0.113.9"));
    expect(today).not.toBe(dayHash("other", "2026-12-23", "ip:203.0.113.9"));
    expect(today).not.toContain("203");
    expect(dayKey(new Date("2026-12-23T23:59:59Z"))).toBe("2026-12-23");
  });
  it("closes a call to reports after a week", () => {
    const opened = new Date("2026-12-01T12:00:00Z");
    expect(stillOpen(opened, new Date("2026-12-08T11:59:00Z"))).toBe(true);
    expect(stillOpen(opened, new Date("2026-12-08T12:01:00Z"))).toBe(false);
  });
});

describe("represents", () => {
  const where = { state: "GA", district: 5 };
  it("matches a senator by state and a House member by district", () => {
    expect(represents({ chamber: "SENATE", state: "GA", district: null }, where)).toBe(true);
    expect(represents({ chamber: "HOUSE", state: "GA", district: 5 }, where)).toBe(true);
    expect(represents({ chamber: "HOUSE", state: "GA", district: 6 }, where)).toBe(false);
    expect(represents({ chamber: "SENATE", state: "AL", district: null }, where)).toBe(false);
    expect(represents({ chamber: "HOUSE", state: "WY", district: null }, { state: "WY", district: 0 })).toBe(true);
  });
  it("is false with no saved district", () => {
    expect(represents({ chamber: "SENATE", state: "GA", district: null }, null)).toBe(false);
  });
});

describe("the call card", () => {
  it("names the vote by its bill and question", () => {
    expect(voteAbout({ question: "On Passage", measureRef: "H R 1", bill: { label: "H.R. 1" } })).toBe("H.R. 1 (“On Passage”)");
    expect(voteAbout({ question: "On the Nomination", measureRef: "PN806-1", bill: null })).toBe("“On the Nomination” on PN806-1");
    expect(voteAbout({ question: "Call of the House", measureRef: null, bill: null })).toBe("“Call of the House”");
  });
  it("asks for a reason without suggesting a position", () => {
    expect(suggestedQuestion("H.R. 1", "YEA")).toBe("Why did you vote this way on H.R. 1?");
    expect(suggestedQuestion("H.R. 1", "NAY")).toBe(suggestedQuestion("H.R. 1", "YEA"));
    expect(suggestedQuestion("H.R. 1", "NOT_VOTING")).toBe("Why did you not vote on H.R. 1?");
    expect(suggestedQuestion("H.R. 1", "PRESENT")).toBe("Why did you vote “present” on H.R. 1?");
  });
});

describe("staff names", () => {
  it("takes out names given in the usual ways", () => {
    expect(stripStaffNames("I spoke with Dana Whitfield and she said the bill cost too much.")).toBe("I spoke with a staff member and she said the bill cost too much.");
    expect(stripStaffNames("A staffer named Dana said no.")).toBe("A staffer (name removed) said no.");
    expect(stripStaffNames("Her name was Dana Whitfield.")).toBe("Her name was (name removed).");
    expect(stripStaffNames("Ms. Whitfield told me to write in.")).toBe("a staff member told me to write in.");
    expect(stripStaffNames("Talked to Dana, who read a statement.")).toBe("Talked to a staff member, who read a statement.");
  });
  it("leaves the member, titles and ordinary words alone", () => {
    const keep = ["Jon Ossoff", "Jon", "Ossoff"];
    expect(stripStaffNames("I spoke with Senator Ossoff himself.", keep)).toBe("I spoke with Senator Ossoff himself.");
    expect(stripStaffNames("Mr. Ossoff supports it, they said.", keep)).toBe("Mr. Ossoff supports it, they said.");
    expect(stripStaffNames("I spoke with a staffer who said the senator opposed it.")).toBe("I spoke with a staffer who said the senator opposed it.");
    expect(stripStaffNames("I talked to someone in the Atlanta office.")).toBe("I talked to someone in the Atlanta office.");
  });
});

describe("cleanReason", () => {
  it("flattens whitespace, cuts to the limit and returns null for nothing", () => {
    expect(cleanReason("  They said\n\nit was   about cost.\u0000 ")).toBe("They said it was about cost.");
    expect(cleanReason("x".repeat(REASON_MAX + 50))).toHaveLength(REASON_MAX);
    expect(cleanReason("   \n ")).toBeNull();
  });
});

describe("cleanReport", () => {
  const base = { outcome: "SPOKE", position: "YES", office: "DC", reason: "They said it was about cost." };
  it("keeps a full report", () => {
    expect(cleanReport(base)).toEqual({ outcome: "SPOKE", office: "DC", position: "YES", reason: "They said it was about cost." });
  });
  it("drops answers that do not apply", () => {
    expect(cleanReport({ ...base, outcome: "VOICEMAIL" })).toEqual({ outcome: "VOICEMAIL", office: "DC", position: null, reason: null });
    expect(cleanReport({ ...base, position: "NO" })).toMatchObject({ position: "NO", reason: null });
    expect(cleanReport({ ...base, outcome: "DID_NOT_CALL" })).toEqual({ outcome: "DID_NOT_CALL", office: null, position: null, reason: null });
    expect(cleanReport({ ...base, office: "" })).toMatchObject({ office: null });
  });
  it("refuses what is missing or made up", () => {
    expect(cleanReport({ ...base, outcome: "" })).toHaveProperty("error");
    expect(cleanReport({ ...base, outcome: "HUNG_UP" })).toHaveProperty("error");
    expect(cleanReport({ ...base, position: "" })).toHaveProperty("error");
  });
  it("takes staff names out of the account", () => {
    expect(cleanReport({ ...base, reason: "I spoke with Dana Whitfield. Cost." })).toMatchObject({ reason: "I spoke with a staff member. Cost." });
  });
});

describe("adminAllowed", () => {
  const header = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
  it("accepts the password under any user name", () => {
    expect(adminAllowed(header("admin", "s3cret:with:colons"), "s3cret:with:colons")).toBe(true);
    expect(adminAllowed(header("", "pw"), "pw")).toBe(true);
  });
  it("refuses everything else", () => {
    expect(adminAllowed(header("admin", "wrong"), "pw")).toBe(false);
    expect(adminAllowed(null, "pw")).toBe(false);
    expect(adminAllowed("Bearer pw", "pw")).toBe(false);
    expect(adminAllowed(header("admin", ""), "")).toBe(false);
    expect(adminAllowed(header("admin", "pw"), undefined)).toBe(false);
  });
});

describe("parseDistrictOffices", () => {
  it("keeps offices that have a phone number", () => {
    const json = JSON.stringify([
      {
        id: { bioguide: "A000055" },
        offices: [
          { id: "A000055-cullman", city: "Cullman", state: "AL", phone: "256-734-6043", fax: "202-225-5587" },
          { id: "A000055-jasper", city: "Jasper", state: "AL" },
          { id: "A000055-cullman", city: "Cullman", state: "AL", phone: "256-734-6043" },
          { id: "A000055-bad", city: "Nowhere", state: "AL", phone: "call us" },
        ],
      },
      { id: {}, offices: [{ id: "x", city: "X", state: "AL", phone: "256-734-6043" }] },
      { id: { bioguide: "B000001" } },
    ]);
    expect(parseDistrictOffices(json)).toEqual([{ id: "A000055-cullman", memberId: "A000055", city: "Cullman", state: "AL", phone: "256-734-6043" }]);
  });
});
