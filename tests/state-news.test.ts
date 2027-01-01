import { describe, expect, it } from "vitest";
import { buildIndex, findMentions } from "../src/lib/news";
import { ALL_FEEDS, buildStateIndex, findStateMentions, onTheSubject, readIdentifier, STATE_FEEDS, stateBillsMeant, stateOutlets, titleName, type StateBillForNews } from "../src/lib/state-news";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const bill = (id: string, identifier: string, introduced: string, latest: string, title = "Revise laws relating to elections and voting"): StateBillForNews => ({
  id, state: id.slice(0, 2).toUpperCase(), identifier, title, introducedDate: d(introduced), latestActionDate: d(latest),
});
/** Every article here is about elections, as the bills are, unless it says otherwise. */
const article = (headline: string, text = "Election officials watched the voting.", date = "2026-02-10") => ({ headline, summary: "", text, publishedAt: d(date) });

const GA = buildStateIndex("GA", [
  bill("ga-2023_24-hb12", "HB 12", "2023-01-20", "2024-03-28"),
  bill("ga-2025_26-hb12", "HB 12", "2025-01-15", "2026-02-20"),
  bill("ga-2025_26-sb7", "SB 7", "2025-01-15", "2025-03-30"),
  bill("ga-2025_26-hr5", "HR 5", "2025-01-15", "2026-02-01"),
  bill("ga-2025_26-sr520", "SR 520", "2026-01-15", "2026-02-01"),
  bill("ga-2025_26-hb900", "HB 900", "2026-01-20", "2026-02-05", "Luke Barrett Act"),
]);

describe("the state feeds", () => {
  it("gives every state outlet a state, and no address twice", () => {
    expect(STATE_FEEDS.every((f) => /^[A-Z]{2}$/.test(f.state ?? ""))).toBe(true);
    expect(new Set(ALL_FEEDS.map((f) => f.url)).size).toBe(ALL_FEEDS.length);
    expect(stateOutlets("GA")).toEqual(["Georgia Recorder"]);
    expect(stateOutlets("CO")).toEqual(["Colorado Newsline", "The Colorado Sun"]);
  });
});

describe("reading a state's own numbering", () => {
  it("reads letters and number, and Colorado's year", () => {
    expect(readIdentifier("HB 651")).toEqual({ letters: "HB", year: null, number: 651 });
    expect(readIdentifier("HB 25-1234")).toEqual({ letters: "HB", year: "25", number: 1234 });
    expect(readIdentifier("SB 22-062")?.number).toBe(62);
    expect(readIdentifier("S 1381")?.letters).toBe("S");
  });
  it("passes over what is not a measure", () => {
    for (const id of ["LC 19", "HD 773", "BDR 12", "K 1123", "SB 6D", "27LSO-0311"]) expect(readIdentifier(id)).toBeNull();
  });
  it("takes a name only from a title that is one", () => {
    expect(titleName("Enact the Rental Home Marketplace Guarantees Act")).toBe("Rental Home Marketplace Guarantees Act");
    expect(titleName("Luke Barrett Act")).toBe("Luke Barrett Act");
    expect(titleName("Revise laws relating to elections")).toBeNull();
    expect(titleName("Tax Act")).toBeNull();
  });
});

describe("which session's bill is meant", () => {
  const two = [{ bill: GA.byNumber.get("HB12")![0] }, { bill: GA.byNumber.get("HB12")![1] }];
  it("is the one moving when the article was published", () => {
    expect(stateBillsMeant(two, d("2026-02-10")).map((n) => n.bill.id)).toEqual(["ga-2025_26-hb12"]);
    expect(stateBillsMeant(two, d("2024-02-10")).map((n) => n.bill.id)).toEqual(["ga-2023_24-hb12"]);
  });
  it("is never one not yet introduced", () => {
    expect(stateBillsMeant(two, d("2022-06-01"))).toEqual([]);
  });
  it("is the last one for a year after it stopped moving, and then none", () => {
    expect(stateBillsMeant(two, d("2026-09-01")).map((n) => n.bill.id)).toEqual(["ga-2025_26-hb12"]);
    expect(stateBillsMeant(two, d("2028-01-01"))).toEqual([]);
  });
  it("is none when two sessions' bills of one number are both moving", () => {
    const overlap = [{ bill: bill("ga-2025_26-hb1", "HB 1", "2025-01-15", "2026-02-20") }, { bill: bill("ga-2026_ss-hb1", "HB 1", "2026-02-01", "2026-02-12") }];
    expect(stateBillsMeant(overlap, d("2026-02-10"))).toEqual([]);
  });
});

describe("finding state bills in an article", () => {
  const ids = (a: ReturnType<typeof article>) => findStateMentions(a, GA).mentions.map((m) => m.billId);
  it("reads the short form, the dotted form and the words in full", () => {
    for (const w of ["HB 12", "H.B. 12", "HB12", "House Bill 12", "House Bill No. 12"]) expect(ids(article(`Committee passes ${w} after long debate`))).toEqual(["ga-2025_26-hb12"]);
  });
  it("does not read part of a longer number or word", () => {
    expect(ids(article("HB 120 passes"))).toEqual([]);
    expect(ids(article("The SB 7th annual dinner"))).toEqual([]);
  });
  it("reads a resolution only when written in full", () => {
    expect(ids(article("Crash closes SR 520 for hours"))).toEqual([]);
    expect(ids(article("HR 5 clears the House"))).toEqual([]);
    expect(ids(article("Senate Resolution 520 honours a coach"))).toEqual(["ga-2025_26-sr520"]);
  });
  it("finds a bill by a title that is a name", () => {
    const m = findStateMentions(article("Governor signs the Luke Barrett Act"), GA).mentions;
    expect(m).toEqual([{ billId: "ga-2025_26-hb900", by: "name", matched: "Luke Barrett Act", place: "headline", weight: 100 }]);
  });
  it("weighs a single late mention as passing", () => {
    const filler = Array(200).fill("word").join(" ");
    expect(findStateMentions(article("Session ends", `${filler} SB 7, on elections and voting, also passed.`, "2025-03-20"), GA).mentions[0].weight).toBe(5);
  });
  it("passes over a number when the article is on another subject", () => {
    expect(ids(article("Climate goals slip as HB 12 turns twenty", "Emissions rose again."))).toEqual([]);
    const stems = new Set(["firea", "safet"]);
    expect(onTheSubject("Firearms: safety certificates.", stems)).toBe(true);
    expect(onTheSubject("Tribal judges.", stems)).toBe(false);
    // Four words of substance in the title, and only one of them in the article.
    expect(onTheSubject("Firearms: dealers: inspections: penalties", stems)).toBe(false);
  });
  it("keeps a state's own numbers from being read as bills in Congress", () => {
    const federal = buildIndex([{ id: "119-hr-5", congress: 119, type: "hr", number: 5, introducedDate: d("2025-01-03"), latestActionDate: d("2025-01-03"), enacted: false, title: "A bill", shortTitles: [], popularTitles: [] }]);
    const a = article("HR 5 clears the House");
    expect(findMentions(a, federal).map((m) => m.billId)).toEqual(["119-hr-5"]);
    expect(findMentions(findStateMentions(a, GA).rest, federal)).toEqual([]);
    // Written with its full stops it is the bill in Congress, in any outlet.
    expect(findMentions(findStateMentions(article("What H.R. 5 means for Georgia"), GA).rest, federal).map((m) => m.billId)).toEqual(["119-hr-5"]);
  });
  it("leaves a name to Congress when a bill there has it", () => {
    const idx = buildStateIndex("GA", [bill("ga-2025_26-hb901", "HB 901", "2026-01-20", "2026-02-05", "Laken Riley Act")], (k) => k === "laken riley act");
    expect(findStateMentions(article("The Laken Riley Act at one year"), idx).mentions).toEqual([]);
  });
});

describe("states that number with one letter", () => {
  const NJ = buildStateIndex("NJ", [bill("nj-222-s1234", "S 1234", "2026-01-13", "2026-02-05"), bill("nj-222-a12", "A 12", "2026-01-13", "2026-02-05")]);
  const ids = (h: string) => findStateMentions(article(h), NJ).mentions.map((m) => m.billId);
  it("reads the tight forms only", () => {
    for (const w of ["S1234", "S-1234", "S.1234", "S. 1234", "Senate Bill 1234"]) expect(ids(`Panel advances ${w}`)).toEqual(["nj-222-s1234"]);
    expect(ids("Plan A 12 years in the making")).toEqual([]);
    expect(ids("Route U.S. 1234 reopens")).toEqual([]);
    expect(ids("A. 12 heads to the floor")).toEqual(["nj-222-a12"]);
  });
});

describe("Colorado, which numbers by year", () => {
  const CO = buildStateIndex("CO", [bill("co-2025a-hb25-1234", "HB 25-1234", "2025-02-01", "2025-05-01"), bill("co-2026a-hb26-1234", "HB 26-1234", "2026-02-01", "2026-02-08")]);
  it("goes by the year when it is written", () => {
    expect(findStateMentions(article("A year on, HB25-1234 is in court"), CO).mentions.map((m) => m.billId)).toEqual(["co-2025a-hb25-1234"]);
    expect(findStateMentions(article("House Bill 1234 gets a hearing"), CO).mentions.map((m) => m.billId)).toEqual(["co-2026a-hb26-1234"]);
  });
});
