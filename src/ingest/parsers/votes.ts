import { zonedToUtc, monthNumber } from "../../lib/time";
import { int, normaliseCast, text, xmlParser, type VoteCastName } from "./xml";

type Node = Record<string, unknown>;

export interface ParsedPosition {
  /** Bioguide ID for House votes; LIS member ID (e.g. "S428") for Senate votes. */
  memberRef: string;
  cast: VoteCastName;
  rawCast: string;
  party: string | null;
  state: string | null;
}

export interface ParsedVote {
  congress: number;
  chamber: "HOUSE" | "SENATE";
  session: number;
  rollNumber: number;
  votedAt: Date;
  question: string;
  description: string | null;
  result: string;
  voteType: string | null;
  measureRef: string | null;
  amendmentRef: string | null;
  yeas: number;
  nays: number;
  present: number;
  notVoting: number;
  positions: ParsedPosition[];
}

function tally(positions: ParsedPosition[]) {
  const count = (c: VoteCastName) => positions.filter((p) => p.cast === c).length;
  return { yeas: count("YEA"), nays: count("NAY"), present: count("PRESENT"), notVoting: count("NOT_VOTING") };
}

const houseParser = xmlParser(["recorded-vote", "totals-by-party", "totals-by-candidate"]);

/** True when the body is a real Clerk roll call (the Clerk answers missing rolls with HTTP 200 and an error stub). */
export function isHouseVote(body: Buffer | string): boolean {
  return body.toString("utf8", 0, 600).includes("<rollcall-vote");
}

/** Parses a House Clerk roll call XML file (clerk.house.gov/evs/{year}/roll{nnn}.xml). */
export function parseHouseVote(xml: string): ParsedVote {
  const root = (houseParser.parse(xml) as Node)["rollcall-vote"] as Node | undefined;
  const meta = root?.["vote-metadata"] as Node | undefined;
  if (!root || !meta) throw new Error("Not a House roll call document");

  const congress = int(meta.congress);
  const session = int(meta.session); // "2nd" -> 2
  const rollNumber = int(meta["rollcall-num"]);
  if (congress == null || session == null || rollNumber == null) {
    throw new Error("House roll call is missing congress, session or roll number");
  }

  // action-date is "24-Feb-2026"; action-time carries Eastern time in time-etz="14:18".
  const dm = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(text(meta["action-date"]) ?? "");
  const month = dm ? monthNumber(dm[2]) : null;
  if (!dm || !month) throw new Error(`House roll ${rollNumber}: unreadable date`);
  const etz = /^(\d{1,2}):(\d{2})$/.exec(text((meta["action-time"] as Node | undefined)?.["@_time-etz"]) ?? "");
  const votedAt = zonedToUtc(Number(dm[3]), month, Number(dm[1]), etz ? Number(etz[1]) : 12, etz ? Number(etz[2]) : 0);

  const positions: ParsedPosition[] = [];
  for (const rv of ((root["vote-data"] as Node | undefined)?.["recorded-vote"] as Node[] | undefined) ?? []) {
    const leg = rv.legislator as Node | undefined;
    const memberRef = text(leg?.["@_name-id"]);
    const rawCast = text(rv.vote);
    if (!memberRef || !rawCast) continue;
    positions.push({
      memberRef,
      cast: normaliseCast(rawCast),
      rawCast,
      party: text(leg?.["@_party"]),
      state: text(leg?.["@_state"]),
    });
  }

  const totals = (meta["vote-totals"] as Node | undefined)?.["totals-by-vote"] as Node | undefined;
  const counted = tally(positions);
  return {
    congress,
    chamber: "HOUSE",
    session,
    rollNumber,
    votedAt,
    question: text(meta["vote-question"]) ?? "Vote",
    description: text(meta["vote-desc"]),
    result: text(meta["vote-result"]) ?? "",
    voteType: text(meta["vote-type"]),
    measureRef: text(meta["legis-num"]),
    amendmentRef: text(meta["amendment-num"]),
    yeas: int(totals?.["yea-total"]) ?? counted.yeas,
    nays: int(totals?.["nay-total"]) ?? counted.nays,
    present: int(totals?.["present-total"]) ?? counted.present,
    notVoting: int(totals?.["not-voting-total"]) ?? counted.notVoting,
    positions,
  };
}

const senateParser = xmlParser(["member", "document", "amendment", "vote"]);

export function isSenateVote(body: Buffer | string): boolean {
  return body.toString("utf8", 0, 600).includes("<roll_call_vote");
}

/** Roll numbers listed in a Senate vote menu (roll_call_lists/vote_menu_{congress}_{session}.xml). */
export function parseSenateVoteMenu(xml: string): number[] {
  const root = (senateParser.parse(xml) as Node).vote_summary as Node | undefined;
  const votes = ((root?.votes as Node | undefined)?.vote as Node[] | undefined) ?? [];
  return votes
    .map((v) => int(v.vote_number))
    .filter((n): n is number => n != null)
    .sort((a, b) => a - b);
}

/** Parses a Senate roll call XML file (senate.gov/legislative/LIS/roll_call_votes/...). */
export function parseSenateVote(xml: string): ParsedVote {
  const root = (senateParser.parse(xml) as Node).roll_call_vote as Node | undefined;
  if (!root) throw new Error("Not a Senate roll call document");

  const congress = int(root.congress);
  const session = int(root.session);
  const rollNumber = int(root.vote_number);
  if (congress == null || session == null || rollNumber == null) {
    throw new Error("Senate roll call is missing congress, session or vote number");
  }

  // "May 18, 2026,  05:36 PM" in Eastern time.
  const dm = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4}),?\s+(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(text(root.vote_date) ?? "");
  const month = dm ? monthNumber(dm[1]) : null;
  if (!dm || !month) throw new Error(`Senate vote ${rollNumber}: unreadable date`);
  let hour = Number(dm[4]) % 12;
  if (dm[6].toUpperCase() === "PM") hour += 12;
  const votedAt = zonedToUtc(Number(dm[3]), month, Number(dm[2]), hour, Number(dm[5]));

  const positions: ParsedPosition[] = [];
  for (const m of ((root.members as Node | undefined)?.member as Node[] | undefined) ?? []) {
    const memberRef = text(m.lis_member_id);
    const rawCast = text(m.vote_cast);
    if (!memberRef || !rawCast) continue;
    positions.push({ memberRef, cast: normaliseCast(rawCast), rawCast, party: text(m.party), state: text(m.state) });
  }

  const documentNode = (root.document as Node[] | undefined)?.[0];
  const docType = text(documentNode?.document_type);
  const docNumber = text(documentNode?.document_number);
  const measureRef = text(documentNode?.document_name) ?? (docType && docNumber ? `${docType} ${docNumber}` : null);
  const amendmentRef =
    ((root.amendment as Node[] | undefined) ?? []).map((a) => text(a.amendment_number)).find((a) => !!a) ?? null;

  const count = root.count as Node | undefined;
  const counted = tally(positions);
  return {
    congress,
    chamber: "SENATE",
    session,
    rollNumber,
    votedAt,
    question: text(root.question) ?? text(root.vote_question_text) ?? "Vote",
    description: text(root.vote_title) ?? text(root.vote_document_text),
    result: text(root.vote_result) ?? "",
    voteType: text(root.majority_requirement),
    measureRef,
    amendmentRef,
    yeas: int(count?.yeas) ?? counted.yeas,
    nays: int(count?.nays) ?? counted.nays,
    present: int(count?.present) ?? counted.present,
    notVoting: int(count?.absent) ?? counted.notVoting,
    positions,
  };
}
