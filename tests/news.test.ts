import { describe, expect, it } from "vitest";
import { cleanUrl, feedText, parseFeed } from "../src/ingest/parsers/feed";
import { parseBillStatus } from "../src/ingest/parsers/billstatus";
import { BILL_NICKNAMES } from "../src/lib/bill-nicknames";
import { buildIndex, FEEDS, feedPage, feedSlug, findMentions, nameForm, numbersIn, OUTLETS, PASSING_BELOW, weigh, words, type BillForNews } from "../src/lib/news";
import { DAILY, blocker } from "../src/lib/pipelines";
import { readFileSync } from "node:fs";
import path from "node:path";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");
const day = (s: string) => new Date(`${s}T12:00:00Z`);

function bill(id: string, introduced: string, names: string[], more: Partial<BillForNews> = {}): BillForNews {
  const [congress, type, number] = id.split("-");
  return {
    id, congress: Number(congress), type, number: Number(number), introducedDate: day(introduced), latestActionDate: day(introduced),
    enacted: false, title: names[0] ?? `A bill numbered ${number}`, shortTitles: names, popularTitles: [], ...more,
  };
}
const article = (publishedAt: string, headline: string, summary = "", text = "") => ({ headline, summary, text, publishedAt: day(publishedAt) });
const ids = (found: { billId: string }[]) => found.map((m) => m.billId).sort();

describe("the titles a bill's record gives it", () => {
  it("keeps short and popular titles of the whole bill, each once, and not those of a part", () => {
    const b = parseBillStatus(fixture("BILLSTATUS-119hr1.xml"));
    expect(b.shortTitles).toEqual(["One Big Beautiful Bill Act"]);
    expect(b.popularTitles).toEqual(["One Big Beautiful Bill Act"]);
    expect(parseBillStatus(fixture("BILLSTATUS-119hr144.xml")).shortTitles).toEqual(["Tennessee Valley Authority Salary Transparency Act"]);
  });
});

describe("reading a feed", () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Outlet</title>
    <item><title>Senate passes the Laken Riley Act &amp; more</title><link>https://example.com/a?utm_source=rss&amp;id=7#top</link>
      <pubDate>
        Mon, 20 Jan 2025 18:00:00 +0000 </pubDate>
      <description><![CDATA[<p>The bill&#8217;s sponsors cheered.</p>]]></description>
      <content:encoded><![CDATA[<figure><img src="x.jpg"/><figcaption>Caption words</figcaption></figure><p>Body &amp;amp; text</p><script>var a = 1;</script>]]></content:encoded></item>
    <item><title>No date</title><link>https://example.com/b</link></item>
    <item><title>No address</title><pubDate>Mon, 20 Jan 2025 18:00:00 +0000</pubDate></item>
  </channel></rss>`;

  it("takes the headline, address, date and words of each article, and skips one missing any of the first three", () => {
    const items = parseFeed(rss);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      url: "https://example.com/a?id=7",
      headline: "Senate passes the Laken Riley Act & more",
      summary: "The bill’s sponsors cheered.",
      text: "Body & text",
      publishedAt: new Date("2025-01-20T18:00:00Z"),
    });
  });

  it("reads an Atom feed by its alternate link", () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>An entry</title>
      <link rel="self" href="https://example.com/self.atom"/><link rel="alternate" type="text/html" href="https://example.com/entry"/>
      <published>2026-12-30T16:37:15Z</published><summary>Short</summary><content type="html">&lt;p&gt;Long&lt;/p&gt;</content></entry></feed>`;
    expect(parseFeed(atom)).toEqual([{ url: "https://example.com/entry", headline: "An entry", summary: "Short", text: "Long", publishedAt: new Date("2026-12-30T16:37:15Z") }]);
  });

  it("refuses a page that is not a feed", () => {
    expect(() => parseFeed("<html><body>Not found</body></html>")).toThrow("Not an RSS or Atom feed");
  });

  it("strips what tracks the reader from an address and accepts only web addresses", () => {
    expect(cleanUrl("https://example.com/story?utm_medium=feed&page=2&fbclid=abc#comments")).toBe("https://example.com/story?page=2");
    expect(cleanUrl("javascript:alert(1)")).toBeNull();
    expect(cleanUrl("not an address")).toBeNull();
    expect(feedText("Tom &amp; Jerry&#39;s &lt;b&gt;bill&lt;/b&gt; <!-- note -->")).toBe("Tom & Jerry's bill");
  });
});

describe("the feeds read", () => {
  it("are web addresses with a name and a folder of their own", () => {
    expect(FEEDS.length).toBeGreaterThan(20);
    expect(new Set(FEEDS.map(feedSlug)).size).toBe(FEEDS.length);
    for (const f of FEEDS) expect(f.url).toMatch(/^https:\/\//);
    expect(OUTLETS).toContain("Roll Call");
    expect(new Set(OUTLETS).size).toBe(OUTLETS.length);
  });

  it("ask for an earlier page the way WordPress serves it", () => {
    const feed = FEEDS.find((f) => f.outlet === "Stateline")!;
    expect(feed.paged).toBe(true);
    expect(feedPage(feed, 1)).toBe("https://stateline.org/feed/");
    expect(feedPage(feed, 3)).toBe("https://stateline.org/feed/?paged=3");
  });
});

describe("bill numbers in a passage", () => {
  it("are read in the forms outlets write them", () => {
    expect(numbersIn("H.R. 1, HR 22 and H.R.333 passed; S. 5 and S.47 did not.").map((n) => n.label)).toEqual(["H.R. 1", "H.R. 22", "H.R. 333", "S. 5", "S. 47"]);
    expect(numbersIn("H.J.Res. 7, S. J. Res. 12, H. Con. Res. 14, S.Con.Res. 3, H.Res. 5 and S. Res. 9").map((n) => `${n.type}-${n.number}`)).toEqual([
      "hconres-14", "sconres-3", "hjres-7", "sjres-12", "hres-5", "sres-9",
    ]);
  });

  it("are not seen in a highway, an amount or a word", () => {
    expect(numbersIn("Traffic on U.S. 50 and on US 1 was slow. The S&P 500 rose. The S 400 sold. Chapters 1 and 2.")).toEqual([]);
    expect(numbersIn("THR 5 and WHR 12")).toEqual([]);
    expect(numbersIn("See Dobbs, 597 U. S. 215, and Bruen, 597 U.S. 1 (2022).")).toEqual([]);
  });
});

describe("the form of a name", () => {
  it("drops a year on the end, but not the year of a spending act", () => {
    expect(nameForm("Dream Act of 2025", "short")).toMatchObject({ key: "dream act", year: 2025 });
    expect(nameForm("Legislative Branch Appropriations Act, 2026", "short")).toMatchObject({ key: "legislative branch appropriations act 2026", year: null });
  });

  it("marks the words an article must write in capitals", () => {
    expect(nameForm("SAVE America Act", "short")?.capitals).toEqual([true, false, false]);
    expect(nameForm("LAKEN RILEY ACT", "short")?.capitals).toEqual([false, false, false]);
  });

  it("passes over a name too loose to link by", () => {
    expect(nameForm("To amend the Internal Revenue Code of 1986 to restore a limitation.", "short")).toBeNull();
    expect(nameForm("Voting Rights Act of 2025", "short")).toBeNull();
    expect(nameForm("Tax Act", "short")).toBeNull();
    expect(nameForm("NDAA", "popular")).toBeNull();
    expect(nameForm("Requiring Excise for Migrant Income Transfers Act” or the “REMIT Act.", "short")).toBeNull();
    expect(nameForm("OBBBA", "nickname")).toMatchObject({ key: "obbba", capitals: [true] });
  });

  it("splits a passage into words the same way as a name", () => {
    expect(words("the Veterans’ COVID-19 Relief Act.")).toEqual(["the", "Veterans", "COVID", "19", "Relief", "Act"]);
  });
});

describe("finding the bills an article names", () => {
  const riley = bill("119-s-5", "2025-01-06", ["Laken Riley Act"]);
  const rileyHouse = bill("119-hr-29", "2025-01-03", ["Laken Riley Act"]);
  const obbb = bill("119-hr-1", "2025-05-20", ["One Big Beautiful Bill Act"], { enacted: true });
  const oldOne = bill("118-hr-1", "2023-03-14", ["Lower Energy Costs Act"]);
  const index = buildIndex([riley, rileyHouse, obbb, oldOne], BILL_NICKNAMES);

  it("takes a number to mean the bill of that number in the Congress sitting on the day", () => {
    expect(findMentions(article("2025-07-01", "House clears H.R. 1"), index)).toEqual([{ billId: "119-hr-1", by: "number", matched: "H.R. 1", place: "headline", weight: 100 }]);
    expect(ids(findMentions(article("2023-04-01", "House clears H.R. 1"), index))).toEqual(["118-hr-1"]);
  });

  it("does not match a number before the bill was introduced", () => {
    expect(findMentions(article("2025-02-01", "What will be in H.R. 1?"), index)).toEqual([]);
  });

  it("matches a name to the House and Senate versions of one measure", () => {
    const found = findMentions(article("2025-01-20", "Senate debate opens", "Senators took up the Laken Riley Act on Monday."), index);
    expect(ids(found)).toEqual(["119-hr-29", "119-s-5"]);
    expect(found[0]).toMatchObject({ by: "name", matched: "Laken Riley Act", place: "summary", weight: 50 });
  });

  it("records a bill where it is first found: headline, then summary, then text", () => {
    const found = findMentions(article("2025-07-02", "Vote nears", "Leaders whip votes.", "The One Big Beautiful Bill Act, H.R. 1, is long."), index);
    expect(found).toEqual([{ billId: "119-hr-1", by: "number", matched: "H.R. 1", place: "text", weight: 30 }]);
  });

  it("weighs an article by where and how often it names the bill, so a passing mention can be told apart", () => {
    const filler = "Other business filled the week. ".repeat(60);
    const passing = findMentions(article("2025-07-02", "A long week", "", `${filler}Some recalled the Laken Riley Act.`), index);
    expect(passing.map((m) => m.weight)).toEqual([5, 5]);
    expect(passing[0].weight).toBeLessThan(PASSING_BELOW);
    const about = findMentions(article("2025-07-02", "A long week", "", `${filler}The Laken Riley Act was first. The Laken Riley Act, or S. 5, was also last.`), index);
    expect(about.find((m) => m.billId === "119-s-5")?.weight).toBe(15);
    expect(weigh("text", 9, 0)).toBe(45);
    expect(weigh("summary", 1, 0)).toBe(50);
  });

  it("knows a bill by a nickname kept by hand, in capitals where it is an acronym, and after its Congress has ended", () => {
    expect(ids(findMentions(article("2025-08-01", "What the OBBBA does to Medicaid"), index))).toEqual(["119-hr-1"]);
    expect(findMentions(article("2025-08-01", "An obbba of a day"), index)).toEqual([]);
    expect(ids(findMentions(article("2027-06-01", "Two years of the “big, beautiful bill”"), index))).toEqual(["119-hr-1"]);
  });

  it("needs an acronym in a name to be written as one", () => {
    const save = buildIndex([bill("119-hr-22", "2025-01-03", ["SAVE Act"])]);
    expect(ids(findMentions(article("2025-04-10", "House passes SAVE Act"), save))).toEqual(["119-hr-22"]);
    expect(findMentions(article("2025-04-10", "How to save act two of the play"), save)).toEqual([]);
  });

  it("does not take the tail of a longer name in capitals for a short one", () => {
    const step = buildIndex([bill("119-s-80", "2025-01-14", ["STEP Act"])]);
    expect(findMentions(article("2026-11-25", "Sentences", "Congress passed the FIRST STEP Act in 2018."), step)).toEqual([]);
    expect(ids(findMentions(article("2026-11-25", "Sentences", "Senators reintroduced the STEP Act."), step))).toEqual(["119-s-80"]);
  });

  it("passes over a name that unrelated bills share, unless only one of them is moving", () => {
    const stale = { latestActionDate: day("2025-02-01") };
    const honor = [bill("119-hr-10", "2025-02-01", ["HONOR Act"], stale), bill("119-hr-11", "2025-02-01", ["HONOR Act"], stale), bill("119-s-12", "2025-02-01", ["HONOR Act"], stale)];
    expect(findMentions(article("2026-06-01", "The HONOR Act explained"), buildIndex(honor))).toEqual([]);
    honor[2] = { ...honor[2], latestActionDate: day("2026-05-20") };
    expect(ids(findMentions(article("2026-06-01", "The HONOR Act explained"), buildIndex(honor)))).toEqual(["119-s-12"]);
    honor[1] = { ...honor[1], enacted: true };
    expect(ids(findMentions(article("2026-06-01", "The HONOR Act explained"), buildIndex(honor)))).toEqual(["119-hr-11"]);
  });

  it("reads a year given after a name", () => {
    const wrda = buildIndex([
      bill("118-s-4367", "2024-05-01", ["Water Resources Development Act of 2024"], { enacted: true }),
      bill("119-s-4949", "2026-06-01", ["Water Resources Development Act of 2026"], { latestActionDate: day("2026-12-01") }),
    ]);
    expect(ids(findMentions(article("2026-12-10", "Report on the Water Resources Development Act of 2024"), wrda))).toEqual(["118-s-4367"]);
    expect(ids(findMentions(article("2026-12-10", "Senate takes up Water Resources Development Act of 2026"), wrda))).toEqual(["119-s-4949"]);
    // No year, an old law of the name and a new bill of the name on the move: there is no telling which is meant.
    expect(findMentions(article("2026-12-10", "What the Water Resources Development Act means for ports"), wrda)).toEqual([]);
  });

  it("takes a name shared with an earlier law to mean the law when the newer bill is going nowhere", () => {
    const ira = buildIndex([
      bill("117-hr-5376", "2021-09-27", [], { enacted: true, title: "Inflation Reduction Act of 2022" }),
      bill("119-hr-191", "2025-01-03", ["Inflation Reduction Act of 2025"]),
    ]);
    expect(ids(findMentions(article("2026-11-09", "Insurance costs", "", "Subsidies from the Inflation Reduction Act expired."), ira))).toEqual(["117-hr-5376"]);
  });

  it("lets a name point at last Congress's bill only in the first weeks of a new one", () => {
    const one = buildIndex([bill("119-hr-7296", "2026-02-01", ["SAVE America Act"])]);
    expect(ids(findMentions(article("2027-01-20", "Will the SAVE America Act return?"), one))).toEqual(["119-hr-7296"]);
    expect(findMentions(article("2027-09-20", "Will the SAVE America Act return?"), one)).toEqual([]);
  });

  it("finds nothing in an article that names no bill", () => {
    expect(findMentions(article("2025-07-01", "Rose Bowl postponed", "Rain fell on U.S. 101.", "Nothing about Congress."), index)).toEqual([]);
  });
});

describe("the daily run", () => {
  it("loads news after bills, and not at all when bills failed", () => {
    expect(DAILY.findIndex((p) => p.job === "news")).toBeGreaterThan(DAILY.findIndex((p) => p.job === "bills"));
    expect(blocker("news", new Set(["bills"]))).toBe("bills");
    expect(blocker("news", new Set(["hearings"]))).toBeNull();
  });
});
