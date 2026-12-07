import { XMLParser } from "fast-xml-parser";

/**
 * Shared XML reader. Values stay strings (so "00125" and "00" survive) and the
 * named elements always come back as arrays, even when only one is present.
 */
export function xmlParser(arrayElements: string[]): XMLParser {
  const always = new Set(arrayElements);
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    textNodeName: "#text",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    processEntities: true,
    isArray: (name) => always.has(name),
  });
}

/** Text of a node that may be a string, an object with #text, or missing/empty. */
export function text(node: unknown): string | null {
  if (node == null) return null;
  if (typeof node === "string") return node.trim() || null;
  if (typeof node === "number") return String(node);
  if (typeof node === "object" && "#text" in (node as Record<string, unknown>)) {
    return text((node as Record<string, unknown>)["#text"]);
  }
  return null;
}

export function int(node: unknown): number | null {
  const t = text(node);
  if (t == null) return null;
  const n = Number.parseInt(t, 10);
  return Number.isNaN(n) ? null : n;
}

/** Items of a `<list><item/>...</list>` wrapper, tolerating a missing or empty list. */
export function items<T = Record<string, unknown>>(list: unknown, name = "item"): T[] {
  if (list == null || typeof list !== "object") return [];
  const v = (list as Record<string, unknown>)[name];
  if (v == null) return [];
  return (Array.isArray(v) ? v : [v]) as T[];
}

export type VoteCastName = "YEA" | "NAY" | "PRESENT" | "NOT_VOTING" | "OTHER";

/** Maps the many ways the chambers record a position onto one small set. */
export function normaliseCast(raw: string): VoteCastName {
  const v = raw.trim().toLowerCase();
  if (v === "yea" || v === "aye") return "YEA";
  if (v === "nay" || v === "no") return "NAY";
  if (v === "not voting") return "NOT_VOTING";
  if (v.startsWith("present")) return "PRESENT";
  return "OTHER";
}
