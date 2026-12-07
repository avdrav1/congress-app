import type { Line } from "../../lib/redline";
import { billText } from "./billtext";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Elements that each hold one provision and nest inside one another. */
const LEVELS = new Set([
  "division", "title", "subtitle", "part", "subpart", "chapter", "subchapter", "section", "subsection", "paragraph",
  "subparagraph", "clause", "subclause", "item", "subitem", "quoted-block", "whereas", "amendment-block",
  // The newer format (USLM), used for bills enrolled since 2026, spells some of these differently.
  "quotedcontent", "level", "appropriations", "appropriations-major", "appropriations-intermediate", "appropriations-small",
]);
/** What a provision is, when it is one the omnibus explorer splits a law on. */
function kindOf(name: string): Line["kind"] {
  if (name === "section") return "s";
  if (name.startsWith("appropriations")) return "a";
  return NAMED[name] ? "h" : undefined;
}
/** Elements that start a new line without going a level deeper. */
const BREAKS = new Set([
  "legis-body", "resolution-body", "preamble", "continuation-text", "tr", "row", "p", "li", "br", "toc-entry",
  "amendment", "amendment-instruction", "official-title", "main", "continuation",
]);
/** Larger groupings, whose number is printed after their name: "Title I—Nutrition". */
const NAMED: Record<string, string> = {
  division: "Division", title: "Title", subtitle: "Subtitle", part: "Part", subpart: "Subpart", chapter: "Chapter",
  subchapter: "Subchapter",
};
/** Front matter and repeats of text that is printed elsewhere in the file. */
const SKIPPED = new Set([
  "metadata", "form", "toc", "endorsement", "attestation", "head", "style", "script",
  "meta", "preface", "longtitle", "enactingformula", "resolvingclause", "signatures", "page",
]);

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

/**
 * Turns a bill's XML from GovInfo into its provisions in reading order, one
 * per line, each with how deeply it is nested. A line reads the way the
 * printed bill does: "(a) In general.—The Secretary shall…".
 *
 * Reported bills print the text a committee struck next to the text it added.
 * Only the text that stands is kept, so each version reads as it would if
 * passed as it is.
 */
export function billProvisions(source: string): Line[] {
  const xml = source.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[\s\S]*?>|\u00ad/g, "");
  // The newer format writes numbers, headings and quotation marks out in full; the older one leaves them to be added.
  const uslm = /xmlns="http:\/\/schemas\.gpo\.gov\/xml\/uslm"/.test(xml.slice(0, 2000));
  const lines: Line[] = [];
  const stack: string[] = [];
  let depth = 0;
  let skipFrom = -1;
  let current = "";
  /** Set after a header closes, so the text that follows is joined with ".—". */
  let afterHeader = false;
  /** Set after the number of a title or division, whose heading is joined with a dash. */
  let afterName = false;
  /** A quoted block opens with a quotation mark on its first line and closes with one on its last. */
  let openQuote = false;
  /** One entry per quoted block being read: whether its closing mark has been written yet. */
  const quoteClosed: boolean[] = [];
  /** How many quoted blocks deep the reader is: a section quoted from another law is not a section of this one. */
  let quoted = 0;
  let pendingKind: Line["kind"];

  const flush = () => {
    const text = decode(current)
      .replace(/\s+/g, " ")
      .replace(/ ([.,;:)”])/g, "$1")
      .replace(/([(“]) /g, "$1")
      .replace(/^(“?)SEC(?:TION|\.) (?=\d)/, "$1Sec. ")
      .trim();
    current = "";
    afterHeader = false;
    afterName = false;
    if (!text) return;
    const last = lines[lines.length - 1];
    // What follows a quoted block is often only its closing punctuation: keep it with the block.
    if (last && text.length <= 8 && /^[”"'.;,: ]*(and|or)?$/.test(text)) {
      last.text += /^[a-z]/.test(text) ? ` ${text}` : text;
      return;
    }
    const line: Line = { depth: Math.min(Math.max(depth - 1, 0), 9), text: openQuote ? `“${text}` : text };
    if (pendingKind) line.kind = pendingKind;
    pendingKind = undefined;
    lines.push(line);
    openQuote = false;
  };
  const add = (text: string) => {
    if (!text.trim()) {
      if (current && !current.endsWith(" ")) current += " ";
      return;
    }
    if (afterHeader) {
      current = `${current.trimEnd()}.—`;
      afterHeader = false;
      text = text.trimStart();
    }
    current += text;
  };

  const token = /<(\/?)(?:[A-Za-z][\w.-]*:)?([A-Za-z][\w.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  let sawElement = false;
  for (let m = token.exec(xml); m; m = token.exec(xml)) {
    if (m[5] !== undefined) {
      if (skipFrom < 0) add(m[5]);
      continue;
    }
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    const selfClosing = m[4] === "/";
    if (closing) {
      const at = stack.lastIndexOf(name);
      if (at < 0) continue;
      stack.length = at;
      if (skipFrom >= 0) {
        if (stack.length <= skipFrom) skipFrom = -1;
        continue;
      }
      if (LEVELS.has(name)) {
        flush();
        depth--;
        if (name === "quoted-block" || name === "quotedcontent") quoted--;
        if (name === "quoted-block" && !uslm) {
          const closed = quoteClosed.pop();
          if (openQuote) openQuote = false;
          else if (!closed && lines.length) lines[lines.length - 1].text += "”";
        }
      } else if (BREAKS.has(name)) {
        flush();
      } else if (name === "header") {
        afterHeader = true;
      } else if (name === "heading" && uslm) {
        // Headings arrive with their own full stop or dash; drop it so both formats join the same way.
        current = current.trimEnd().replace(/(\.—|\.|—)$/, "");
        if (!NAMED[stack[stack.length - 1]]) afterHeader = true;
      } else if (name === "enum") {
        if (NAMED[stack[stack.length - 1]]) afterName = true;
        else current += " ";
      } else if (name === "quote" || (name === "term" && !uslm)) {
        current += "”";
      }
      continue;
    }
    if (skipFrom >= 0) {
      if (!selfClosing) stack.push(name);
      continue;
    }
    if (SKIPPED.has(name) || /\bchanged\s*=\s*["']deleted["']/.test(m[3])) {
      if (!selfClosing) {
        skipFrom = stack.length;
        stack.push(name);
      }
      continue;
    }
    if (LEVELS.has(name)) {
      sawElement = true;
      flush();
      if (!selfClosing) depth++;
      if ((name === "quoted-block" || name === "quotedcontent") && !selfClosing) quoted++;
      pendingKind = quoted ? undefined : kindOf(name);
      if (name === "quoted-block" && !selfClosing && !uslm) {
        openQuote = true;
        quoteClosed.push(false);
      }
    } else if (BREAKS.has(name)) {
      flush();
    } else if (name === "after-quoted-block" && !uslm && quoteClosed.length) {
      // The closing mark goes before whatever punctuation follows the block.
      flush();
      if (!openQuote && !quoteClosed[quoteClosed.length - 1] && lines.length) lines[lines.length - 1].text += "”";
      quoteClosed[quoteClosed.length - 1] = true;
    } else if (name === "enum" && stack[stack.length - 1] === "section") {
      add("Sec. ");
    } else if (name === "enum" && NAMED[stack[stack.length - 1]]) {
      add(`${NAMED[stack[stack.length - 1]]} `);
    } else if (name === "quote" || (name === "term" && !uslm)) {
      add("“");
    } else if (name === "header" && afterName) {
      current = `${current.trimEnd()}—`;
      afterName = false;
    } else if (name === "heading" && uslm && NAMED[stack[stack.length - 1]] && current.trim() && !/—\s*$/.test(current)) {
      current = `${current.trimEnd()}—`;
    } else if (name === "td" || name === "th" || name === "entry") {
      if (current && !current.endsWith(" ")) current += " ";
    } else if (name === "header" || name === "text" || name === "content" || name === "chapeau") {
      if (current && !current.endsWith(" ") && !afterHeader) current += " ";
    }
    if (!selfClosing) stack.push(name);
  }
  flush();

  // Older files are plain text wrapped in HTML, with no structure to read.
  if (!sawElement || lines.length === 0) {
    return billText(source)
      .split("\n")
      .filter((t) => t.trim())
      .map((text) => ({ depth: 0, text: text.trim() }));
  }
  return lines;
}
