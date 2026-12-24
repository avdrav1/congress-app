/**
 * Which record a page address is for, so that an address for something that
 * does not exist can be answered with a real 404 before the page starts.
 * Pure; the database check is in src/proxy.ts.
 */
import { STATE_NAMES } from "./format";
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
  // A state's own page: two lower-case letters of a state on record. The lists beside it are judged above or not at all.
  if (a === "state" && b && c === undefined && !["bills", "legislators", "topics"].includes(b)) return /^[a-z]{2}$/.test(b) && STATE_NAMES[b.toUpperCase()] ? [] : ["missing"];
  return [];
}

/**
 * The page sent, with status 404, for a record that does not exist. It is a
 * whole document with its own few styles, because it is sent from the proxy
 * before the app renders anything. (Rewriting to the app's own not-found page
 * was tried: behind the HTTPS front end Next.js takes that address for another
 * site's and fails with a 500.) An address that matches no page at all still
 * gets src/app/not-found.tsx.
 */
export function notFoundHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | Suffragia</title>
<style>
body { margin: 0; background: oklch(97% 0.007 86); color: oklch(29% 0.011 280); font: 1.0625rem/1.5 "Source Serif 4", ui-serif, Georgia, serif; }
header { border-bottom: 4px solid oklch(16% 0.012 280); }
header, main { padding: 1.5rem max(1rem, calc((100vw - 72rem) / 2)); }
a { color: oklch(16% 0.012 280); text-underline-offset: 0.2em; }
.wordmark { font: 800 1.5625rem/1 ui-sans-serif, sans-serif; text-decoration: none; }
h1 { margin: 3rem 0 1rem; color: oklch(16% 0.012 280); font: 800 clamp(2.25rem, 4vw + 0.5rem, 3.75rem)/1 ui-sans-serif, sans-serif; }
p { max-width: 60ch; }
nav { margin-top: 2rem; font-family: ui-sans-serif, sans-serif; }
nav a { display: inline-block; margin: 0 1.5rem 0.75rem 0; }
</style>
</head>
<body>
<header><a class="wordmark" href="/">Suffragia</a></header>
<main>
<h1>Page not found</h1>
<p>Nothing is on record at this address. The member, bill or vote may be written differently, or the link may be out of date.</p>
<nav aria-label="Where to go"><a href="/">Look up your members</a><a href="/state/bills">Search state bills</a><a href="/hearings">Search hearings</a></nav>
</main>
</body>
</html>
`;
}
