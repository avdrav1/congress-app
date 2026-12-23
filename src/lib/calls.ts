/**
 * Calls to members' offices, as visitors report them. Everything here is pure:
 * the rules for what a report may hold, how reports are counted, and how many
 * one visitor may file. None of it is from the official record.
 */
import { createHash } from "node:crypto";
import type { District } from "./district";

export const OUTCOMES = ["SPOKE", "VOICEMAIL", "NO_ANSWER", "DID_NOT_CALL"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const POSITIONS = ["YES", "NO", "FOLLOW_UP"] as const;
export type Position = (typeof POSITIONS)[number];
export const OFFICES = ["DC", "DISTRICT"] as const;
export type Office = (typeof OFFICES)[number];

export const OUTCOME_LABELS: Record<Outcome, string> = {
  SPOKE: "I spoke to a person",
  VOICEMAIL: "I reached voicemail",
  NO_ANSWER: "It was busy or no one answered",
  DID_NOT_CALL: "I did not call",
};

export const POSITION_LABELS: Record<Position, string> = {
  YES: "Yes",
  NO: "No",
  FOLLOW_UP: "They said they would follow up",
};

/** The longest account of what an office said. */
export const REASON_MAX = 500;
/** A percentage is shown only when at least this many reports stand behind it. */
export const MIN_SAMPLE = 5;
/** Reports one connection or one browser may file about one member in a day. */
export const REPORTS_PER_MEMBER_PER_DAY = 3;
/** Call cards one connection or one browser may open for one member in a day. Each can take one report. */
export const STARTS_PER_MEMBER_PER_DAY = 10;
/** Call cards one connection may open in a day, across all members. */
export const STARTS_PER_DAY = 40;
/** A call can be reported for this long after its card was opened. */
export const REPORT_WINDOW_DAYS = 7;

/** What a roll call was on, short enough to say aloud: the bill and the question put, or the question alone. */
export function voteAbout(v: { question: string; measureRef: string | null; bill: { label: string } | null }): string {
  if (v.bill) return `${v.bill.label} (“${v.question}”)`;
  return v.measureRef ? `“${v.question}” on ${v.measureRef}` : `“${v.question}”`;
}

/** The one question the call card suggests. It asks for the member's reason and never proposes a position. */
export function suggestedQuestion(about: string, cast: string): string {
  if (cast === "NOT_VOTING") return `Why did you not vote on ${about}?`;
  if (cast === "PRESENT") return `Why did you vote “present” on ${about}?`;
  return `Why did you vote this way on ${about}?`;
}

/** Whether a member represents the district: a senator by state, a House member by state and district. */
export function represents(
  member: { chamber: string | null; state: string | null; district: number | null },
  district: District | null,
): boolean {
  if (!district || !member.state || member.state !== district.state) return false;
  if (member.chamber === "SENATE") return true;
  return member.chamber === "HOUSE" && (member.district ?? 0) === district.district;
}

/** A calendar day in UTC, the unit the limits count in. */
export function dayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * A connection or browser as it is stored: hashed with a secret and the day,
 * so the same visitor cannot be followed from one day to the next and the
 * address itself is never kept.
 */
export function dayHash(secret: string, day: string, value: string): string {
  return createHash("sha256").update(`${secret}|${day}|${value}`).digest("base64url").slice(0, 32);
}

export interface StartCounts {
  /** Cards this connection opened for this member today. */
  ipForMember: number;
  /** Cards this browser opened for this member today. */
  deviceForMember: number;
  /** Cards this connection opened today for anyone. */
  ipTotal: number;
}

export function mayStart(c: StartCounts): boolean {
  return c.ipForMember < STARTS_PER_MEMBER_PER_DAY && c.deviceForMember < STARTS_PER_MEMBER_PER_DAY && c.ipTotal < STARTS_PER_DAY;
}

export interface ReportCounts {
  /** Reports this connection filed about this member today. */
  ipForMember: number;
  /** Reports this browser filed about this member today. */
  deviceForMember: number;
}

export function mayReport(c: ReportCounts): boolean {
  return c.ipForMember < REPORTS_PER_MEMBER_PER_DAY && c.deviceForMember < REPORTS_PER_MEMBER_PER_DAY;
}

/** Whether a card opened at `createdAt` can still take its report. */
export function stillOpen(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() <= REPORT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

const TITLES = "Mr|Mrs|Ms|Miss|Mx|Dr";
const NAME = "[A-Z][a-z'’-]+(?:\\s+[A-Z][a-z'’-]+)?";
/** Words that follow "spoke with" and are not a staff member's name. */
const NOT_A_NAME = new Set([
  "Senator", "Sen", "Representative", "Rep", "Congressman", "Congresswoman", "Congressmember", "Delegate", "Commissioner",
  "The", "A", "An", "Someone", "Somebody", "Staff", "Them", "Him", "Her", "Washington", "DC", "I", "My", "Their", "His",
]);

/**
 * Takes out what looks like a staff member's name: "I spoke with Dana Smith",
 * "a staffer named Dana", "Ms. Smith". It works from phrasing, so it misses
 * names given another way; every account is also read by a person before it
 * is shown. Names in `keep` (the member's own) are left alone.
 */
export function stripStaffNames(text: string, keep: string[] = []): string {
  const kept = new Set(keep.flatMap((k) => k.split(/\s+/)).map((k) => k.toLowerCase()));
  const isName = (name: string) => {
    const first = name.split(/\s+/)[0].replace(/\W+$/, "");
    return !NOT_A_NAME.has(first) && !name.split(/\s+/).some((w) => kept.has(w.toLowerCase()));
  };
  let out = text;
  // "named Dana", "name is Dana Smith", "called Dana"
  out = out.replace(new RegExp(`\\b(named|name (?:is|was)|called)\\s+(${NAME})`, "g"), (all, lead: string, name: string) =>
    isName(name) ? (lead === "named" || lead === "called" ? "(name removed)" : `${lead} (name removed)`) : all,
  );
  // "Ms. Smith"
  out = out.replace(new RegExp(`\\b(?:${TITLES})\\.?\\s+(${NAME})`, "g"), (all, name: string) => (isName(name) ? "a staff member" : all));
  // "spoke with Dana", "talked to Dana Smith"
  out = out.replace(
    new RegExp(`\\b((?:[Ss]poke|[Ss]poken|[Ss]peaking|[Tt]alked|[Tt]alking|[Cc]hatted)\\s+(?:with|to))\\s+(${NAME})`, "g"),
    (all, lead: string, name: string) => (isName(name) ? `${lead} a staff member` : all),
  );
  return out;
}

/** An account as it is stored: one line of plain text, names taken out, cut to the limit. Null when nothing is left. */
export function cleanReason(raw: string, keep: string[] = []): string | null {
  const flat = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  const text = stripStaffNames(flat, keep).slice(0, REASON_MAX).trim();
  return text || null;
}

export interface ReportInput {
  outcome: string;
  position: string;
  office: string;
  reason: string;
}

export interface CleanReport {
  outcome: Outcome;
  office: Office | null;
  position: Position | null;
  reason: string | null;
}

/**
 * Checks a submitted report and drops answers that do not apply: an office
 * can only have given a position when a person answered, and there is only
 * something to quote when it gave one.
 */
export function cleanReport(input: ReportInput, keep: string[] = []): CleanReport | { error: string } {
  const outcome = OUTCOMES.find((o) => o === input.outcome);
  if (!outcome) return { error: "Choose what happened when you called." };
  const office = outcome === "DID_NOT_CALL" ? null : (OFFICES.find((o) => o === input.office) ?? null);
  if (outcome !== "SPOKE") return { outcome, office, position: null, reason: null };
  const position = POSITIONS.find((p) => p === input.position);
  if (!position) return { error: "Say whether the office gave a position or a reason." };
  return { outcome, office, position, reason: position === "YES" ? cleanReason(input.reason, keep) : null };
}

export interface Share {
  /** How many of `of`. */
  n: number;
  of: number;
  /** A whole percentage, or null when `of` is below the minimum sample. */
  percent: number | null;
}

export function share(n: number, of: number, min = MIN_SAMPLE): Share {
  return { n, of, percent: of >= min && of > 0 ? Math.round((n / of) * 100) : null };
}

/** A count of reports that share an outcome and a position. `n` is 1 when left out. */
export interface ReportCount {
  outcome: string | null;
  position: string | null;
  n?: number;
}

export interface CallSummary {
  /** Reports of a call that was placed, whatever came of it. */
  attempted: number;
  /** Of calls placed, how many reached a person. Voicemail does not count as answered. */
  answered: Share;
  /** Of calls a person answered, how many were given a position or reason. */
  gavePosition: Share;
  voicemail: number;
  noAnswer: number;
  /** Of calls a person answered, how many were told someone would follow up. */
  followUp: number;
}

/** Counts reports into the figures shown. Reports of "did not call" and rows never reported count for nothing. */
export function summarize(reports: ReportCount[], min = MIN_SAMPLE): CallSummary {
  let spoke = 0;
  let voicemail = 0;
  let noAnswer = 0;
  let yes = 0;
  let followUp = 0;
  for (const r of reports) {
    const n = r.n ?? 1;
    if (r.outcome === "SPOKE") {
      spoke += n;
      if (r.position === "YES") yes += n;
      else if (r.position === "FOLLOW_UP") followUp += n;
    } else if (r.outcome === "VOICEMAIL") voicemail += n;
    else if (r.outcome === "NO_ANSWER") noAnswer += n;
  }
  const attempted = spoke + voicemail + noAnswer;
  return { attempted, answered: share(spoke, attempted, min), gavePosition: share(yes, spoke, min), voicemail, noAnswer, followUp };
}

/** "4 of 9" with the percentage in front when there are enough reports to show one. */
export function shareWords(s: Share): string {
  return s.percent === null ? `${s.n} of ${s.of}` : `${s.percent}% (${s.n} of ${s.of})`;
}
