/**
 * Money and timing: the pieces behind a member's money page. Pure functions,
 * so the page and the tests call them with rows already loaded.
 *
 * Everything here places events on a calendar. None of it measures whether
 * one event had anything to do with another.
 */

/** The kinds of committee that give to campaigns, in words a reader can take in. */
export const GIVER_KINDS = {
  company: { label: "Company PACs", detail: "Funded by a corporation's employees and shareholders." },
  trade: { label: "Trade association PACs", detail: "Run by groups that represent an industry or profession." },
  labor: { label: "Labor union PACs", detail: "Funded by a union's members." },
  membership: { label: "Membership organization PACs", detail: "Run by groups people join, such as advocacy organizations." },
  cooperative: { label: "Cooperative PACs", detail: "Run by businesses owned by their members, such as farm and electric cooperatives." },
  nonstock: { label: "PACs of corporations without stock", detail: "Run by incorporated bodies that have no shareholders." },
  leadership: { label: "Leadership PACs", detail: "Set up by other politicians to give to colleagues." },
  candidate: { label: "Other candidates' campaigns", detail: "Money passed on from another candidate's own campaign fund." },
  party: { label: "Party committees", detail: "National, state and local party organizations." },
  other: { label: "Other PACs", detail: "Committees that list no sponsoring organization with the FEC." },
} as const;

export type GiverKind = keyof typeof GIVER_KINDS;

const BY_ORG: Record<string, GiverKind> = { C: "company", T: "trade", L: "labor", M: "membership", V: "cooperative", W: "nonstock" };

/**
 * Sorts a committee into one of the kinds above, from what it told the FEC.
 * The FEC records who sponsors a PAC, not the industry it belongs to, so
 * there is no breakdown by industry.
 */
export function giverKind(c: { type: string | null; designation: string | null; orgType: string | null }): GiverKind {
  if (c.designation === "D") return "leadership";
  if (c.type === "X" || c.type === "Y" || c.type === "Z") return "party";
  if (c.type === "H" || c.type === "S" || c.type === "P") return "candidate";
  return BY_ORG[c.orgType ?? ""] ?? "other";
}

export function dollars(n: number): string {
  return `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
}

/** The value range a trade was reported in. Members report ranges, not exact sums. */
export function amountRange(low: number, high: number | null): string {
  if (high === null) return `Over ${dollars(low)}`;
  if (high === low) return dollars(low);
  return `${dollars(low)} to ${dollars(high)}`;
}

export const TRADE_KINDS: Record<string, string> = { P: "Purchase", S: "Sale", E: "Exchange" };
export const TRADE_OWNERS: Record<string, string> = { SP: "Spouse", JT: "Held jointly", DC: "Dependent child" };

export function tradeKind(kind: string, partial: boolean): string {
  return `${TRADE_KINDS[kind] ?? kind}${partial ? " of part" : ""}`;
}

export interface TimelineMonth {
  /** "2025-03". */
  key: string;
  year: number;
  /** 1 to 12. */
  month: number;
  quarter: number;
  given: number;
  gifts: number;
  votes: number;
  introduced: number;
  reported: number;
  trades: number;
  /** Lobbying reports for the quarter this month falls in; null when that quarter is not loaded. */
  lobbying: number | null;
}

export interface TimelineInput {
  /** First and last month to show, as date-only values. */
  start: Date;
  end: Date;
  contributions: { date: Date; amount: number }[];
  /** Counts already grouped by month, keyed "2025-03". */
  votes: Record<string, number>;
  introduced: Date[];
  reported: Date[];
  trades: Date[];
  /** Reports per quarter, keyed "2025-1". Quarters not loaded are absent. */
  lobbying: Record<string, number>;
}

export const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** One row per calendar month from `start` to `end`, each with what happened in it. */
export function buildTimeline(input: TimelineInput): TimelineMonth[] {
  const months = new Map<string, TimelineMonth>();
  const last = input.end.getUTCFullYear() * 12 + input.end.getUTCMonth();
  for (let n = input.start.getUTCFullYear() * 12 + input.start.getUTCMonth(); n <= last; n++) {
    const year = Math.floor(n / 12);
    const month = (n % 12) + 1;
    const quarter = Math.ceil(month / 3);
    const key = `${year}-${String(month).padStart(2, "0")}`;
    months.set(key, {
      key, year, month, quarter, given: 0, gifts: 0, votes: input.votes[key] ?? 0, introduced: 0, reported: 0, trades: 0,
      lobbying: input.lobbying[`${year}-${quarter}`] ?? null,
    });
  }
  const bump = (dates: Date[], field: "introduced" | "reported" | "trades") => {
    for (const d of dates) {
      const m = months.get(monthKey(d));
      if (m) m[field]++;
    }
  };
  bump(input.introduced, "introduced");
  bump(input.reported, "reported");
  bump(input.trades, "trades");
  for (const c of input.contributions) {
    const m = months.get(monthKey(c.date));
    if (!m) continue;
    m.given += c.amount;
    m.gifts++;
  }
  return [...months.values()];
}

const SMALL_WORDS = new Set(["committee", "on", "the", "and", "of", "house", "senate"]);
const keyWords = (s: string) => (s.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !SMALL_WORDS.has(w));

/**
 * True when the text of a "reported" action names the committee. A bill sent
 * to several committees is reported by one of them at a time, and the action
 * says which: "Reported by the Committee on Agriculture."
 */
export function actionNamesCommittee(actionText: string, committeeName: string): boolean {
  const said = new Set(keyWords(actionText));
  const name = keyWords(committeeName);
  return name.length > 0 && name.every((w) => said.has(w));
}

/** How many of `events` fall within `days` either side of `day`. */
export function countNear(day: Date, events: Date[], days: number): number {
  const span = days * 86_400_000;
  return events.filter((e) => Math.abs(e.getTime() - day.getTime()) <= span).length;
}
