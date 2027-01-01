import { billId, parseMeasureRef, sessionsStarted, sessionYear } from "../../lib/congress";
import type { Db } from "../../lib/db";
import {
  isHouseVote,
  isSenateVote,
  parseHouseVote,
  parseSenateVote,
  parseSenateVoteMenu,
  type ParsedVote,
} from "../parsers/votes";
import { fetchRaw } from "../raw";
import { ensureCongress, type Job, type JobOptions } from "./shared";

/** How many of the most recent known roll calls to re-download each run, to pick up corrections. */
const RECHECK_RECENT = 5;

interface Lookups {
  /** Maps the member reference used in the source to a bioguide ID. */
  memberId: (ref: string) => string | undefined;
  billIds: Set<string>;
}

async function saveVote(
  db: Db,
  v: ParsedVote,
  sourceUrl: string,
  hash: string,
  look: Lookups,
): Promise<{ unknownMembers: number }> {
  const id = `${v.congress}-${v.chamber === "HOUSE" ? "h" : "s"}-${v.session}-${v.rollNumber}`;
  const measure = parseMeasureRef(v.measureRef);
  const linked = measure ? billId(v.congress, measure.type, measure.number) : null;

  let unknownMembers = 0;
  const positions = new Map<string, { memberId: string; cast: ParsedVote["positions"][number]["cast"]; rawCast: string; party: string | null; state: string | null }>();
  for (const p of v.positions) {
    const memberId = look.memberId(p.memberRef);
    if (!memberId) {
      unknownMembers++;
      continue;
    }
    positions.set(memberId, { memberId, cast: p.cast, rawCast: p.rawCast, party: p.party, state: p.state });
  }

  const data = {
    congressNumber: v.congress,
    chamber: v.chamber,
    session: v.session,
    rollNumber: v.rollNumber,
    votedAt: v.votedAt,
    question: v.question,
    description: v.description,
    result: v.result,
    voteType: v.voteType,
    measureRef: v.measureRef,
    billId: linked && look.billIds.has(linked) ? linked : null,
    amendmentRef: v.amendmentRef,
    yeas: v.yeas,
    nays: v.nays,
    present: v.present,
    notVoting: v.notVoting,
    sourceUrl,
    sourceHash: hash,
  };
  await db.$transaction([
    db.vote.upsert({ where: { id }, create: { id, ...data }, update: data }),
    db.votePosition.deleteMany({ where: { voteId: id } }),
    db.votePosition.createMany({ data: [...positions.values()].map((p) => ({ voteId: id, ...p })) }),
  ]);
  return { unknownMembers };
}

async function lookups(db: Db, congress: number, by: "bioguide" | "lis"): Promise<Lookups> {
  const members = await db.member.findMany({ select: { bioguideId: true, lisId: true } });
  if (members.length === 0) throw new Error("No members in the database yet: run the members job first");
  const map = new Map<string, string>();
  for (const m of members) {
    if (by === "bioguide") map.set(m.bioguideId, m.bioguideId);
    else if (m.lisId) map.set(m.lisId, m.bioguideId);
  }
  const bills = await db.bill.findMany({ where: { congressNumber: congress }, select: { id: true } });
  return { memberId: (ref) => map.get(ref), billIds: new Set(bills.map((b) => b.id)) };
}

interface Source {
  chamber: "HOUSE" | "SENATE";
  name: string;
  key: (session: number, roll: number) => string;
  url: (session: number, roll: number) => string;
  validate: (body: Buffer) => boolean;
  parse: (xml: string) => ParsedVote;
}

/**
 * Loads one roll call. Rolls already in the database are left alone unless
 * they are recent (`recheck`) or a reparse was asked for. Returns "missing"
 * when the roll does not exist upstream.
 */
async function loadRoll(
  db: Db,
  opts: JobOptions,
  src: Source,
  session: number,
  roll: number,
  inDb: boolean,
  recheck: boolean,
  look: Lookups,
  stats: Record<string, number>,
): Promise<"ok" | "missing"> {
  if (inDb && !recheck && !opts.reparse) {
    stats.known++;
    return "ok";
  }
  const url = src.url(session, roll);
  const raw = await fetchRaw(db, src.name, src.key(session, roll), url, {
    offline: opts.offline,
    preferStored: !recheck,
    validate: src.validate,
  });
  if (!raw) return "missing";
  if (inDb && !raw.changed && !opts.reparse) {
    stats.known++;
    return "ok";
  }
  try {
    const vote = src.parse((await raw.read()).toString("utf8"));
    const res = await saveVote(db, vote, url, raw.sha256, look);
    stats.written++;
    stats.unknownMembers += res.unknownMembers;
  } catch (err) {
    stats.failed++;
    opts.log(`${src.name}: failed on ${src.key(session, roll)}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return "ok";
}

async function rollsInDb(db: Db, congress: number, chamber: "HOUSE" | "SENATE", session: number): Promise<Set<number>> {
  const rows = await db.vote.findMany({
    where: { congressNumber: congress, chamber, session },
    select: { rollNumber: true },
  });
  return new Set(rows.map((r) => r.rollNumber));
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/**
 * House roll calls from the Clerk. There is no index, so rolls are walked in
 * order until two in a row are missing.
 */
export const houseVotesJob: Job = async (db, opts) => {
  await ensureCongress(db, opts.congress);
  const look = await lookups(db, opts.congress, "bioguide");
  const src: Source = {
    chamber: "HOUSE",
    name: "house-votes",
    key: (session, roll) => `${sessionYear(opts.congress, session)}/roll${pad(roll, 3)}.xml`,
    url: (session, roll) =>
      `https://clerk.house.gov/evs/${sessionYear(opts.congress, session)}/roll${pad(roll, 3)}.xml`,
    validate: isHouseVote,
    parse: parseHouseVote,
  };
  const stats = { written: 0, known: 0, failed: 0, unknownMembers: 0 };

  for (const session of sessionsStarted(opts.congress)) {
    const inDb = await rollsInDb(db, opts.congress, "HOUSE", session);
    const lastKnown = Math.max(0, ...inDb);
    let misses = 0;
    let roll = 0;
    while (misses < 2) {
      roll++;
      const recheck = roll > lastKnown - RECHECK_RECENT;
      let res: "ok" | "missing";
      try {
        res = await loadRoll(db, opts, src, session, roll, inDb.has(roll), recheck, look, stats);
      } catch (err) {
        // Since the end of 2026 the Clerk answers a roll call that does not exist with "HTTP 500, the vote file could
        // not be read" where it used to say 404. Past the last roll on record that is the end of the list, not a failure.
        if (roll <= lastKnown || !/HTTP 500/.test(String(err))) throw err;
        res = "missing";
      }
      misses = res === "missing" ? misses + 1 : 0;
      if (res === "ok" && roll % 100 === 0) opts.log(`house-votes: session ${session} roll ${roll}...`);
    }
    opts.log(`house-votes: session ${session} complete through roll ${roll - 2}`);
  }
  return stats;
};

/** Senate roll calls, using the per-session vote menu as the index. */
export const senateVotesJob: Job = async (db, opts) => {
  await ensureCongress(db, opts.congress);
  const look = await lookups(db, opts.congress, "lis");
  const dir = (session: number) => `vote${opts.congress}${session}`;
  const file = (session: number, roll: number) => `vote_${opts.congress}_${session}_${pad(roll, 5)}.xml`;
  const src: Source = {
    chamber: "SENATE",
    name: "senate-votes",
    key: (session, roll) => `${dir(session)}/${file(session, roll)}`,
    url: (session, roll) =>
      `https://www.senate.gov/legislative/LIS/roll_call_votes/${dir(session)}/${file(session, roll)}`,
    validate: isSenateVote,
    parse: parseSenateVote,
  };
  const stats = { written: 0, known: 0, failed: 0, unknownMembers: 0, missing: 0 };

  for (const session of sessionsStarted(opts.congress)) {
    const menuKey = `menu/vote_menu_${opts.congress}_${session}.xml`;
    const menu = await fetchRaw(
      db,
      "senate-votes",
      menuKey,
      `https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${opts.congress}_${session}.xml`,
      { offline: opts.offline, validate: (b) => b.toString("utf8", 0, 600).includes("<vote_summary") },
    );
    if (!menu) {
      opts.log(`senate-votes: no vote menu for session ${session} yet`);
      continue;
    }
    const rolls = parseSenateVoteMenu((await menu.read()).toString("utf8"));
    const recheckFrom = rolls.length ? rolls[Math.max(0, rolls.length - RECHECK_RECENT)] : 0;
    const inDb = await rollsInDb(db, opts.congress, "SENATE", session);
    let done = 0;
    for (const roll of rolls) {
      const res = await loadRoll(db, opts, src, session, roll, inDb.has(roll), roll >= recheckFrom, look, stats);
      if (res === "missing") stats.missing++;
      if (++done % 100 === 0) opts.log(`senate-votes: session ${session} ${done}/${rolls.length}...`);
    }
    opts.log(`senate-votes: session ${session} complete, ${rolls.length} roll calls listed`);
  }
  return stats;
};

/** Re-links votes to bills that were ingested after the vote was (or vice versa). */
export async function relinkVotes(db: Db, congress: number): Promise<number> {
  const billIds = new Set(
    (await db.bill.findMany({ where: { congressNumber: congress }, select: { id: true } })).map((b) => b.id),
  );
  const unlinked = await db.vote.findMany({
    where: { congressNumber: congress, billId: null, measureRef: { not: null } },
    select: { id: true, measureRef: true },
  });
  let linked = 0;
  for (const v of unlinked) {
    const m = parseMeasureRef(v.measureRef);
    if (!m) continue;
    const id = billId(congress, m.type, m.number);
    if (!billIds.has(id)) continue;
    await db.vote.update({ where: { id: v.id }, data: { billId: id } });
    linked++;
  }
  return linked;
}
