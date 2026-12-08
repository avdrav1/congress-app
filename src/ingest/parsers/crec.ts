/**
 * The Congressional Record from GovInfo: the list of daily issues, the
 * metadata for one day, and the words of one debate. Pure functions.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

/** The days the Record was published in a year, from GovInfo's sitemap: "2026-01-12". */
export function parseCrecSitemap(xml: string): string[] {
  const days = new Set<string>();
  for (const m of xml.matchAll(/<loc>[^<]*\/CREC-(\d{4}-\d{2}-\d{2})<\/loc>/g)) days.add(m[1]);
  return [...days].sort();
}

export interface CrecSpeaker {
  bioguideId: string;
  /** The name as printed before each of their turns: "Mr. SMITH of Missouri". */
  printed: string;
}

export interface CrecBill {
  congress: number;
  /** Lower-case bill type as used in bill ids: "hr", "sjres". */
  type: string;
  number: number;
}

/** One part of a day's Record: a debate, a statement or a list. */
export interface CrecPart {
  /** "CREC-2026-01-12-pt1-PgH642". */
  id: string;
  title: string;
  /** HOUSE, SENATE, EXTENSIONS or DAILYDIGEST. */
  section: string;
  /** "172 Cong. Rec. H642". */
  citation: string | null;
  /** The bills named in the part's heading or opening paragraph: what it is about. */
  bills: CrecBill[];
  speakers: CrecSpeaker[];
}

/** Reads the metadata GovInfo publishes for one day of the Record. */
export function parseCrecDay(xml: string): CrecPart[] {
  const parts: CrecPart[] = [];
  for (const chunk of xml.split(/(?=<relatedItem type="constituent")/).slice(1)) {
    const id = /^<relatedItem type="constituent" ID="id-([^"]+)"/.exec(chunk)?.[1];
    if (!id) continue;
    const bills = new Map<string, CrecBill>();
    for (const m of chunk.matchAll(/<bill\s([^>]*)>/g)) {
      const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(m[1])?.[1] ?? "";
      if (!/^(HEADERLINE|FIRSTPARAGRAPH|TITLE)$/.test(attr("context"))) continue;
      const bill = { congress: Number(attr("congress")), type: attr("type").toLowerCase(), number: Number(attr("number")) };
      if (bill.congress && bill.type && bill.number) bills.set(`${bill.congress}-${bill.type}-${bill.number}`, bill);
    }
    const speakers = new Map<string, CrecSpeaker>();
    for (const m of chunk.matchAll(/<congMember\s([^>]*)>([\s\S]*?)<\/congMember>/g)) {
      if (!/\brole="SPEAKING"/.test(m[1])) continue;
      const bioguideId = /\bbioGuideId="([^"]+)"/.exec(m[1])?.[1];
      const printed = /<name type="parsed">([^<]+)<\/name>/.exec(m[2])?.[1];
      if (bioguideId && printed) speakers.set(bioguideId, { bioguideId, printed: decode(printed).replace(/\s+/g, " ").trim() });
    }
    parts.push({
      id,
      title: decode(/<title>([^<]*)<\/title>/.exec(chunk)?.[1] ?? "").replace(/\s+/g, " ").trim(),
      section: /<granuleClass>([^<]+)<\/granuleClass>/.exec(chunk)?.[1] ?? "",
      citation: /<identifier type="congressional record citation">([^<]+)<\/identifier>/.exec(chunk)?.[1]?.trim() ?? null,
      bills: [...bills.values()],
      speakers: [...speakers.values()],
    });
  }
  return parts;
}

/** What one member said in one part of the Record: each time they took the floor, as paragraphs. */
export interface CrecTurns {
  bioguideId: string;
  turns: string[][];
}

/** A turn shorter than this is usually procedure: yielding time, asking consent. */
export const MIN_TURN_WORDS = 75;
const EXCERPT_ENOUGH = 60;
const EXCERPT_MOST = 130;

/** Someone else taking the floor: another member, or whoever is presiding. */
const OTHER_SPEAKER =
  /^(?:(?:(?:Mr|Ms|Mrs|Dr)\.|Miss) (?=[A-Za-z'’ -]*[A-Z]{2})[A-Za-z'’-]+(?: [A-Z][A-Za-z'’-]+)*(?: of [A-Z][A-Za-z ]+?)?\. |The (?:Acting |ACTING )?[A-Z]{3,}[^.]{0,40}\. )/;
/** The Record's own account of what happened, which is nobody's remarks. */
const NARRATIVE =
  /^(?:The (?:question was|[Cc]lerk |yeas and nays|result of the vote|vote was taken|text of the|bill was (?:ordered|read|passed)|legislative clerk|senior assistant|assistant (?:bill|legislative)|bill clerk|previous question was|motion (?:was|to reconsider)|title (?:was|of the)|(?:amendment|resolution|joint resolution|concurrent resolution|nomination) was|message )|There (?:was|being) no objection|A (?:motion to reconsider|recorded vote)|So \(|So the (?:bill|motion|resolution|amendment|joint|nomination|conference)|Accordingly )/;
/** Words that end in a full stop without ending a sentence. */
const ABBREVIATION = /(?:^|[\s(“])(?:Mr|Ms|Mrs|Dr|St|No|Nos|Sen|Rep|Gen|Gov|Lt|Col|Jr|Sr|vs|Inc|Co|Corp|[A-Z]|H\.R|H\.J|S\.J|H\.Con|S\.Con|H|U\.S|D\.C|a\.m|p\.m)\.”?$/;

const countWords = (text: string) => (text.match(/\S+/g) ?? []).length;

function sentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?]”? (?=[A-Z“])/g)) {
    const end = m.index + m[0].length - 1;
    if (ABBREVIATION.test(text.slice(from, end))) continue;
    out.push(text.slice(from, end));
    from = end + 1;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** The opening of a turn: whole sentences up to about a hundred words, without the yielding of time that often comes first. */
export function excerptOf(turn: string): string {
  const all = sentences(turn);
  while (all.length > 1 && countWords(all[0]) <= 30 && /\bI (?:yield|reserve)\b|\bI ask unanimous consent\b/.test(all[0])) all.shift();
  const kept: string[] = [];
  let words = 0;
  for (const s of all) {
    const n = countWords(s);
    if (kept.length && words + n > EXCERPT_MOST) break;
    kept.push(s);
    words += n;
    if (words >= EXCERPT_ENOUGH) break;
  }
  const text = kept.join(" ");
  if (words <= EXCERPT_MOST) return text;
  return `${text.split(/\s+/).slice(0, EXCERPT_MOST).join(" ")}…`;
}

/**
 * Finds what each named member said in one part of the Record. The text is
 * printed as paragraphs indented two spaces; a turn opens with the speaker's
 * name in capitals. Material a member had printed (a bill, a letter, an
 * article) is indented further and is left out: it is not their own words.
 */
export function parseTurns(html: string, speakers: CrecSpeaker[]): CrecTurns[] {
  const body = /<pre>([\s\S]*?)<\/pre>/i.exec(html)?.[1] ?? html;
  const lines = decode(body.replace(/<[^>]+>/g, "")).split(/\r?\n/);
  const paragraphs: string[] = [];
  let open = false;
  for (const line of lines) {
    if (!line.trim() || /^\s*(\[\[Page [^\]]+\]\]|\{time\}.*|_{5,})\s*$/.test(line)) continue;
    const indent = /^ */.exec(line)![0].length;
    if (indent === 2) {
      paragraphs.push(line.trim());
      open = true;
    } else if (indent === 0 && open) {
      paragraphs[paragraphs.length - 1] += ` ${line.trim()}`;
    } else {
      open = false;
    }
  }

  const byName = [...speakers].sort((a, b) => b.printed.length - a.printed.length);
  const turns = new Map<string, string[][]>();
  /** The turn being read, or null while someone else has the floor. */
  let current: string[] | null = null;
  for (const raw of paragraphs) {
    const p = raw.replace(/\s+/g, " ").replace(/``/g, "“").replace(/''/g, "”");
    const speaker = byName.find((s) => p.startsWith(`${s.printed}. `));
    if (speaker) {
      current = [p.slice(speaker.printed.length + 2)];
      const list = turns.get(speaker.bioguideId) ?? [];
      turns.set(speaker.bioguideId, list);
      list.push(current);
    } else if (OTHER_SPEAKER.test(p) || NARRATIVE.test(p)) {
      current = null;
    } else if (/^\(.*\)$/.test(p)) {
      // "(Mr. X asked and was given permission to revise and extend his remarks.)"
    } else if (current) {
      current.push(p);
    }
  }
  return [...turns].map(([bioguideId, list]) => ({ bioguideId, turns: list }));
}

/** How a bill is written in debate: "H.R. 6504", "S. 269", "H.J. Res. 84". */
const WRITTEN: Record<string, string> = {
  hr: "H\\.\\s?R\\.", s: "S\\.", hjres: "H\\.\\s?J\\.\\s?Res\\.", sjres: "S\\.\\s?J\\.\\s?Res\\.",
  hconres: "H\\.\\s?Con\\.\\s?Res\\.", sconres: "S\\.\\s?Con\\.\\s?Res\\.", hres: "H\\.\\s?Res\\.", sres: "S\\.\\s?Res\\.",
};

/** A test for whether a paragraph names a bill, by its number or by a title of a few words or more. */
export function billNamer(bill: { type: string; number: number; title?: string | null }): (text: string) => boolean {
  const number = WRITTEN[bill.type] ? new RegExp(`(?<![A-Za-z.])${WRITTEN[bill.type]}\\s?${bill.number}(?!\\d)`) : null;
  const title = (bill.title ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const useTitle = title.length <= 120 && title.split(" ").length >= 3;
  return (text) => (number?.test(text) ?? false) || (useTitle && text.toLowerCase().includes(title));
}

export interface CrecRemark {
  /** Words in the turn the excerpt opens. */
  words: number;
  excerpt: string;
}

/** A paragraph that is a motion or a request, however long: not remarks on the bill. */
const PROCEDURE = /^(?:(?:Mr\.|Madam|Mrs\.|Ms\.) (?:President|Speaker|Chair\w*), )?(?:I (?:ask unanimous consent|move|now move|send|suggest the absence|call up|demand|object|reserve|yield)\b|pursuant to\b|by direction of\b)/i;

/**
 * A member's remarks from their turns: the opening of the first turn that is
 * long enough to be more than procedure. With `names`, only a turn that names
 * the bill counts, and the excerpt opens at the paragraph that names it.
 * Motions and requests for consent are passed over either way.
 */
export function remarkFrom(turns: string[][], names?: (text: string) => boolean): CrecRemark | null {
  for (const turn of turns) {
    const from = turn.findIndex((p) => !PROCEDURE.test(p) && (!names || names(p)));
    if (from < 0) continue;
    const text = turn.slice(from).join(" ");
    if (countWords(text) < MIN_TURN_WORDS) continue;
    return { words: countWords(turn.join(" ")), excerpt: excerptOf(text) };
  }
  return null;
}
