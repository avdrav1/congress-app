/**
 * Which of a state bill's documents is the bill.
 *
 * Open States keeps the words of one document per bill, and in some states
 * that document is an amendment: a page or two of changes, not the bill. These
 * helpers tell the two apart by the label the state gave each document, and
 * pick the newest full version from the list a state publishes.
 */

export interface VersionLink {
  url: string;
  mediaType: string;
}

export interface BillVersion {
  /** The state's label: "Enrolled", "Senate Amendment 2", "Printer's No. PN1131". */
  note: string;
  /** "2026-03-14", or "" where the state gave none. */
  date: string;
  links: VersionLink[];
}

/** Wisconsin's "substitute amendment" replaces the whole bill; North Dakota's "engrossment with Senate amendments" and Montana's "amendments in context" are the bill with changes worked in. */
const WHOLE_BILL_DESPITE_NAME = /substitute amendment|engross\w* with|amendments?-in-context/i;

const AMENDMENT = [
  /\bamendments?\b/i,
  /\bamend\b/i, // Georgia: "Sen Floor Amend 1"
  /\bmotion\b/i, // Alabama: "Motion to Adopt - Adopted Roll Call 1126"
  /\bbureau note\b/i, // Louisiana
  /^[HS]A \d+ to\b/i, // Delaware: "SA 2 to HB 190"
  /\bSCSFA\b/, // Georgia
  /\b(AM|FA|ER)\d+\b/, // Nebraska: "von Gillern AM3035"
];

/** True when a document's label says it is an amendment to the bill, not the bill. */
export function isAmendmentNote(note: string | null | undefined): boolean {
  if (!note) return false;
  if (WHOLE_BILL_DESPITE_NAME.test(note)) return false;
  return AMENDMENT.some((re) => re.test(note));
}

/** Documents filed with a bill that are neither the bill nor an amendment. */
const OTHER_DOCUMENT = /summary|fiscal|roll call|voice vote|minority report|conference committee|\bnote\b|excerpt|veto|analysis|digest|statement|testimony|recommendation|proposed|\bdraft\b/i;

const ORDINALS = ["first", "second", "third", "fourth", "fifth"];

/** How far along a full version is; higher is later. Null for a document that is not a full version. */
export function versionRank(note: string): number | null {
  if (isAmendmentNote(note) || OTHER_DOCUMENT.test(note)) return null;
  const n = note.toLowerCase();
  let tier = 2; // introduced, original, "Bill Text", "HB 1006", a printer's number
  if (/\bact\b|enacted|slip law|chaptered|session law/.test(n)) tier = 7;
  else if (/enroll|passed by both|final reading|final version/.test(n)) tier = 6;
  else if (/engross|as passed|passed the|passed by/.test(n)) tier = 5;
  else if (/substitute|\bsub\b|amended|current version|floor \(/.test(n)) tier = 4;
  let within = 0;
  // "Re-Reengrossed" is later than "Reengrossed", which is later than "Engrossed".
  const again = n.match(/((?:re-?)+)(?:engross|enroll)/);
  if (again) within += (again[1].match(/re/g) ?? []).length * 10;
  // Oregon: "B-Engrossed" follows "A-Engrossed".
  const letter = n.match(/\b([a-e])-engrossed/);
  if (letter) within += letter[1].charCodeAt(0) - 96;
  // North Dakota: "SECOND ENGROSSMENT".
  const ordinal = ORDINALS.findIndex((o) => n.includes(o));
  if (ordinal >= 0) within += ordinal + 1;
  if (/\(official/.test(n)) within += 0.5;
  // A printer's number or a substitute's number rises with each printing.
  const numbered = n.match(/(?:pn|no\.?|#|version|substitute)\s*(\d+)\s*$/);
  if (numbered) within += Math.min(Number(numbered[1]), 99_999) / 100_000;
  return tier * 100 + within;
}

const MEDIA_ORDER = ["application/pdf", "text/html"];

/** The link to fetch for a version: the PDF when there is one, as every state's PDFs read the same way. */
export function bestLink(links: VersionLink[]): VersionLink | null {
  const usable = links.filter((l) => MEDIA_ORDER.includes(l.mediaType));
  usable.sort((a, b) => MEDIA_ORDER.indexOf(a.mediaType) - MEDIA_ORDER.indexOf(b.mediaType));
  return usable[0] ?? null;
}

/** The newest full version of a bill among the documents a state lists, or null when it lists none that can be read. */
export function pickFullVersion(versions: BillVersion[]): { url: string; note: string } | null {
  let best: { url: string; note: string; rank: number; date: string } | null = null;
  for (const v of versions) {
    const rank = versionRank(v.note);
    const link = bestLink(v.links);
    if (rank === null || !link) continue;
    if (!best || rank > best.rank || (rank === best.rank && v.date > best.date)) best = { url: link.url, note: v.note, rank, date: v.date };
  }
  return best && { url: best.url, note: best.note };
}

/** Tidies text taken from a bill's PDF: drops the line numbers states print in the margin, page numbers and form feeds. */
export function cleanPdfText(raw: string): string {
  const lines = raw
    .replace(/\f/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^\s{0,6}\d{1,3}\s{2,}(?=\S)/, "").trimEnd())
    .filter((l) => !/^\s*(?:\d{1,3}|-\s*\d+\s*-|page \d+(?: of \d+)?)\s*$/i.test(l));
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", sect: "§", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

/** The words of a bill published as a web page. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head|nav|header|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
