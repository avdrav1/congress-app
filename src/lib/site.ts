/**
 * What search engines are told about each page: its address, its title and
 * its description. Pure functions; the pages and the sitemap call them.
 */
import type { Metadata } from "next";
import { billLabel, formatDay, roleLabel, seatLabel, stateName } from "./format";
import { furthestStep, stateDistrictLabel, type Chambers, type Milestones } from "./state-facts";

/** The site's public address with no slash at the end. Set by APP_URL; a development machine is on localhost. */
export function siteUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  return `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Search results cut titles at about 60 characters and descriptions at about 160. */
export const TITLE_MAX = 70;
export const DESCRIPTION_MAX = 160;

/** Text closed up to one line and cut at a word, with an ellipsis when something was left off. */
export function clip(text: string | null | undefined, max: number): string {
  const one = (text ?? "").replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.\u2013\u2014-]+$/, "")}\u2026`;
}

/** Sentences joined into a description of at most DESCRIPTION_MAX characters; empty ones are dropped. */
export function describe(...sentences: (string | null | undefined | false)[]): string {
  const kept = sentences.filter((s): s is string => !!s && !!s.trim()).map((s) => s.replace(/\s+/g, " ").trim().replace(/([^.!?\u2026])$/, "$1."));
  return clip(kept.join(" "), DESCRIPTION_MAX);
}

/**
 * The one address a page is known by, and whether a search engine should keep
 * it. A list narrowed by a search or turned to a later page says "do not keep
 * this one, but follow its links" and names the plain list as the page to keep.
 */
export function addressed(path: string, filtered = false): Pick<Metadata, "alternates" | "robots"> {
  return { alternates: { canonical: path }, ...(filtered ? { robots: { index: false, follow: true } } : {}) };
}

/** Whether any of the named query values is set to something. */
export function anySet(params: Record<string, string | string[] | undefined>, names: string[]): boolean {
  return names.some((n) => {
    const v = params[n];
    return Array.isArray(v) ? v.some(Boolean) : !!v;
  });
}

/* ---------- Wording for each kind of page ---------- */

interface MemberLike {
  fullName: string;
  chamber: string | null;
  state: string | null;
  district: number | null;
  inOffice: boolean;
}

/** "Senator for Georgia", "Representative for Georgia, 5th district", "former Senator for Ohio". */
export function memberSeat(m: MemberLike): string {
  const seat = seatLabel(m);
  return `${m.inOffice ? "" : "former "}${roleLabel(m)}${seat ? ` for ${seat}` : ""}`;
}

export function memberMeta(m: MemberLike): { title: string; description: string } {
  return {
    title: clip(`${m.fullName}: votes, bills and committees`, TITLE_MAX),
    description: describe(`How ${m.fullName}, ${memberSeat(m)}, voted in Congress, with bills sponsored and cosponsored and committee seats, from the official record`),
  };
}

interface BillLike {
  type: string;
  number: number;
  title: string;
  congressNumber: number;
  latestActionDate: Date | null;
  latestActionText: string | null;
  lawNumber: string | null;
  sponsor: { fullName: string } | null;
}

export function billMeta(b: BillLike, ordinal: (n: number) => string): { title: string; description: string } {
  const label = billLabel(b.type, b.number);
  return {
    title: clip(`${label}: ${b.title}`, TITLE_MAX),
    description: describe(
      `${label} in the ${ordinal(b.congressNumber)} Congress${b.sponsor ? `, sponsored by ${b.sponsor.fullName}` : ""}`,
      b.lawNumber ? "It became law" : null,
      b.latestActionText ? `Latest action${b.latestActionDate ? `, ${formatDay(b.latestActionDate)}` : ""}: ${b.latestActionText}` : null,
    ),
  };
}

interface VoteLike {
  chamber: string;
  rollNumber: number;
  votedAt: Date;
  question: string;
  result: string;
  yeas: number;
  nays: number;
  measureRef: string | null;
  bill: { type: string; number: number; title: string } | null;
}

export function voteMeta(v: VoteLike): { title: string; description: string } {
  const chamber = v.chamber === "HOUSE" ? "House" : "Senate";
  const on = v.bill ? billLabel(v.bill.type, v.bill.number) : v.measureRef;
  return {
    title: clip(`${chamber} vote ${v.rollNumber}${on ? ` on ${on}` : ""}: ${v.question}`, TITLE_MAX),
    description: describe(
      `On ${formatDay(v.votedAt)} the ${chamber} voted ${v.yeas} to ${v.nays}: ${v.result}`,
      v.bill ? `The measure was ${billLabel(v.bill.type, v.bill.number)}, ${v.bill.title}` : null,
      "See how each of your members voted",
    ),
  };
}

interface StateBillLike extends Milestones {
  state: string;
  identifier: string;
  title: string;
  latestActionText: string | null;
  session: { name: string; legislature: Chambers };
}

/** `gist` is the headline of the bill's plain-English summary, where one is shown. */
export function stateBillMeta(b: StateBillLike, gist?: string | null): { title: string; description: string } {
  const place = stateName(b.state);
  const step = furthestStep(b, b.session.legislature);
  return {
    title: clip(`${place} ${b.identifier}: ${b.title}`, TITLE_MAX),
    description: describe(
      gist ?? `${b.identifier} in the ${b.session.legislature.name}, ${b.session.name}`,
      step,
      !gist && !step && b.latestActionText ? `Latest action: ${b.latestActionText}` : null,
      gist ? `${place} ${b.identifier}` : null,
    ),
  };
}

interface LegislatorLike {
  name: string;
  state: string;
  chamber: string | null;
  district: string | null;
  title: string | null;
  inOffice: boolean;
}

export function legislatorMeta(l: LegislatorLike, chambers: Chambers | null): { title: string; description: string } {
  const place = stateName(l.state);
  const body = l.chamber === "upper" ? (chambers?.upperName ?? "Senate") : l.chamber === "lower" ? (chambers?.lowerName ?? "House") : null;
  const district = stateDistrictLabel(l.district);
  const seat = `${l.inOffice ? "" : "former "}${l.title ?? "legislator"} in the ${place} ${body ?? "legislature"}${district ? `, ${district}` : ""}`;
  return {
    title: clip(`${l.name}, ${place} ${body ?? "legislature"}: votes and bills`, TITLE_MAX),
    description: describe(`How ${l.name}, ${seat}, voted on the floor, and the bills and resolutions they led, as the legislature recorded them`),
  };
}
