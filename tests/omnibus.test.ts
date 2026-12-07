import { describe, expect, it } from "vitest";
import { billProvisions } from "../src/ingest/parsers/provisions";
import { FingerprintIndex, fingerprints, splitProvisions } from "../src/lib/omnibus";
import { decodeLines, encodeLines } from "../src/lib/redline";

const LAW = `<?xml version="1.0"?>
<bill><legis-body>
<section><enum>1.</enum><header>Short title</header><text>This Act may be cited as the <quote>Example Appropriations Act</quote>.</text></section>
<division><enum>A</enum><header>Agriculture</header>
<title><enum>I</enum><header>Agricultural Programs</header>
<appropriations-major><header>Department of Agriculture</header></appropriations-major>
<appropriations-intermediate><header>Office of the Secretary</header><text>For necessary expenses of the Office of the Secretary, $7,000,000.</text></appropriations-intermediate>
<appropriations-small><header>office of the chief economist</header><text>For necessary expenses of the Chief Economist, $30,000,000.</text></appropriations-small>
</title>
<title><enum>VII</enum><header>General Provisions</header>
<section><enum>701.</enum><text>None of the funds may be used for first-class travel.</text></section>
<section><enum>702.</enum><header>Rural broadband</header>
<subsection><enum>(a)</enum><text>Section 5 of the Rural Act is amended by adding at the end the following:</text>
<quoted-block><section><enum>6.</enum><header>Quoted section</header><text>This is quoted, not a section of the law.</text></section><after-quoted-block>.</after-quoted-block></quoted-block>
</subsection>
</section>
</title>
</division>
</legis-body></bill>`;

describe("splitProvisions", () => {
  const lines = billProvisions(LAW);
  const provisions = splitProvisions(lines);

  it("marks sections, headings and accounts, and keeps the marks when stored", () => {
    expect(lines.filter((l) => l.kind).map((l) => l.kind).join("")).toBe("shhaaahss");
    expect(decodeLines(encodeLines(lines))).toEqual(lines);
  });

  it("makes one provision of each section and each appropriations account", () => {
    expect(provisions.map((p) => [p.kind, p.heading])).toEqual([
      ["s", "Sec. 1. Short title"],
      ["a", "Office of the Secretary"],
      ["a", "Office of the chief economist"],
      ["s", "Sec. 701. None of the funds may be used for first-class travel."],
      ["s", "Sec. 702. Rural broadband"],
    ]);
    expect(provisions.map((p) => p.seq)).toEqual([0, 1, 2, 3, 4]);
  });

  it("records the divisions, titles and groupings each one sits under", () => {
    expect(provisions[0].path).toEqual([]);
    expect(provisions[1].path).toEqual(["Division A—Agriculture", "Title I—Agricultural Programs", "Department of Agriculture"]);
    expect(provisions[3].path).toEqual(["Division A—Agriculture", "Title VII—General Provisions"]);
  });

  it("keeps a quoted section inside the provision that quotes it", () => {
    const last = provisions[4];
    expect(last.lines.map((l) => l.depth)).toEqual([0, 1, 3]);
    expect(last.lines[2].text).toBe("“Sec. 6. Quoted section.—This is quoted, not a section of the law.”.");
  });
});

describe("fingerprints and matching", () => {
  const sentence = (n: number) =>
    `The Administrator of agency ${n} shall establish a grant program numbered ${n} to assist eligible entities in region ${n} with planning, construction and maintenance of facility ${n}, and shall report to Congress on program ${n} every year.`;
  const text = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => sentence(from + i)).join(" ");
  // Every word run is fingerprinted here so that short test texts have enough of them.
  const prints = (t: string) => fingerprints(t, 6, 1);

  it("is the same for the same words, whatever the capitals and punctuation", () => {
    expect(fingerprints("The Secretary shall, not later than 30 days after enactment, report.", 6, 1)).toEqual(
      fingerprints("the secretary shall not later than 30 days after enactment — REPORT", 6, 1),
    );
    expect(fingerprints("too short", 6, 1)).toEqual([]);
  });

  it("finds the bill a provision's wording appears in", () => {
    const index = new FingerprintIndex();
    const a = index.add(prints(text(0, 10)));
    index.add(prints(text(100, 110)));
    index.add(prints(text(200, 210)));
    const found = index.match(prints(text(2, 6)));
    expect(found.map((m) => m.doc)).toEqual([a]);
    expect(found[0].ofProvision).toBeGreaterThan(0.95);
    expect(found[0].ofBill).toBeLessThan(0.6);
  });

  it("finds a short bill folded into a longer provision", () => {
    const index = new FingerprintIndex();
    index.add(prints(text(100, 110)));
    const small = index.add(prints(text(3, 5)));
    const found = index.match(prints(text(0, 12)));
    expect(found.map((m) => m.doc)).toEqual([small]);
    expect(found[0].ofBill).toBeGreaterThan(0.95);
  });

  it("reports nothing for unrelated text or text too short to judge", () => {
    const index = new FingerprintIndex();
    index.add(prints(text(0, 10)));
    expect(index.match(prints(text(500, 505)))).toEqual([]);
    expect(index.match(prints("The Administrator of agency 1 shall establish a grant"))).toEqual([]);
  });

  it("ignores stock phrases that appear in many bills", () => {
    const stock = "Section 101 of the Example Act is amended by striking the period at the end and inserting a semicolon, and by adding at the end the following new subparagraph for the purposes of this Act.";
    const index = new FingerprintIndex();
    for (let i = 0; i < 5; i++) index.add(prints(`${stock} ${text(i * 20, i * 20 + 3)}`));
    index.seal(3);
    expect(index.match(prints(stock))).toEqual([]);
  });
});
