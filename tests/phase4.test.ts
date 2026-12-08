import { describe, expect, it } from "vitest";
import { billNamer, excerptOf, parseCrecDay, parseCrecSitemap, parseTurns, remarkFrom } from "../src/ingest/parsers/crec";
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

describe("the Congressional Record", () => {
  it("lists the days in a sitemap", () => {
    const xml = `<urlset><url><loc>https://www.govinfo.gov/app/details/CREC-2026-01-06</loc></url><url>  <loc>https://www.govinfo.gov/app/details/CREC-2026-01-05</loc></url></urlset>`;
    expect(parseCrecSitemap(xml)).toEqual(["2026-01-05", "2026-01-06"]);
  });

  it("reads a day's parts: what each is about and who spoke", () => {
    const xml = `<mods>
      <relatedItem type="constituent" ID="id-CREC-2026-01-12-pt1-PgH642" xlink:href="x">
        <titleInfo><title>HAITI ECONOMIC LIFT PROGRAM EXTENSION ACT</title></titleInfo>
        <identifier type="congressional record citation">172 Cong. Rec. H642</identifier>
        <extension>
          <granuleClass>HOUSE</granuleClass>
          <bill congress="119" context="HEADERLINE" number="6504" type="HR"></bill>
          <bill congress="119" context="FIRSTPARAGRAPH" number="6504" type="HR"></bill>
          <bill congress="119" context="OTHER" number="6500" type="HR"></bill>
          <congMember bioGuideId="S001195" chamber="H" congress="119" party="R" role="SPEAKING" state="MO">
            <name type="parsed">Mr. SMITH of Missouri</name><name type="authority-fnf">Jason Smith</name>
          </congMember>
          <congMember chamber="H" congress="119" role="VOTED YES"><name type="parsed">Someone</name></congMember>
        </extension>
      </relatedItem>
      <relatedItem type="constituent" ID="id-CREC-2026-01-12-pt1-PgD60" xlink:href="y">
        <titleInfo><title>Daily Digest</title></titleInfo>
        <extension><granuleClass>DAILYDIGEST</granuleClass></extension>
      </relatedItem></mods>`;
    const parts = parseCrecDay(xml);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toEqual({
      id: "CREC-2026-01-12-pt1-PgH642",
      title: "HAITI ECONOMIC LIFT PROGRAM EXTENSION ACT",
      section: "HOUSE",
      citation: "172 Cong. Rec. H642",
      bills: [{ congress: 119, type: "hr", number: 6504 }],
      speakers: [{ bioguideId: "S001195", printed: "Mr. SMITH of Missouri" }],
    });
    expect(parts[1].bills).toEqual([]);
  });

  const filler = "This program matters to workers in both countries and it has for many years now. ".repeat(6).trim();
  const html = `<html><body><pre>
[Congressional Record Volume 172, Number 8 (Monday, January 12, 2026)]
[House]

               HAITI ECONOMIC LIFT PROGRAM EXTENSION ACT

  Mr. SMITH of Missouri. Madam Speaker, I move to suspend the rules and 
pass the bill (H.R. 6504), as amended.
  The Clerk read the title of the bill.
  The text of the bill is as follows:

                               H.R. 6504

       Be it enacted by the Senate and House of Representatives.

  The SPEAKER pro tempore. Pursuant to the rule, the gentleman from 
Missouri (Mr. Smith) and the gentlewoman from the Virgin Islands (Ms. 
Plaskett) each will control 20 minutes.
  Mr. SMITH of Missouri. Madam Speaker, I yield myself such time as I 
may consume.
  Madam Speaker, I rise today in support of H.R. 6504, introduced by 

[[Page H643]]

Mr. Murphy. ${filler}
  I include in the Record a letter.

       Dear Chairman: this letter is not the member's own words.

  It says \`\`trade matters'' to them &amp; to us.
  Madam Speaker, I reserve the balance of my time.
  Ms. PLASKETT. Madam Speaker, I thank the gentleman.
  Mr. SMITH of Missouri. I yield back.
  The question was taken.
</pre></body></html>`;
  const speakers = [
    { bioguideId: "S000001", printed: "Mr. SMITH" },
    { bioguideId: "S001195", printed: "Mr. SMITH of Missouri" },
    { bioguideId: "P000610", printed: "Ms. PLASKETT" },
  ];

  it("splits a debate into each member's turns and leaves out inserted material", () => {
    const turns = parseTurns(html, speakers);
    expect(turns.map((t) => [t.bioguideId, t.turns.length])).toEqual([
      ["S001195", 3],
      ["P000610", 1],
    ]);
    const long = turns[0].turns[1].join(" ");
    expect(long).toContain("introduced by Mr. Murphy.");
    expect(long).toContain("It says “trade matters” to them & to us.");
    expect(long).not.toContain("Dear Chairman");
    expect(long).not.toContain("Page H643");
    expect(turns[0].turns[2]).toEqual(["I yield back."]);
  });

  it("keeps the opening of the first turn that is more than procedure", () => {
    const [smith, plaskett] = parseTurns(html, speakers);
    const remark = remarkFrom(smith.turns)!;
    expect(remark.excerpt.startsWith("Madam Speaker, I rise today in support of H.R. 6504, introduced by Mr. Murphy. This program")).toBe(true);
    expect(remark.excerpt.endsWith(".")).toBe(true);
    expect(remark.words).toBeGreaterThan(100);
    expect(remarkFrom(plaskett.turns)).toBeNull();
  });

  it("can require that the member names the bill, and opens the excerpt there", () => {
    const turn = [`Mr. President, I want to talk about something else entirely today. ${filler}`, `Now, on S. 269, I will vote yes. ${filler}`];
    expect(remarkFrom([turn], billNamer({ type: "s", number: 26 }))).toBeNull();
    expect(remarkFrom([turn], billNamer({ type: "s", number: 269 }))!.excerpt.startsWith("Now, on S. 269, I will vote yes.")).toBe(true);
    expect(remarkFrom([turn])!.excerpt.startsWith("Mr. President, I want")).toBe(true);
  });

  it("passes over motions and requests for consent, however long", () => {
    const request = `Mr. President, I ask unanimous consent that the Senate resume consideration of H.R. 6938 tomorrow. ${filler}`;
    expect(remarkFrom([[request]], billNamer({ type: "hr", number: 6938 }))).toBeNull();
    expect(remarkFrom([[request]])).toBeNull();
    expect(remarkFrom([[request, `Mr. President, H.R. 6938 funds the national parks. ${filler}`]])!.excerpt.startsWith("Mr. President, H.R. 6938 funds")).toBe(true);
  });

  it("knows a bill by number or by a title of a few words", () => {
    const named = billNamer({ type: "hr", number: 6504, title: "Haiti Economic Lift Program Extension Act" });
    expect(named("I support H.R. 6504 today")).toBe(true);
    expect(named("I support H. R. 6504.")).toBe(true);
    expect(named("I support H.R. 65041")).toBe(false);
    expect(named("the Haiti economic lift program extension act is good")).toBe(true);
    expect(named("the Haiti program")).toBe(false);
    expect(billNamer({ type: "s", number: 5, title: "Budget Act" })("the Budget Act and H.R. 5")).toBe(false);
    expect(billNamer({ type: "sjres", number: 84 })("on S.J. Res. 84")).toBe(true);
  });

  it("cuts an excerpt at the end of a sentence and does not break on abbreviations", () => {
    const text = `I thank Mr. Smith and the U.S. Senate for H.R. 1. ${"Word ".repeat(70).trim()}. This last sentence is past the limit and is left out.`;
    const out = excerptOf(text);
    expect(out.startsWith("I thank Mr. Smith and the U.S. Senate for H.R. 1. Word")).toBe(true);
    expect(out).not.toContain("left out");
  });
});
