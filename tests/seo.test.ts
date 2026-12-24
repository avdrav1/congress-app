import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ordinal } from "../src/lib/format";
import { notFoundHtml, recordsFor } from "../src/lib/records";
import { absoluteUrl, addressed, anySet, billMeta, clip, describe as describeText, DESCRIPTION_MAX, legislatorMeta, memberMeta, memberSeat, siteUrl, stateBillMeta, TITLE_MAX, voteMeta } from "../src/lib/site";
import { parseSitemapName, SITEMAP_CHUNK, sitemapIndexXml, sitemapNames, sitemapXml } from "../src/lib/sitemap";

const saved = process.env.APP_URL;
beforeEach(() => {
  process.env.APP_URL = "https://example.org/";
});
afterEach(() => {
  if (saved === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = saved;
});

describe("the site's address", () => {
  it("comes from APP_URL without a slash at the end, and is localhost when unset", () => {
    expect(siteUrl()).toBe("https://example.org");
    expect(absoluteUrl("/members/P000197")).toBe("https://example.org/members/P000197");
    expect(absoluteUrl("votes/1")).toBe("https://example.org/votes/1");
    delete process.env.APP_URL;
    expect(siteUrl()).toBe("http://localhost:3000");
  });
});

describe("titles and descriptions", () => {
  it("cuts long text at a word and marks the cut", () => {
    expect(clip("  Short\n text ", 20)).toBe("Short text");
    const cut = clip("An act to provide for reconciliation pursuant to title II of the concurrent resolution", 40);
    expect(cut).toBe("An act to provide for reconciliation\u2026");
    expect(cut.length).toBeLessThanOrEqual(40);
    expect(clip("x".repeat(100), 10)).toBe(`${"x".repeat(9)}\u2026`);
    expect(clip(null, 10)).toBe("");
  });

  it("joins sentences, ends each with a full stop and keeps within the limit", () => {
    expect(describeText("It passed", null, "", "Signed. ", false)).toBe("It passed. Signed.");
    expect(describeText("word ".repeat(80)).length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });

  it("names a member by seat without guessing a pronoun", () => {
    const senator = { fullName: "Jon Ossoff", chamber: "SENATE", state: "GA", district: null, inOffice: true };
    expect(memberSeat(senator)).toBe("Senator for Georgia");
    expect(memberSeat({ ...senator, chamber: "HOUSE", district: 5, inOffice: false })).toBe("former Representative for Georgia, 5th district");
    const meta = memberMeta(senator);
    expect(meta.title).toBe("Jon Ossoff: votes, bills and committees");
    expect(meta.description).toBe("How Jon Ossoff, Senator for Georgia, voted in Congress, with bills sponsored and cosponsored and committee seats, from the official record.");
    expect(meta.description).not.toMatch(/\b(he|she|his|her)\b/i);
  });

  it("describes a bill from its record", () => {
    const meta = billMeta(
      { type: "hr", number: 1, title: "An act to provide for reconciliation pursuant to title II of H. Con. Res. 14.", congressNumber: 119, latestActionDate: new Date("2025-07-04T00:00:00Z"), latestActionText: "Became Public Law No: 119-21.", lawNumber: "119-21", sponsor: { fullName: "Jodey C. Arrington" } },
      ordinal,
    );
    expect(meta.title.startsWith("H.R. 1: An act to provide")).toBe(true);
    expect(meta.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(meta.description).toMatch(/^H\.R\. 1 in the 119th Congress, sponsored by Jodey C\. Arrington\. It became law\. Latest action, .*: Became Public Law No: 119-21\.$/);
    const bare = billMeta({ type: "s", number: 7, title: "A bill", congressNumber: 119, latestActionDate: null, latestActionText: null, lawNumber: null, sponsor: null }, ordinal);
    expect(bare.description).toBe("S. 7 in the 119th Congress.");
  });

  it("describes a vote by its count and result, and takes no side", () => {
    const meta = voteMeta({ chamber: "SENATE", rollNumber: 293, votedAt: new Date("2026-12-03T17:00:00Z"), question: "On the Cloture Motion", result: "Cloture Motion Agreed to", yeas: 51, nays: 36, measureRef: "PN 12", bill: null });
    expect(meta.title).toBe("Senate vote 293 on PN 12: On the Cloture Motion");
    expect(meta.description).toMatch(/the Senate voted 51 to 36: Cloture Motion Agreed to\. See how each of your members voted\.$/);
  });

  it("leads a state bill's description with its summary when one is shown, and with its record otherwise", () => {
    const bill = {
      state: "GA", identifier: "HB 651", title: "Motor vehicles; school zone cameras", latestActionText: "House Second Readers",
      passedLowerDate: null, passedUpperDate: null, signedDate: null, vetoedDate: null, becameLawDate: null,
      session: { name: "2025-2026 Regular Session", legislature: { name: "Georgia General Assembly", upperName: "Senate", lowerName: "House" } },
    };
    expect(stateBillMeta(bill).title).toBe("Georgia HB 651: Motor vehicles; school zone cameras");
    expect(stateBillMeta(bill).description).toBe("HB 651 in the Georgia General Assembly, 2025-2026 Regular Session. Latest action: House Second Readers.");
    const passed = { ...bill, passedLowerDate: new Date("2026-02-01") };
    expect(stateBillMeta(passed).description).toBe("HB 651 in the Georgia General Assembly, 2025-2026 Regular Session. Passed the House.");
    expect(stateBillMeta(passed, "Limits when school zone cameras may issue tickets").description).toBe("Limits when school zone cameras may issue tickets. Passed the House. Georgia HB 651.");
  });

  it("names a state legislator's chamber as the state does", () => {
    const meta = legislatorMeta({ name: "Mike Cameron", state: "GA", chamber: "lower", district: "1", title: "Representative", inOffice: true }, { name: "Georgia General Assembly", upperName: "Senate", lowerName: "House" });
    expect(meta.title).toBe("Mike Cameron, Georgia House: votes and bills");
    expect(meta.description).toContain("Representative in the Georgia House, district 1");
    expect(legislatorMeta({ name: "A B", state: "CA", chamber: "lower", district: "4", title: null, inOffice: false }, { name: "x", upperName: "Senate", lowerName: "Assembly" }).description).toContain("former legislator in the California Assembly, district 4");
  });
});

describe("canonical addresses", () => {
  it("names the page's one address, and keeps a narrowed list out of search results while its links are followed", () => {
    expect(addressed("/state/bills")).toEqual({ alternates: { canonical: "/state/bills" } });
    expect(addressed("/state/bills", true)).toEqual({ alternates: { canonical: "/state/bills" }, robots: { index: false, follow: true } });
  });

  it("counts a query value only when it is set to something", () => {
    expect(anySet({ q: "tax" }, ["q", "page"])).toBe(true);
    expect(anySet({ q: "", page: undefined }, ["q", "page"])).toBe(false);
    expect(anySet({ other: "1" }, ["q"])).toBe(false);
    expect(anySet({ q: ["", "a"] }, ["q"])).toBe(true);
  });
});

describe("which record an address is for", () => {
  it("names the record behind each kind of page, including its further pages", () => {
    expect(recordsFor("/members/P000197")).toEqual([{ kind: "member", id: "P000197" }]);
    expect(recordsFor("/members/P000197/money")).toEqual([{ kind: "member", id: "P000197" }]);
    expect(recordsFor("/members/P000197/works-with/O000174")).toEqual([{ kind: "member", id: "P000197" }, { kind: "member", id: "O000174" }]);
    expect(recordsFor("/bills/119-hr-1/changes")).toEqual([{ kind: "bill", id: "119-hr-1" }]);
    expect(recordsFor("/votes/119-s-2-293")).toEqual([{ kind: "vote", id: "119-s-2-293" }]);
    expect(recordsFor("/hearings/CHRG-119hhrg12345")).toEqual([{ kind: "hearing", id: "CHRG-119hhrg12345" }]);
    expect(recordsFor("/omnibus/119-hr-1")).toEqual([{ kind: "omnibus", id: "119-hr-1" }]);
    expect(recordsFor("/omnibus/119-hr-1/42")).toEqual([{ kind: "provision", id: "119-hr-1", seq: 42 }]);
    expect(recordsFor("/state/bills/ga-2025_26-hb651")).toEqual([{ kind: "stateBill", id: "ga-2025_26-hb651" }]);
    expect(recordsFor("/state/legislators/f4f9be12-5d7c-4fae-8b7b-9e9d19d2282f")).toEqual([{ kind: "stateLegislator", id: "ocd-person/f4f9be12-5d7c-4fae-8b7b-9e9d19d2282f" }]);
  });

  it("knows an address is missing from its shape alone, without a lookup", () => {
    for (const path of ["/members/nonsense", "/members/P000197/works-with/nope", "/bills/hr1", "/votes/119-x-2-1", "/hearings/CHRG-1", "/omnibus/119-hr-1/abc", "/state/bills/GA-1", "/state/legislators/123", "/state/topics/sports", "/state/zz", "/state/OH", "/state/ohio", "/members/%E0%A4%A"]) {
      expect(recordsFor(path), path).toContain("missing");
    }
  });

  it("leaves lists, topics that exist and other pages alone", () => {
    for (const path of ["/", "/funnel", "/state/bills", "/state/topics", "/state/topics/health", "/state/oh", "/state/dc", "/hearings", "/omnibus", "/digest"]) expect(recordsFor(path), path).toEqual([]);
  });
});

describe("the page for a missing record", () => {
  it("is a whole document that asks not to be indexed and links back into the site", () => {
    const html = notFoundHtml();
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain("<h1>Page not found</h1>");
    expect(html).toContain('href="/"');
    expect(html).not.toMatch(/<script/);
  });
});

describe("the sitemap", () => {
  it("splits the large kinds into numbered files and always gives each at least one", () => {
    expect(sitemapNames({ bills: SITEMAP_CHUNK + 1, stateBills: 0 })).toEqual(["pages", "members", "votes", "hearings", "state-legislators", "bills-1", "bills-2", "state-bills-1"]);
    expect(sitemapNames({ bills: SITEMAP_CHUNK, stateBills: 3 * SITEMAP_CHUNK }).filter((n) => n.startsWith("state-bills"))).toHaveLength(3);
  });

  it("reads a file's name back, and refuses anything else", () => {
    expect(parseSitemapName("members.xml")).toEqual({ kind: "members", chunk: 0 });
    expect(parseSitemapName("state-bills-2.xml")).toEqual({ kind: "state-bills", chunk: 1 });
    expect(parseSitemapName("bills-1")).toEqual({ kind: "bills", chunk: 0 });
    for (const bad of ["bills", "bills-0", "members-1", "votes-2.xml", "../etc", "bills-1.xml.xml", ""]) expect(parseSitemapName(bad), bad).toBeNull();
    for (const name of sitemapNames({ bills: 90_000, stateBills: 50_000 })) expect(parseSitemapName(`${name}.xml`), name).not.toBeNull();
  });

  it("writes full addresses, escapes them, and gives a date only when it is known and not in the future", () => {
    const now = new Date("2026-12-24T12:00:00Z");
    const xml = sitemapXml([{ path: "/votes/1", changed: new Date("2026-12-03T17:00:00Z") }, { path: "/funnel?congress=118&x=<1>" }, { path: "/bills/2", changed: new Date("2027-03-01") }, { path: "/bills/3", changed: null }], now);
    expect(xml).toContain("<url><loc>https://example.org/votes/1</loc><lastmod>2026-12-03</lastmod></url>");
    expect(xml).toContain("<loc>https://example.org/funnel?congress=118&amp;x=&lt;1&gt;</loc>");
    expect(xml).toContain("<url><loc>https://example.org/bills/2</loc></url>");
    expect(xml.match(/<lastmod>/g)).toHaveLength(1);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it("lists the files in an index", () => {
    const xml = sitemapIndexXml(["pages", "bills-1"]);
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain("<sitemap><loc>https://example.org/sitemaps/pages.xml</loc></sitemap>");
    expect(xml).toContain("<sitemap><loc>https://example.org/sitemaps/bills-1.xml</loc></sitemap>");
  });
});
