/**
 * Counting visits without watching visitors. These are the rules for what is
 * counted; the database is in traffic-db.ts. Pure functions.
 *
 * A view is a page's address, the day, and where the visitor came from. No
 * cookie, address or device goes with it, so views cannot be joined up into
 * one person's visit, and there is no count of "visitors", only of views.
 */
import { recordsFor } from "./records";

/** Pages that are the same for everyone, counted under their own address. */
const FIXED = new Set([
  "/", "/bills", "/digest", "/funnel", "/omnibus", "/hearings", "/laws", "/state/bills", "/state/topics",
  "/status", "/trailer", "/unsubscribe", "/subscribe/confirmed", "/subscribe/expired",
]);

const PATH_MAX = 160;

/**
 * The kind of page an address is, with its record left out: "/bills/[id]",
 * "/members/[id]/money". Null for an address this site has no page for, which
 * is then not counted, so nobody can fill the table with invented addresses.
 */
export function pageKind(pathname: string): string | null {
  if (!pathname.startsWith("/") || pathname.length > PATH_MAX) return null;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (FIXED.has(path)) return path;
  if (recordsFor(path).includes("missing")) return null;
  const [a, b, c, d, e] = path.split("/").filter(Boolean);
  if (a === "members" && b) {
    if (c === undefined) return "/members/[id]";
    if (c === "works-with") return d === undefined ? "/members/[id]/works-with" : e === undefined ? "/members/[id]/works-with/[other]" : null;
    return ["money", "said", "hearings"].includes(c) && d === undefined ? `/members/[id]/${c}` : null;
  }
  if (a === "bills" && b) {
    if (c === undefined) return "/bills/[id]";
    return ["after", "changes", "said"].includes(c) && d === undefined ? `/bills/[id]/${c}` : null;
  }
  if (a === "votes" && b) return c === undefined ? "/votes/[id]" : null;
  if (a === "hearings" && b) return c === undefined ? "/hearings/[id]" : null;
  if (a === "omnibus" && b) return c === undefined ? "/omnibus/[id]" : d === undefined ? "/omnibus/[id]/[seq]" : null;
  if (a === "state" && b) {
    if (d !== undefined) return null;
    if (b === "bills") return c ? "/state/bills/[id]" : null;
    if (b === "legislators") return c ? "/state/legislators/[id]" : null;
    if (b === "topics") return c ? "/state/topics/[topic]" : null;
    return c === undefined ? "/state/[state]" : null;
  }
  return null;
}

/** The address as it is stored: no slash at the end, nothing after "?". Null when the page is not counted. */
export function countedPath(pathname: string): string | null {
  const bare = pathname.split(/[?#]/)[0];
  if (pageKind(bare) === null) return null;
  return bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
}

const SOURCE_MAX = 60;

/**
 * Where a view came from. A name in the link (`?utm_source=newsletter`) wins;
 * otherwise the other site's host, without "www."; empty for this site itself,
 * for no referrer, and for anything that is not a plain host or name.
 */
export function viewSource(referrer: string | null | undefined, ownHost: string, named?: string | null): string {
  const tidy = (s: string) => s.trim().toLowerCase().replace(/^www\./, "");
  if (named) {
    const name = tidy(named).slice(0, SOURCE_MAX);
    if (/^[a-z0-9][a-z0-9._-]*$/.test(name)) return name;
  }
  if (!referrer) return "";
  let host: string;
  try {
    host = tidy(new URL(referrer).hostname);
  } catch {
    return "";
  }
  if (!host || host === tidy(ownHost.split(":")[0]) || host.length > SOURCE_MAX || !/^[a-z0-9.-]+$/.test(host)) return "";
  return host;
}

/** Programs that say what they are. Most never run the page's script at all, so this only catches the rest. */
export function isBot(userAgent: string | null | undefined): boolean {
  return !userAgent || /bot|crawl|spider|slurp|headless|preview|monitor|curl|wget|python|scrapy|lighthouse/i.test(userAgent);
}

/** What is counted besides views, and how each is worded on the traffic page. */
export const EVENTS = {
  lookup: "Districts looked up",
  signup: "Digests asked for",
  confirm: "Digest addresses confirmed",
  unsubscribe: "Digests stopped",
  "trailer-play": "Trailer plays",
} as const;

export type EventName = keyof typeof EVENTS;

/** The events a visitor's browser may report. The rest are counted by the server when they happen. */
export const BROWSER_EVENTS: readonly EventName[] = ["trailer-play"];

/** Midnight UTC of the day a moment falls on: the day a count is filed under. */
export function countDay(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/** Views added up by kind of page, the most viewed first. */
export function byKind(rows: { path: string; count: number }[]): { kind: string; count: number }[] {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const kind = pageKind(r.path) ?? "other";
    totals.set(kind, (totals.get(kind) ?? 0) + r.count);
  }
  return [...totals].map(([kind, count]) => ({ kind, count })).sort((x, y) => y.count - x.count || x.kind.localeCompare(y.kind));
}

/** One entry for each of the `days` days ending on `until`, oldest first, with 0 where nothing was counted. */
export function fillDays(rows: { day: Date; count: number }[], until: Date, days: number): { day: Date; count: number }[] {
  const have = new Map(rows.map((r) => [countDay(r.day).getTime(), r.count]));
  const last = countDay(until).getTime();
  return Array.from({ length: days }, (_, i) => {
    const t = last - (days - 1 - i) * 86_400_000;
    return { day: new Date(t), count: have.get(t) ?? 0 };
  });
}
