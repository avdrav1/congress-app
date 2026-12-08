/**
 * Committee hearings from GovInfo: the list of published hearings, the
 * metadata for one, and its transcript split into who said what. Pure
 * functions.
 */
import { STATE_NAMES } from "../../lib/format";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

const tidy = (text: string) => decode(text).replace(/\s+/g, " ").trim();

/** The hearings of one Congress listed in a GovInfo sitemap: "CHRG-119hhrg60816". */
export function parseHearingSitemap(xml: string, congress: number): string[] {
  const ids = new Set<string>();
  for (const m of xml.matchAll(new RegExp(`<loc>[^<]*/(CHRG-${congress}[hsj]hrg\\d+)</loc>`, "g"))) ids.add(m[1]);
  return [...ids].sort();
}

export interface RosterMember {
  bioguideId: string;
  /** Family name as the record files it: "McClain Delaney". */
  surname: string;
  /** Two-letter state, when given. */
  state: string | null;
}

export interface HearingRecord {
  id: string;
  title: string;
  heldDate: Date | null;
  /** HOUSE, SENATE or JOINT. */
  chamber: string;
  committeeCode: string | null;
  committeeName: string | null;
  /** Members of the committee when the hearing was printed, whether or not they came. */
  roster: RosterMember[];
  /** Witnesses as the record lists them: name, title and organization in one line. */
  witnesses: string[];
}

export function parseHearingRecord(xml: string): HearingRecord | null {
  const id = /<recordIdentifier[^>]*>(CHRG-[^<]+)<\/recordIdentifier>/.exec(xml)?.[1] ?? /<accessId>(CHRG-[^<]+)<\/accessId>/.exec(xml)?.[1];
  if (!id) return null;
  const held = /<heldDate>(\d{4}-\d{2}-\d{2})<\/heldDate>/.exec(xml)?.[1];
  const committee = /<congCommittee\s([^>]*)>([\s\S]*?)<\/congCommittee>/.exec(xml);
  const roster = new Map<string, RosterMember>();
  for (const m of xml.matchAll(/<congMember\s([^>]*)>([\s\S]*?)<\/congMember>/g)) {
    const bioguideId = /\bbioGuideId="([^"]+)"/.exec(m[1])?.[1];
    const filed = /<name type="authority-lnf">([^<]+)<\/name>/.exec(m[2])?.[1];
    if (!bioguideId || !filed) continue;
    roster.set(bioguideId, { bioguideId, surname: tidy(filed.split(",")[0]), state: /\bstate="([A-Z]{2})"/.exec(m[1])?.[1] ?? null });
  }
  const witnesses = [...xml.matchAll(/<witness>([^<]*)<\/witness>/g)]
    .map((m) => tidy(m[1]).replace(/^Statement of /i, ""))
    .filter((w) => w && !/^accompanied by\b/i.test(w))
    .map((w) => (w.length > 300 ? `${w.slice(0, 299).trimEnd()}…` : w));
  const kind = /<docClass>([A-Z]+)<\/docClass>/.exec(xml)?.[1] ?? "";
  return {
    id,
    title: tidy(/<titleInfo>\s*<title>([^<]*)<\/title>/.exec(xml)?.[1] ?? ""),
    heldDate: held ? new Date(`${held}T00:00:00Z`) : null,
    chamber: kind.startsWith("H") ? "HOUSE" : kind.startsWith("S") ? "SENATE" : "JOINT",
    committeeCode: committee ? (/\bauthorityId="([^"]+)"/.exec(committee[1])?.[1] ?? null) : null,
    committeeName: committee ? tidy(/<name type="authority-standard">([^<]+)<\/name>/.exec(committee[2])?.[1] ?? "") || null : null,
    roster: [...roster.values()],
    witnesses: [...new Set(witnesses)],
  };
}

export interface HearingTurn {
  /** The speaker as the transcript prints them: "Senator Daines", "Mr. Boyse", "The Chairman". */
  speaker: string;
  /** Set when the speaker is, without doubt, one member on the committee's roster. */
  memberId: string | null;
  text: string;
}

export interface Transcript {
  /** Whether the transcript has a line listing the members present. */
  listsPresent: boolean;
  /** Members that line names, where each name matches one member on the roster. */
  present: string[];
  /** Every name on that line as printed, with the state when one is given: "Smith" of "Nebraska". */
  presentNames: { name: string; state?: string }[];
  /** The member who presided, when the transcript names one who is on the roster. */
  presiding: string | null;
  turns: HearingTurn[];
}

/** Titles the transcript puts before a member's name. */
const MEMBER_TITLE = /^(?:Senator|Representative|Chairman|Chairwoman|Chair|Vice Chairman|Vice Chairwoman|Vice Chair|Ranking Member|Delegate|Resident Commissioner)$/;
/** Titles a member or a witness may carry. */
const SHARED_TITLE = /^(?:Mr\.|Mrs\.|Ms\.|Miss|Dr\.)$/;
const TITLES = [
  "Senator", "Representative", "Chairman", "Chairwoman", "Chair", "Vice Chairman", "Vice Chairwoman", "Vice Chair", "Ranking Member", "Delegate",
  "Resident Commissioner", "Mr.", "Mrs.", "Ms.", "Miss", "Dr.", "Secretary", "Deputy Secretary", "Under Secretary", "Assistant Secretary",
  "Administrator", "Director", "Commissioner", "Ambassador", "Governor", "Mayor", "Judge", "Justice", "Attorney General", "Inspector General",
  "General", "Lieutenant General", "Major General", "Brigadier General", "Admiral", "Vice Admiral", "Rear Admiral", "Colonel", "Captain",
  "Commander", "Major", "Lieutenant", "Sergeant", "Sergeant Major", "Master Chief", "Chief", "Sheriff", "Professor", "President", "Reverend",
  "Father", "Rabbi", "Bishop", "Pastor", "Sister", "Chaplain", "Speaker", "Leader", "Comptroller General", "Chancellor", "Dean", "Officer",
];
const NAME = "[A-Z][A-Za-z'’-]+(?: [A-Z][A-Za-z'’-]+){0,2}";
const LABEL = new RegExp(
  `^(?:(${TITLES.map((t) => t.replace(".", "\\.")).join("|")}) (${NAME})(?: of ([A-Z][a-z]+(?: [A-Z][a-z]+)?))?|(The (?:Chairman|Chairwoman|Chair|Clerk|Witness|Reporter)|Voices?|Audience Member|Unidentified Speaker))\\. (?=\\S)`,
);
/** A line of two to four capitalized words and a full stop, checked against the witness list for titles not in the list above. */
const LOOSE_LABEL = new RegExp(`^((?:[A-Z][A-Za-z.'’-]* ){1,3})(${NAME})\\. (?=\\S)`);

/** A name reduced to its letters, for matching: "McClain Delaney" and "MCCLAIN DELANEY" are the same. */
export const foldName = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");
const STATE_BY_NAME = new Map(Object.entries(STATE_NAMES).map(([abbr, name]) => [name.toLowerCase(), abbr]));

/** The one roster member a family name points to, or null when none or several do. */
function onRoster(roster: RosterMember[], name: string, stateName?: string): string | null {
  const key = foldName(name);
  let found = roster.filter((m) => foldName(m.surname) === key);
  if (found.length > 1 && stateName) {
    const state = STATE_BY_NAME.get(stateName.toLowerCase());
    found = found.filter((m) => m.state === state);
  }
  return found.length === 1 ? found[0].bioguideId : null;
}

/** Family names of the witnesses, to tell "Mr. Smith" the witness from a member of the same name. */
function witnessNames(witnesses: string[]): Set<string> {
  const names = new Set<string>();
  for (const w of witnesses) {
    const first = w.split(",")[0].replace(/\b(?:Hon\.|The Honorable|Mr\.|Mrs\.|Ms\.|Dr\.|Jr\.?|Sr\.?|Ph\.?D\.?|Esq\.?|I{2,3}|IV)\b/g, " ").trim();
    const words = first.split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    // "Boyse, Matthew, Senior Fellow" files the family name first; "Dr. Scott Crowder, Vice President" puts it last.
    names.add(foldName(words[words.length - 1]));
    if (words.length === 1 || /^[A-Z][a-z]+$/.test(w.split(",")[1]?.trim() ?? "")) names.add(foldName(first));
  }
  return names;
}

/**
 * Splits a hearing transcript into turns. The transcript prints each
 * paragraph indented four spaces, and opens a turn with the speaker's title
 * and name. Anything set differently (headings, tables, statements and letters
 * printed into the record) closes the turn and is left out, as is everything
 * after the hearing adjourns.
 *
 * A turn is attributed to a member only when its label can mean one member on
 * the committee's roster and no witness shares the name.
 */
export function parseTranscript(html: string, roster: RosterMember[], witnesses: string[] = []): Transcript {
  const body = /<pre>([\s\S]*?)<\/pre>/i.exec(html)?.[1] ?? html;
  const lines = decode(body.replace(/<[^>]+>/g, "")).split(/\r?\n/);

  // Paragraphs in reading order; null marks material set some other way.
  const paragraphs: (string | null)[] = [];
  let open = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    // "[Whereupon, at 4:00 p.m., the hearing was adjourned.]" ends the hearing; a recess does not.
    if (/^\s*\[Whereupon\b/.test(line) && /\badjourned\b/.test(lines.slice(i, i + 4).join(" ").split("]")[0])) break;
    const indent = /^ */.exec(line)![0].length;
    if (indent === 4) {
      paragraphs.push(line.trim());
      open = true;
    } else if (indent === 0 && open) {
      paragraphs[paragraphs.length - 1] += ` ${line.trim()}`;
    } else {
      if (paragraphs[paragraphs.length - 1] !== null) paragraphs.push(null);
      open = false;
    }
  }

  const witnessSet = witnessNames(witnesses);
  const out: Transcript = { listsPresent: false, present: [], presentNames: [], presiding: null, turns: [] };
  let current: HearingTurn | null = null;
  for (const raw of paragraphs) {
    if (raw === null) {
      current = null;
      continue;
    }
    const p = raw.replace(/\s+/g, " ").replace(/``/g, "“").replace(/''/g, "”");

    if (!out.turns.length) {
      const presided = /\bHon\. ([A-Z][^[(,]+?)(?:,| \[| \(| presiding)[^.]*presiding/.exec(p);
      if (presided && !out.presiding) {
        const words = presided[1].replace(/\b(?:Jr\.?|Sr\.?|I{2,3}|IV)$/, "").trim().split(" ");
        for (let n = Math.min(3, words.length); n >= 1 && !out.presiding; n--) out.presiding = onRoster(roster, words.slice(-n).join(" "));
      }
      const here = /^(?:Members )?[Pp]resent: (?:Senators?|Representatives?|Delegates?)[ :]+(.+)$/.exec(p);
      if (here) {
        out.listsPresent = true;
        const names = here[1].replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\.$/, "").split(/,|;|\band\b/);
        for (const printed of names) {
          const name = printed.trim().replace(/ of [A-Z].*$/, "");
          if (!name) continue;
          const state = / of ([A-Z].*)$/.exec(printed.trim())?.[1];
          out.presentNames.push(state ? { name, state } : { name });
          const id = onRoster(roster, name, state);
          if (id && !out.present.includes(id)) out.present.push(id);
        }
        continue;
      }
    }

    const label = LABEL.exec(p);
    const loose = label ? null : LOOSE_LABEL.exec(p);
    if (label) {
      const [whole, title, name, state, role] = label;
      let memberId: string | null = null;
      if (role) {
        if (/^The Chair/.test(role)) memberId = out.presiding;
      } else if (MEMBER_TITLE.test(title) || (SHARED_TITLE.test(title) && !witnessSet.has(foldName(name)))) {
        memberId = onRoster(roster, name, state);
      }
      current = { speaker: whole.slice(0, -2), memberId, text: p.slice(whole.length) };
      out.turns.push(current);
    } else if (loose && witnessSet.has(foldName(loose[2]))) {
      current = { speaker: loose[0].slice(0, -2), memberId: null, text: p.slice(loose[0].length) };
      out.turns.push(current);
    } else if (/^\[.*\]$/.test(p)) {
      // "[The prepared statement of Mr. Boyse follows:]", "[Laughter.]": what follows is not the speaker going on.
      if (/follows|submitted|information|statement|referred to/i.test(p)) current = null;
    } else if (current) {
      current.text += ` ${p}`;
    }
  }
  return out;
}
