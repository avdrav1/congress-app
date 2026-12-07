import { describe, expect, it } from "vitest";
import { billProvisions } from "../src/ingest/parsers/provisions";
import { buildFunnel, share, stageOf, stoppedAt } from "../src/lib/funnel";
import { amendmentAgreed, amendmentUrl, decodeLines, encodeLines, orderVersions, redline, versionCode } from "../src/lib/redline";

const OLD_FORMAT = `<?xml version="1.0"?>
<!DOCTYPE bill PUBLIC "-//US Congress//DTDs/bill.dtd//EN" "bill.dtd">
<bill bill-stage="Reported-in-House">
<metadata><dublinCore><dc:title>119 HR 9 RH: Example</dc:title></dublinCore></metadata>
<form><legis-num>H. R. 9</legis-num><official-title>To do a thing.</official-title></form>
<legis-body>
<section id="a"><enum>1.</enum><header>Short title</header><text>This Act may be cited as the <quote><short-title>Example Act</short-title></quote>.</text></section>
<title id="t"><enum>I</enum><header>Grants</header>
<section id="b"><enum>101.</enum><header>Grants to States</header>
<subsection id="c"><enum>(a)</enum><header>In general</header><text>The Secretary shall make grants of &#36;5,000,000 &amp; no more.</text></subsection>
<subsection id="d" changed="deleted"><enum>(b)</enum><header>Report</header><text>The Secretary shall report yearly.</text></subsection>
<subsection id="e" changed="added"><enum>(b)</enum><header>Definition</header><text>Section 3 is amended by inserting after paragraph (1) the following:</text>
<quoted-block id="q"><paragraph id="f"><enum>(2)</enum><text>The term <term>State</term> includes a territory.</text></paragraph><after-quoted-block>.</after-quoted-block></quoted-block>
</subsection>
</section>
</title>
</legis-body>
</bill>`;

const NEW_FORMAT = `<?xml version="1.0" encoding="UTF-8"?><bill xmlns="http://schemas.gpo.gov/xml/uslm" xml:lang="en">
<meta><dc:title>119 HR 9 ENR: Example</dc:title><docStage>ENR</docStage></meta>
<preface><congress value="119">One Hundred Nineteenth Congress</congress></preface>
<main><longTitle><docTitle>An Act</docTitle><officialTitle>To do a thing.</officialTitle></longTitle>
<enactingFormula><i>Be it enacted by the Senate and House of Representa­tives</i></enactingFormula>
<section><num value="1">SECTION 1. </num><heading>SHORT TITLE.</heading><content>  This Act may be cited as the “<shortTitle>Example Act</shortTitle>”.</content></section>
<title><num value="I">TITLE I—</num><heading>GRANTS</heading>
<section><num value="101">SEC. 101. </num><heading>GRANTS TO STATES.</heading>
<subsection><num value="a">(a) </num><heading><inline class="smallCaps">In General</inline>.—</heading><content>The Secretary shall make grants of $6,000,000 &amp; no more.</content></subsection>
</section></title></main></bill>`;

describe("billProvisions", () => {
  const lines = billProvisions(OLD_FORMAT);

  it("writes one provision per line, the way the printed bill reads", () => {
    expect(lines.map((l) => l.text)).toEqual([
      "Sec. 1. Short title.—This Act may be cited as the “Example Act”.",
      "Title I—Grants",
      "Sec. 101. Grants to States",
      "(a) In general.—The Secretary shall make grants of $5,000,000 & no more.",
      "(b) Definition.—Section 3 is amended by inserting after paragraph (1) the following:",
      "“(2) The term “State” includes a territory.”.",
    ]);
  });

  it("records how deeply each provision is nested", () => {
    expect(lines.map((l) => l.depth)).toEqual([0, 0, 1, 2, 2, 4]);
  });

  it("leaves out front matter and text a committee struck", () => {
    const all = lines.map((l) => l.text).join("\n");
    expect(all).not.toContain("To do a thing");
    expect(all).not.toContain("report yearly");
  });

  it("reads the newer format into the same shape", () => {
    expect(billProvisions(NEW_FORMAT).map((l) => l.text)).toEqual([
      "Sec. 1. SHORT TITLE.—This Act may be cited as the “Example Act”.",
      "TITLE I—GRANTS",
      "Sec. 101. GRANTS TO STATES",
      "(a) In General.—The Secretary shall make grants of $6,000,000 & no more.",
    ]);
  });

  it("falls back to plain lines for files with no structure", () => {
    expect(billProvisions("<html><body><pre>SECTION 1. SHORT TITLE.\n\nThis is it.</pre></body></html>").map((l) => l.text)).toEqual([
      "SECTION 1. SHORT TITLE.",
      "This is it.",
    ]);
  });

  it("survives being stored and read back", () => {
    expect(decodeLines(encodeLines(lines))).toEqual(lines);
    expect(decodeLines("")).toEqual([]);
  });
});

describe("redline", () => {
  const line = (text: string, depth = 0) => ({ depth, text });

  it("marks added, removed and reworded provisions", () => {
    const before = [line("Sec. 1. Short title"), line("(a) The Secretary shall make grants of $5,000,000 each year."), line("(b) Old report.")];
    const after = [line("Sec. 1. Short title"), line("(a) The Secretary shall make grants of $6,000,000 each year."), line("(c) A new rule on something else entirely.")];
    const r = redline(before, after)!;
    expect({ added: r.added, removed: r.removed, changed: r.changed, unchanged: r.unchanged }).toEqual({ added: 1, removed: 1, changed: 1, unchanged: 1 });
    const change = r.rows.find((row) => row.kind === "change");
    expect(change?.kind === "change" && change.parts.filter((p) => p.op !== 0)).toEqual([
      { op: -1, text: "5" },
      { op: 1, text: "6" },
    ]);
  });

  it("does not count capitals, dashes or quotation marks alone as a change", () => {
    const r = redline(billProvisions(OLD_FORMAT).slice(0, 4), billProvisions(NEW_FORMAT))!;
    expect({ added: r.added, removed: r.removed, changed: r.changed, unchanged: r.unchanged }).toEqual({ added: 0, removed: 0, changed: 1, unchanged: 3 });
  });

  it("leaves out long unchanged stretches but keeps the heading a change sits under", () => {
    const body = Array.from({ length: 30 }, (_, i) => line(`(${i}) Provision number ${i} stays the same.`, 1));
    const before = [line("Sec. 1. First"), ...body, line("Sec. 2. Second"), ...body.map((l) => line(`${l.text} Again.`, 1)), line("(z) Old ending.", 1)];
    const after = [...before.slice(0, -1), line("(z) Completely different closing words here.", 1)];
    const r = redline(before, after, { context: 1 })!;
    expect(r.rows.map((row) => (row.kind === "gap" ? `gap ${row.count}` : row.kind === "same" ? row.text.slice(0, 6) : row.kind))).toEqual([
      "gap 31", "Sec. 2", "gap 29", "(29) P", "del", "add",
    ]);
  });

  it("stops at the row limit and says so", () => {
    const before = Array.from({ length: 50 }, (_, i) => line(`old ${i}`));
    const after = Array.from({ length: 50 }, (_, i) => line(`new words ${i}`));
    const r = redline(before, after, { maxRows: 10 })!;
    expect(r.rows).toHaveLength(10);
    expect(r.truncated).toBe(true);
    expect(r.removed + r.added + r.changed).toBeGreaterThanOrEqual(50);
  });

  it("reports identical versions as unchanged", () => {
    const same = [line("a"), line("b")];
    const r = redline(same, same)!;
    expect(r.added + r.removed + r.changed).toBe(0);
    expect(r.rows).toEqual([{ kind: "gap", count: 2 }]);
  });
});

describe("version helpers", () => {
  it("reads the stage code from a text address", () => {
    expect(versionCode("https://www.govinfo.gov/content/pkg/BILLS-119hr1enr/xml/BILLS-119hr1enr.xml")).toBe("enr");
    expect(versionCode("https://www.govinfo.gov/content/pkg/BILLS-118sjres5is/html/BILLS-118sjres5is.htm")).toBe("is");
    expect(versionCode("https://www.govinfo.gov/content/pkg/PLAW-119publ21/uslm/PLAW-119publ21.xml")).toBeNull();
    expect(versionCode(null)).toBeNull();
  });

  it("orders versions by date with the undated enrolled bill last", () => {
    const v = (code: string, date: string | null) => ({ code, date: date ? new Date(date) : null });
    expect(orderVersions([v("enr", null), v("eh", "2025-05-22"), v("ih", "2025-01-03")]).map((x) => x.code)).toEqual(["ih", "eh", "enr"]);
  });

  it("recognises amendments the record says were agreed to", () => {
    expect(amendmentAgreed("On agreeing to the Mast amendment (A003) Agreed to by voice vote.")).toBe(true);
    expect(amendmentAgreed("Amendment SA 4272 agreed to in Senate by Unanimous Consent.")).toBe(true);
    expect(amendmentAgreed("Amendment SA 4272 not agreed to in Senate by Yea-Nay Vote. 32 - 67.")).toBe(false);
    expect(amendmentAgreed("On agreeing to the Sherman amendment (A005) Failed by recorded vote: 203 - 223 (Roll no. 72).")).toBe(false);
    expect(amendmentAgreed("Amendment SA 421 under the order of 7/26/2023, not having achieved 60 votes in the affirmative, was not agreed to in Senate.")).toBe(false);
    expect(amendmentAgreed(null)).toBe(false);
  });

  it("links an amendment to its page on Congress.gov", () => {
    expect(amendmentUrl({ id: "119-samdt-2851", type: "samdt", number: 2851 })).toBe("https://www.congress.gov/amendment/119th-congress/senate-amendment/2851");
    expect(amendmentUrl({ id: "121-hamdt-7", type: "hamdt", number: 7 })).toBe("https://www.congress.gov/amendment/121st-congress/house-amendment/7");
    expect(amendmentUrl({ id: "119-suamdt-7", type: "suamdt", number: 7 })).toBeNull();
  });
});

describe("funnel", () => {
  it("places a bill at the furthest step it reached", () => {
    expect(stageOf([], false)).toBe(0);
    expect(stageOf(["5000"], false)).toBe(1);
    expect(stageOf(["14500"], false)).toBe(1);
    expect(stageOf(["9000"], false)).toBe(1);
    expect(stageOf(["17000"], false)).toBe(2);
    expect(stageOf(["5000", "8000", "17000"], false)).toBe(3);
    expect(stageOf(["8000", "17000", "28000", "31000"], false)).toBe(4);
    expect(stageOf(["8000", "17000", "28000", "36000"], false)).toBe(5);
    expect(stageOf(["8000"], true)).toBe(5);
  });

  it("counts every bill at each step it got to, by subject and by committee", () => {
    const f = buildFunnel([
      { policyArea: "Health", law: true, codes: ["8000", "17000", "28000", "36000"], committees: ["hsif00", "ssfi00"] },
      { policyArea: "Health", law: false, codes: ["5000"], committees: ["hsif00", "hsif00"] },
      { policyArea: "Taxation", law: false, codes: [], committees: ["hswm00"] },
      { policyArea: null, law: false, codes: ["17000"], committees: [] },
    ]);
    expect(f.overall.reached).toEqual([4, 3, 2, 1, 1, 1]);
    expect(stoppedAt(f.overall, 0)).toBe(1);
    expect(stoppedAt(f.overall, 5)).toBe(1);
    expect(f.topics.map((t) => [t.key, t.tally.reached[0], t.tally.reached[5]])).toEqual([["Health", 2, 1], ["", 1, 0], ["Taxation", 1, 0]]);
    expect(f.committees.find((c) => c.key === "hsif00")?.tally.reached).toEqual([2, 2, 1, 1, 1, 1]);
  });

  it("writes shares a reader can take in", () => {
    expect(share(0, 200)).toBe("0%");
    expect(share(1, 20000)).toBe("under 0.1%");
    expect(share(158, 17534)).toBe("0.9%");
    expect(share(1745, 17534)).toBe("10%");
    expect(share(5, 0)).toBe("");
  });
});
