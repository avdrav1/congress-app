/**
 * Which record a page address is for, so that an address for something that
 * does not exist can be answered with a real 404 before the page starts.
 * Pure; the database check is in src/proxy.ts.
 */
import { stateTopic } from "./state-topics";

export type RecordKind = "member" | "bill" | "vote" | "hearing" | "omnibus" | "provision" | "stateBill" | "stateLegislator";

/** A record to look up, a page known to be missing without looking ("missing"), or an address this does not judge (null). */
export type RecordRef = { kind: RecordKind; id: string; seq?: number } | "missing" | null;

const MEMBER = /^[A-Z]\d{6}$/;
const BILL = /^\d{1,3}-[a-z]{1,7}-\d{1,5}$/;
const VOTE = /^\d{1,3}-[hs]-\d-\d{1,5}$/;
const HEARING = /^CHRG-\d+[hsj]hrg\d+$/;
const STATE_BILL = /^[a-z]{2}-[a-z0-9_]{1,60}-[a-z0-9-]{1,60}$/;
const PERSON = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The records a path depends on. Every one must exist; a path can name two members. */
export function recordsFor(pathname: string): RecordRef[] {
  let parts: string[];
  try {
    parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return ["missing"];
  }
  const [a, b, c, d] = parts;
  const one = (ok: boolean, kind: RecordKind, id: string): RecordRef[] => [ok ? { kind, id } : "missing"];
  if (a === "members" && b) {
    const first = one(MEMBER.test(b), "member", b);
    return c === "works-with" && d ? [...first, ...one(MEMBER.test(d), "member", d)] : first;
  }
  if (a === "bills" && b) return one(BILL.test(b), "bill", b);
  if (a === "votes" && b) return one(VOTE.test(b), "vote", b);
  if (a === "hearings" && b) return one(HEARING.test(b), "hearing", b);
  if (a === "omnibus" && b) {
    if (!BILL.test(b)) return ["missing"];
    if (c === undefined) return [{ kind: "omnibus", id: b }];
    return [/^\d{1,6}$/.test(c) ? { kind: "provision", id: b, seq: Number(c) } : "missing"];
  }
  if (a === "state" && b === "bills" && c) return one(STATE_BILL.test(c), "stateBill", c);
  if (a === "state" && b === "legislators" && c) return one(PERSON.test(c), "stateLegislator", `ocd-person/${c}`);
  if (a === "state" && b === "topics" && c) return stateTopic(c) ? [] : ["missing"];
  return [];
}
