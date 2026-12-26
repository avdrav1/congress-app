/** Presentation helpers shared by the pages. Wording is identical for every party and chamber. */

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands", PR: "Puerto Rico",
  VI: "U.S. Virgin Islands",
};

const NON_STATES = new Set(["DC", "AS", "GU", "MP", "PR", "VI"]);

export function stateName(abbr: string | null | undefined): string {
  return (abbr && STATE_NAMES[abbr]) || abbr || "";
}

export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

export function districtLabel(state: string, district: number): string {
  if (district === 0) return `${stateName(state)}, at large`;
  return `${stateName(state)}, ${ordinal(district)} district`;
}

export function roleLabel(m: { chamber: string | null; state: string | null }): string {
  if (m.chamber === "SENATE") return "Senator";
  if (m.state === "PR") return "Resident Commissioner";
  if (m.state && NON_STATES.has(m.state)) return "Delegate";
  return "Representative";
}

export function seatLabel(m: { chamber: string | null; state: string | null; district: number | null }): string {
  if (!m.state) return "";
  if (m.chamber === "SENATE") return stateName(m.state);
  return districtLabel(m.state, m.district ?? 0);
}

/** A member's recorded position in everyday words. Unusual positions keep the record's own wording. */
export function castLabel(cast: string, rawCast: string): string {
  switch (cast) {
    case "YEA":
      return "Yes";
    case "NAY":
      return "No";
    case "PRESENT":
      return "Present";
    case "NOT_VOTING":
      return "Did not vote";
    default:
      return rawCast;
  }
}

const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const DATE_UTC = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A moment in time, shown as the date in Washington. */
export function formatMoment(d: Date): string {
  return DATE.format(d);
}

/** A calendar date stored as midnight UTC. */
export function formatDay(d: Date | null | undefined): string {
  return d ? DATE_UTC.format(d) : "";
}

const BILL_PREFIX: Record<string, string> = {
  hr: "H.R.", s: "S.", hjres: "H.J.Res.", sjres: "S.J.Res.", hconres: "H.Con.Res.", sconres: "S.Con.Res.",
  hres: "H.Res.", sres: "S.Res.",
};

export function billLabel(type: string, number: number): string {
  return `${BILL_PREFIX[type] ?? type.toUpperCase()} ${number}`;
}

/**
 * Reads a bill number as people write it: "H.R. 4405", "hr4405", "S 2557",
 * "H. Con. Res. 14". Null when the words are not a bill number.
 */
export function readBillNumber(words: string): { type: string; number: number } | null {
  const m = /^(hr|s|hjres|sjres|hconres|sconres|hres|sres)(\d{1,5})$/.exec(words.toLowerCase().replace(/[.\s]/g, ""));
  return m ? { type: m[1], number: Number(m[2]) } : null;
}

/** The public page for a roll call, rather than the XML file it was loaded from. */
export function votePage(v: { chamber: string; sourceUrl: string; rollNumber: number; votedAt: Date }): string {
  if (v.chamber === "SENATE") return v.sourceUrl.replace(/\.xml$/, ".htm");
  const year = /evs\/(\d{4})\//.exec(v.sourceUrl)?.[1] ?? String(v.votedAt.getUTCFullYear());
  return `https://clerk.house.gov/Votes/${year}${v.rollNumber}`;
}

const ALLOWED_TAGS = new Set(["p", "strong", "b", "em", "i", "ul", "ol", "li", "br"]);

/**
 * Reduces summary HTML from the Congressional Research Service to a short list
 * of harmless tags with no attributes. Everything else is dropped, and any
 * stray angle bracket is escaped, so the result is safe to insert as HTML.
 */
export function sanitizeSummary(html: string): string {
  const escape = (s: string) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let out = "";
  let last = 0;
  const tag = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^<>]*>/g;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += escape(html.slice(last, m.index));
    const name = m[1].toLowerCase();
    if (ALLOWED_TAGS.has(name)) {
      out += m[0].startsWith("</") ? `</${name}>` : `<${name}>`;
    }
    last = m.index + m[0].length;
  }
  return out + escape(html.slice(last));
}
