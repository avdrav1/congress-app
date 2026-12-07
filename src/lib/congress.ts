/**
 * Congress numbering. Each Congress lasts two years and begins on 3 January of
 * an odd year; the 1st began in 1789. Nothing in the app hard-codes a Congress
 * number: everything derives it from a date or takes it as a parameter.
 */

export const BILL_TYPES = ["hr", "s", "hjres", "sjres", "hconres", "sconres", "hres", "sres"] as const;
export type BillType = (typeof BILL_TYPES)[number];

export function congressStartYear(congress: number): number {
  return 1789 + 2 * (congress - 1);
}

export function congressForDate(date: Date): number {
  let year = date.getUTCFullYear();
  // 1-2 January still belong to the outgoing Congress.
  if (date.getUTCMonth() === 0 && date.getUTCDate() < 3) year -= 1;
  return Math.floor((year - 1789) / 2) + 1;
}

export function currentCongress(now: Date = new Date()): number {
  return congressForDate(now);
}

export function congressRange(congress: number): { start: Date; end: Date } {
  const y = congressStartYear(congress);
  return { start: new Date(Date.UTC(y, 0, 3)), end: new Date(Date.UTC(y + 2, 0, 3)) };
}

/** Calendar year in which a session (1 or 2) of a Congress convenes. */
export function sessionYear(congress: number, session: number): number {
  return congressStartYear(congress) + session - 1;
}

/** Sessions of a Congress that have begun by `now`. */
export function sessionsStarted(congress: number, now: Date = new Date()): number[] {
  const out: number[] = [];
  for (const s of [1, 2]) {
    if (now.getTime() >= Date.UTC(sessionYear(congress, s), 0, 3)) out.push(s);
  }
  return out;
}

export function billId(congress: number, type: string, number: number): string {
  return `${congress}-${type.toLowerCase()}-${number}`;
}

/**
 * Turns a measure as written in vote records ("H RES 1075", "H.R. 1",
 * "S.J.Res. 5") into a bill type and number, or null when it is not a bill
 * (nominations, quorum calls, the Journal, and so on).
 */
export function parseMeasureRef(ref: string | null | undefined): { type: BillType; number: number } | null {
  if (!ref) return null;
  const compact = ref.replace(/[\s.]/g, "").toUpperCase();
  const m = /^(HCONRES|SCONRES|HJRES|SJRES|HRES|SRES|HR|S)(\d+)$/.exec(compact);
  if (!m) return null;
  return { type: m[1].toLowerCase() as BillType, number: Number(m[2]) };
}
