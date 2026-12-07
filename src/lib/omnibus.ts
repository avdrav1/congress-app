/**
 * The omnibus explorer's building blocks: splitting a large law into the
 * provisions a reader would look for (sections and appropriations accounts),
 * and finding bills that share most of a provision's wording.
 */
import type { Line } from "./redline";

/** A law is shown in the explorer when its final text has at least this many lines. */
export const OMNIBUS_MIN_LINES = 1000;
/** Bills longer than this are packages themselves, not the single-subject bills the explorer looks for. */
export const STANDALONE_MAX_LINES = 1500;

export interface ProvisionDraft {
  /** Position within the law, from 0. */
  seq: number;
  kind: "s" | "a";
  /** The divisions and titles it sits under, outermost first. */
  path: string[];
  heading: string;
  /** Its own lines, with depth counted from the provision's first line. */
  lines: Line[];
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** The name of a provision: the part of its first line before the text begins. */
function headingOf(lines: Line[]): string {
  const first = lines[0].text;
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const dash = first.indexOf(".—");
  if (dash > 0) return clip(capital(first.slice(0, dash)), 160);
  // A section with no title of its own ("Sec. 8102.") is named by how it begins.
  if (/^Sec\. [\w–-]+\.$/.test(first) && lines[1]) return `${first} ${clip(lines[1].text, 70)}`;
  return clip(capital(first), 160);
}

/**
 * Splits a law into provisions. Each section, and each account in an
 * appropriations title, is one provision; titles and divisions become the
 * path that says where it sits.
 */
export function splitProvisions(lines: Line[]): ProvisionDraft[] {
  const out: ProvisionDraft[] = [];
  const context: { depth: number; text: string }[] = [];
  let open: { kind: "s" | "a"; depth: number; path: string[]; lines: Line[] } | null = null;

  const setContext = (depth: number, text: string) => {
    while (context.length && context[context.length - 1].depth >= depth) context.pop();
    context.push({ depth, text: clip(text, 140) });
  };
  const close = (next?: Line) => {
    if (!open) return;
    const { kind, depth, path, lines: own } = open;
    open = null;
    // An appropriations heading with nothing under it but more accounts is a grouping, not a provision.
    // Half a level up, so the accounts beside it sit under it and the next title replaces it.
    if (kind === "a" && own.length === 1 && !own[0].text.includes(".—") && next && next.kind === "a") {
      setContext(depth - 0.5, own[0].text);
      return;
    }
    out.push({
      seq: out.length,
      kind,
      path,
      heading: headingOf(own),
      lines: own.map((l) => ({ depth: Math.max(l.depth - depth, 0), text: l.text })),
    });
  };

  for (const line of lines) {
    if (line.kind === "h") {
      close(line);
      setContext(line.depth, line.text);
    } else if (line.kind === "s" || line.kind === "a") {
      close(line);
      while (context.length && context[context.length - 1].depth >= line.depth) context.pop();
      open = { kind: line.kind, depth: line.depth, path: context.map((c) => c.text), lines: [line] };
    } else if (open) {
      open.lines.push(line);
    }
  }
  close();
  return out;
}

const WORDS = /[a-z0-9]+/g;

/** 32-bit FNV-1a. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A text's fingerprint: every run of `size` consecutive words is hashed, and
 * one in `keep` of the hashes is kept (always the same ones, whatever the
 * text), so two texts that share wording share fingerprints.
 */
export function fingerprints(text: string, size = 6, keep = 4): number[] {
  const words = text.toLowerCase().match(WORDS) ?? [];
  const seen = new Set<number>();
  for (let i = 0; i + size <= words.length; i++) {
    const h = hash(words.slice(i, i + size).join(" "));
    if (h % keep === 0) seen.add(h);
  }
  return [...seen];
}

const DOC_BITS = 2 ** 21;

export interface Match {
  doc: number;
  /** Fingerprints the two have in common. */
  shared: number;
  /** Share of the provision's wording found in the bill, 0 to 1. */
  ofProvision: number;
  /** Share of the bill's wording found in the provision, 0 to 1. */
  ofBill: number;
}

/**
 * An index from fingerprint to the documents that contain it. Fingerprints
 * found in many documents are stock legislative phrases ("is amended by
 * striking…") and are left out of every comparison.
 */
export class FingerprintIndex {
  private pairs: number[] = [];
  private sorted: Float64Array | null = null;
  private sizes: number[] = [];
  private common = new Set<number>();

  /** Adds a document and returns its number. */
  add(prints: number[]): number {
    const doc = this.sizes.length;
    if (doc >= DOC_BITS) throw new Error("Too many documents for the fingerprint index");
    this.sizes.push(prints.length);
    for (const p of prints) this.pairs.push(p * DOC_BITS + doc);
    this.sorted = null;
    return doc;
  }

  get size(): number {
    return this.sizes.length;
  }

  /** Sorts the index and sets aside fingerprints found in more than `maxDocs` documents. */
  seal(maxDocs = 60): void {
    this.sorted = Float64Array.from(this.pairs).sort();
    this.pairs = [];
    const s = this.sorted;
    for (let i = 0; i < s.length; ) {
      const print = Math.floor(s[i] / DOC_BITS);
      let j = i;
      while (j < s.length && Math.floor(s[j] / DOC_BITS) === print) j++;
      if (j - i > maxDocs) {
        this.common.add(print);
        for (let k = i; k < j; k++) this.sizes[s[k] % DOC_BITS]--;
      }
      i = j;
    }
  }

  private docsWith(print: number, visit: (doc: number) => void): void {
    const s = this.sorted!;
    const from = print * DOC_BITS;
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (s[mid] < from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < s.length && s[i] < from + DOC_BITS; i++) visit(s[i] - from);
  }

  /**
   * The documents that share the most wording with a text, best first. A
   * document counts when most of the text is found in it, or most of it is
   * found in the text.
   */
  match(prints: number[], opts: { minShared?: number; minShare?: number; take?: number } = {}): Match[] {
    const { minShared = 8, minShare = 0.6, take = 3 } = opts;
    if (!this.sorted) this.seal();
    const useful = prints.filter((p) => !this.common.has(p));
    if (useful.length < minShared) return [];
    const counts = new Map<number, number>();
    for (const p of useful) this.docsWith(p, (doc) => counts.set(doc, (counts.get(doc) ?? 0) + 1));
    const out: Match[] = [];
    for (const [doc, shared] of counts) {
      if (shared < minShared) continue;
      const ofProvision = shared / useful.length;
      const ofBill = this.sizes[doc] > 0 ? Math.min(shared / this.sizes[doc], 1) : 0;
      if (ofProvision >= minShare || ofBill >= minShare) out.push({ doc, shared, ofProvision, ofBill });
    }
    const score = (m: Match) => Math.max(m.ofProvision, m.ofBill);
    return out.sort((a, b) => score(b) - score(a) || b.shared - a.shared || a.doc - b.doc).slice(0, take);
  }
}
