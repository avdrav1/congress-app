import { parseCommitteeSeats } from "../parsers/committees";
import { fetchRaw } from "../raw";
import { type Job, type JobStats } from "./shared";

const BASE = "https://unitedstates.github.io/congress-legislators";

/**
 * Who sits on which full committee today, from the
 * unitedstates/congress-legislators project. The source only describes the
 * present, so the table is replaced on each change. Runs after `members`.
 */
export const committeesJob: Job = async (db, opts): Promise<JobStats> => {
  const keys = ["committees-current.json", "committee-membership-current.json"];
  const texts: string[] = [];
  let changed = false;
  for (const key of keys) {
    const raw = await fetchRaw(db, "legislators", key, `${BASE}/${key}`, { offline: opts.offline });
    if (!raw) throw new Error(`Could not fetch ${key}`);
    changed ||= raw.changed;
    texts.push((await raw.read()).toString("utf8"));
  }
  const have = await db.committeeSeat.count();
  if (!changed && !opts.reparse && have > 0) {
    opts.log("committees: source files unchanged, nothing to do");
    return { seats: have, changed: false };
  }

  const known = new Set((await db.member.findMany({ select: { bioguideId: true } })).map((m) => m.bioguideId));
  const seats = parseCommitteeSeats(texts[0], texts[1]).filter((s) => known.has(s.memberId));
  await db.$transaction([db.committeeSeat.deleteMany({}), db.committeeSeat.createMany({ data: seats })]);
  opts.log(`committees: ${seats.length} seats on ${new Set(seats.map((s) => s.committeeId)).size} committees`);
  return { seats: seats.length, changed: true };
};
