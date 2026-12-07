/**
 * Compares two versions of a bill, provision by provision, and marks what was
 * added, removed and reworded. Pure functions: the pages and the tests both
 * call them with lines already loaded.
 */
import { diffArrays, diffWordsWithSpace } from "diff";

/** One provision of a bill: its words, and how deeply it is nested. */
export interface Line {
  depth: number;
  text: string;
  /** Set on the line that opens a section ("s"), a title or division ("h"), or an appropriations account ("a"). */
  kind?: "s" | "h" | "a";
}

/** Lines as stored in the database: one per row, written as "{depth}{kind}\t{text}". */
export function encodeLines(lines: Line[]): string {
  return lines.map((l) => `${l.depth}${l.kind ?? ""}\t${l.text.replace(/[\t\n]/g, " ")}`).join("\n");
}

export function decodeLines(body: string): Line[] {
  if (!body) return [];
  return body.split("\n").map((row) => {
    const tab = row.indexOf("\t");
    const line: Line = { depth: parseInt(row, 10) || 0, text: row.slice(tab + 1) };
    const kind = row[tab - 1];
    if (kind === "s" || kind === "h" || kind === "a") line.kind = kind;
    return line;
  });
}

/** A run of words inside a reworded provision: kept (0), removed (-1) or added (1). */
export interface Part {
  op: -1 | 0 | 1;
  text: string;
}

export type Row =
  | { kind: "same" | "add" | "del"; depth: number; text: string }
  | { kind: "change"; depth: number; parts: Part[] }
  /** A stretch of provisions that are the same in both versions and are left out. */
  | { kind: "gap"; count: number };

export interface Redline {
  rows: Row[];
  added: number;
  removed: number;
  changed: number;
  unchanged: number;
  /** True when the comparison was cut off at `maxRows`. */
  truncated: boolean;
}

export interface RedlineOptions {
  /** Unchanged provisions shown either side of a change. */
  context?: number;
  maxRows?: number;
  /** Give up after this long and return null. */
  timeoutMs?: number;
}

/** GovInfo's stage code from a text file's address: ".../BILLS-119hr1enr.xml" gives "enr". */
export function versionCode(url: string | null | undefined): string | null {
  const m = /\/BILLS-\d+[a-z]+\d+([a-z]+)\.[a-z]+$/i.exec(url ?? "");
  return m ? m[1].toLowerCase() : null;
}

/**
 * Text versions in the order they were published. The enrolled bill, the
 * final text both chambers passed, carries no date and always comes last.
 */
export function orderVersions<T extends { date: Date | null }>(versions: T[]): T[] {
  const at = (v: T) => v.date?.getTime() ?? Infinity;
  return [...versions].sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1));
}

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9$%]+/g) ?? []);

/** Share of words two provisions have in common, from 0 to 1. */
function likeness(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return (2 * common) / (a.size + b.size);
}

function wordParts(before: string, after: string): Part[] {
  const parts: Part[] = [];
  for (const c of diffWordsWithSpace(before, after, { ignoreCase: true })) {
    const op = c.added ? 1 : c.removed ? -1 : 0;
    const last = parts[parts.length - 1];
    if (last && last.op === op) last.text += c.value;
    else parts.push({ op, text: c.value });
  }
  return parts;
}

type Step = Exclude<Row, { kind: "gap" }>;

const step = (kind: "same" | "add" | "del", line: Line): Step => ({ kind, depth: line.depth, text: line.text });

/**
 * Where provisions were removed and others put in their place, pairs each
 * removed one with the first added one that shares most of its words, so the
 * pair can be shown as one reworded provision.
 */
function pairUp(removed: Line[], added: Line[]): Step[] {
  const out: Step[] = [];
  if (!removed.length || !added.length || removed.length * added.length > 200_000) {
    for (const l of removed) out.push(step("del", l));
    for (const l of added) out.push(step("add", l));
    return out;
  }
  const addedWords = added.map((l) => words(l.text));
  let next = 0;
  for (const line of removed) {
    const mine = words(line.text);
    let match = -1;
    for (let k = next; k < added.length; k++) {
      if (likeness(mine, addedWords[k]) >= 0.6) {
        match = k;
        break;
      }
    }
    if (match < 0) {
      out.push(step("del", line));
      continue;
    }
    for (let k = next; k < match; k++) out.push(step("add", added[k]));
    out.push({ kind: "change", depth: added[match].depth, parts: wordParts(line.text, added[match].text) });
    next = match + 1;
  }
  for (let k = next; k < added.length; k++) out.push(step("add", added[k]));
  return out;
}

const isHeading = (text: string) => /^“?(Sec\. |(Title|Division|Subtitle|Part|Subpart|Chapter|Subchapter) [0-9A-Z]+—)/i.test(text);

/**
 * What two provisions are matched on: their letters and digits only. The two
 * file formats bills are published in differ in capitals, dashes and quotation
 * marks, so those alone never count as a change.
 */
const matchKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Compares two versions. Returns null when they differ so much that a
 * provision-by-provision comparison could not be made in the time allowed.
 */
export function redline(before: Line[], after: Line[], opts: RedlineOptions = {}): Redline | null {
  const { context = 2, maxRows = 2500, timeoutMs = 8000 } = opts;
  const ids = new Map<string, number>();
  const idOf = (l: Line) => {
    const key = matchKey(l.text);
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    return id;
  };
  const changes = diffArrays(before.map(idOf), after.map(idOf), { timeout: timeoutMs });
  if (!changes) return null;

  const steps: Step[] = [];
  let i = 0;
  let j = 0;
  for (let c = 0; c < changes.length; c++) {
    const change = changes[c];
    if (!change.added && !change.removed) {
      for (let k = 0; k < change.count; k++) steps.push(step("same", after[j + k]));
      i += change.count;
      j += change.count;
      continue;
    }
    let removed: Line[] = [];
    let added: Line[] = [];
    // A removal and the addition next to it are one edit, whichever comes first.
    for (; c < changes.length && (changes[c].added || changes[c].removed); c++) {
      if (changes[c].removed) {
        removed = removed.concat(before.slice(i, i + changes[c].count));
        i += changes[c].count;
      } else {
        added = added.concat(after.slice(j, j + changes[c].count));
        j += changes[c].count;
      }
    }
    c--;
    steps.push(...pairUp(removed, added));
  }

  const result: Redline = { rows: [], added: 0, removed: 0, changed: 0, unchanged: 0, truncated: false };
  for (const s of steps) {
    if (s.kind === "add") result.added++;
    else if (s.kind === "del") result.removed++;
    else if (s.kind === "change") result.changed++;
    else result.unchanged++;
  }

  // Keep unchanged provisions only next to a change, plus the heading each change sits under.
  const keep = new Uint8Array(steps.length);
  let heading = -1;
  for (let k = 0; k < steps.length; k++) {
    const s = steps[k];
    if (s.kind === "same") {
      if (isHeading(s.text)) heading = k;
      continue;
    }
    if (heading >= 0) keep[heading] = 1;
    for (let n = Math.max(0, k - context); n <= Math.min(steps.length - 1, k + context); n++) keep[n] = 1;
  }
  let gap = 0;
  for (let k = 0; k < steps.length; k++) {
    if (!keep[k]) {
      gap++;
      continue;
    }
    if (result.rows.length >= maxRows) {
      result.truncated = true;
      gap = 0;
      break;
    }
    if (gap) result.rows.push({ kind: "gap", count: gap });
    gap = 0;
    result.rows.push(steps[k]);
  }
  if (gap) result.rows.push({ kind: "gap", count: gap });
  return result;
}

/** True when an amendment's last recorded action says the chamber agreed to it. */
export function amendmentAgreed(latestActionText: string | null | undefined): boolean {
  const t = (latestActionText ?? "").toLowerCase();
  return /\bagreed to\b/.test(t) && !/\bnot agreed to\b|\bfailed\b|\bnot having achieved\b/.test(t);
}

/** The public page for an amendment on Congress.gov, when its type is one that has a page. */
export function amendmentUrl(a: { id: string; type: string; number: number }): string | null {
  const chamber = a.type === "hamdt" ? "house" : a.type === "samdt" ? "senate" : null;
  const congress = Number(a.id.split("-")[0]);
  if (!chamber || !Number.isInteger(congress)) return null;
  const suffix = ["th", "st", "nd", "rd"][congress % 100 >= 11 && congress % 100 <= 13 ? 0 : congress % 10] ?? "th";
  return `https://www.congress.gov/amendment/${congress}${suffix}-congress/${chamber}-amendment/${a.number}`;
}
