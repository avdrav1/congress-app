import { describe, expect, it } from "vitest";
import { billText, billTextParts } from "../src/ingest/parsers/billtext";

const section = (n: number) => `<section><enum>${n}.</enum><text>${"word ".repeat(40)}</text></section>`;
const division = (name: string, sections: number) =>
  `<division><enum>${name}</enum><header>Division ${name}</header>${Array.from({ length: sections }, (_, i) => section(i)).join("")}</division>`;

describe("billTextParts", () => {
  it("returns a text that fits as one part", () => {
    const source = `<bill>${division("A", 2)}</bill>`;
    expect(billTextParts(source, 1_000_000)).toEqual([billText(source)]);
  });

  it("cuts where a division begins and leaves nothing out", () => {
    const source = `<bill>${division("A", 10)}${division("B", 10)}${division("C", 10)}</bill>`;
    const whole = billText(source);
    const parts = billTextParts(source, Math.ceil(whole.length / 3) + 50);
    expect(parts).toHaveLength(3);
    expect(parts.map((p) => p.split("\n")[1])).toEqual(["Division A", "Division B", "Division C"]);
    expect(parts.join("\n").replace(/\s+/g, " ")).toBe(whole.replace(/\s+/g, " "));
  });

  it("cuts an unstructured text at line ends", () => {
    const source = `<pre>${Array.from({ length: 50 }, (_, i) => `line ${i} of the old kind of text`).join("\n")}</pre>`;
    const whole = billText(source);
    const parts = billTextParts(source, Math.ceil(whole.length / 2));
    expect(parts.length).toBe(2);
    expect(parts.join("\n")).toBe(whole);
    for (const p of parts) expect(p.endsWith("text")).toBe(true);
  });
});
