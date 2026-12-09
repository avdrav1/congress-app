/**
 * Open States records turned into the shapes the site stores. Pure functions.
 */

/** "ocd-jurisdiction/country:us/state:ga/government" to "GA"; null for a city or anything else. */
export function stateOfJurisdiction(id: string): string | null {
  const m = /^ocd-jurisdiction\/country:us\/(?:state|district|territory):([a-z]{2})\/government$/.exec(id);
  return m ? m[1].toUpperCase() : null;
}

/** "ga" and "2025_26" to "ga-2025_26". */
export function stateSessionId(state: string, identifier: string): string {
  return `${state.toLowerCase()}-${identifier.toLowerCase().replace(/[^a-z0-9_]+/g, "_")}`;
}

/** A session id and "HB 651" to "ga-2025_26-hb651": lower case, safe in a web address. */
export function stateBillId(sessionId: string, identifier: string): string {
  return `${sessionId}-${identifier.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
}

/** Open States writes dates as text, sometimes with a time: "2026-06-23", "2026-06-23T13:00:00+00:00". */
export function dayOf(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!m) return null;
  const day = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  return Number.isNaN(day.getTime()) ? null : day;
}

/** The first label Open States gives a measure; a plain "bill" when it gives none. */
export function billKind(classification: string[] | null | undefined): string {
  return classification?.[0] ?? "bill";
}

/** "yes" and "no" as they are; absent, excused, abstaining and the rest are "other". */
export function castOf(option: string): "yes" | "no" | "other" {
  return option === "yes" || option === "no" ? option : "other";
}

export interface StepTaken {
  date: Date;
  kinds: string[];
  /** "upper", "lower" or "executive". */
  chamber: string | null;
}

export interface Milestones {
  passedLowerDate: Date | null;
  passedUpperDate: Date | null;
  signedDate: Date | null;
  vetoedDate: Date | null;
  becameLawDate: Date | null;
}

/**
 * How far a bill got, read from the labels on its actions. Each date is the
 * first time that step is recorded. Nothing is inferred: a signed bill has no
 * "became law" date unless the state recorded one.
 */
export function milestones(steps: StepTaken[]): Milestones {
  const first = (test: (s: StepTaken) => boolean) =>
    steps.filter(test).reduce<Date | null>((earliest, s) => (!earliest || s.date < earliest ? s.date : earliest), null);
  return {
    passedLowerDate: first((s) => s.chamber === "lower" && s.kinds.includes("passage")),
    passedUpperDate: first((s) => s.chamber === "upper" && s.kinds.includes("passage")),
    signedDate: first((s) => s.kinds.includes("executive-signature")),
    vetoedDate: first((s) => s.kinds.includes("executive-veto")),
    becameLawDate: first((s) => s.kinds.includes("became-law")),
  };
}

/** The bill's own page among its source links: web-service addresses are for programs, not readers. */
export function readerUrl(urls: string[]): string | null {
  const pages = urls.filter((u) => /^https?:\/\//.test(u) && !/wsdl|\.svc\b|\/api\//i.test(u));
  return pages[pages.length - 1] ?? null;
}

export interface Tally {
  yes: number;
  no: number;
  other: number;
}

/** Totals from Open States' counts, with everything that is neither yes nor no added together. */
export function tally(counts: { option: string; value: number }[]): Tally {
  const out: Tally = { yes: 0, no: 0, other: 0 };
  for (const c of counts) out[castOf(c.option)] += c.value;
  return out;
}

/** A bill as Open States' API returns it, with its actions, sponsors and votes included. */
export interface ApiBill {
  id: string;
  session: string;
  identifier: string;
  title: string;
  classification?: string[];
  subject?: string[];
  updated_at: string;
  from_organization?: { classification?: string } | null;
  first_action_date?: string | null;
  latest_action_date?: string | null;
  latest_action_description?: string | null;
  sources?: { url: string }[];
  actions?: { description: string; date: string; classification?: string[]; order?: number; organization?: { classification?: string } | null }[];
  sponsorships?: { name: string; primary?: boolean; person?: ApiPerson | null }[];
  votes?: {
    id: string;
    motion_text: string;
    motion_classification?: string[];
    start_date: string;
    result: string;
    organization?: { classification?: string } | null;
    counts?: { option: string; value: number }[];
    votes?: { option: string; voter_name: string; voter?: ApiPerson | null }[];
  }[];
}

export interface ApiPerson {
  id: string;
  name: string;
  party?: string | null;
  current_role?: { title?: string; district?: string | number; org_classification?: string } | null;
}

const CHAMBERS = new Set(["upper", "lower", "legislature", "executive"]);
const chamber = (org: { classification?: string } | null | undefined) => (org?.classification && CHAMBERS.has(org.classification) ? org.classification : null);

/** One bill from the API as the rows the site stores. Ids for the bill are left to the caller, which knows what is already stored. */
export function billFromApi(b: ApiBill) {
  const actions = (b.actions ?? []).flatMap((a, i) => {
    const date = dayOf(a.date);
    return date ? [{ seq: a.order ?? i, date, text: a.description, kinds: a.classification ?? [], chamber: chamber(a.organization) }] : [];
  });
  const people = new Map<string, ApiPerson>();
  const sponsors = (b.sponsorships ?? []).map((s) => {
    if (s.person?.id) people.set(s.person.id, s.person);
    return { name: s.name, legislatorId: s.person?.id ?? null, primary: !!s.primary };
  });
  const votes = (b.votes ?? []).flatMap((v) => {
    const votedAt = dayOf(v.start_date);
    if (!votedAt) return [];
    const positions = (v.votes ?? []).map((p) => {
      if (p.voter?.id && !people.has(p.voter.id)) people.set(p.voter.id, p.voter);
      return { legislatorId: p.voter?.id ?? null, voterName: p.voter_name, cast: castOf(p.option) };
    });
    return [{ id: v.id, chamber: chamber(v.organization), votedAt, motion: v.motion_text, kinds: v.motion_classification ?? [], passed: v.result === "pass", ...tally(v.counts ?? []), positions }];
  });
  return {
    bill: {
      ocdId: b.id,
      identifier: b.identifier,
      title: b.title.replace(/\s+/g, " ").trim(),
      kind: billKind(b.classification),
      chamber: chamber(b.from_organization),
      subjects: b.subject ?? [],
      introducedDate: dayOf(b.first_action_date),
      latestActionDate: dayOf(b.latest_action_date),
      latestActionText: b.latest_action_description || null,
      ...milestones(actions),
      sourceUrl: readerUrl((b.sources ?? []).map((x) => x.url)),
    },
    session: b.session,
    updatedAt: new Date(b.updated_at),
    actions,
    sponsors,
    votes,
    /** Everyone named with an id, for legislators the site has not seen before. */
    people: [...people.values()],
  };
}

const DAY_MS = 86_400_000;
/** A legislature counts as in session this long after its last recorded action, or either side of a session's first day. */
export const IN_SESSION_DAYS = 14;
/** How often a legislature that is out of session is still looked at, so a session that starts unannounced is noticed. */
export const OUT_OF_SESSION_EVERY_DAYS = 7;

export interface UpdateSigns {
  /** The newest action on any of the state's bills. */
  latestAction: Date | null;
  /** The newest change Open States has made to any of the state's bills, as far as the site has read. */
  lastChange: Date | null;
  /** The first day of each session on record. */
  sessionStarts: (Date | null)[];
  /** When the daily update last finished reading this state. */
  lastChecked: Date | null;
}

/**
 * Whether a legislature is in session, as far as the record shows: a bill
 * moved or its record changed in the past two weeks, or a session opens or
 * opened within two weeks of today. The sessions' own end dates are not used;
 * many are wrong or missing.
 */
export function inSession(signs: Pick<UpdateSigns, "latestAction" | "lastChange" | "sessionStarts">, now: Date): boolean {
  const near = (d: Date | null, before: number, after: number) => !!d && d.getTime() >= now.getTime() - before * DAY_MS && d.getTime() <= now.getTime() + after * DAY_MS;
  return near(signs.latestAction, IN_SESSION_DAYS, 1) || near(signs.lastChange, IN_SESSION_DAYS, 1) || signs.sessionStarts.some((d) => near(d, IN_SESSION_DAYS, IN_SESSION_DAYS));
}

/** Whether the daily update should read a state now: always when in session, once a week when not. */
export function dueForUpdate(signs: UpdateSigns, now: Date): boolean {
  if (!signs.lastChecked || inSession(signs, now)) return true;
  return now.getTime() - signs.lastChecked.getTime() >= (OUT_OF_SESSION_EVERY_DAYS - 0.5) * DAY_MS;
}
