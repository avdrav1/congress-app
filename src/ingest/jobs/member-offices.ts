import { parseDistrictOffices } from "../parsers/offices";
import { fetchRaw } from "../raw";
import { chunk, type Job, type JobStats } from "./shared";

const URL = "https://unitedstates.github.io/congress-legislators/legislators-district-offices.json";

/**
 * Members' offices outside Washington and their phone numbers, from the
 * unitedstates/congress-legislators project. Runs after `members`. The list is
 * replaced whole, so an office that closes disappears.
 */
export const memberOfficesJob: Job = async (db, opts): Promise<JobStats> => {
  const raw = await fetchRaw(db, "legislators", "legislators-district-offices.json", URL, { offline: opts.offline });
  if (!raw) throw new Error("Could not fetch legislators-district-offices.json");
  const have = await db.memberOffice.count();
  if (!raw.changed && !opts.reparse && have > 0) {
    opts.log("member-offices: source file unchanged, nothing to do");
    return { offices: have, changed: false };
  }

  const known = new Set((await db.member.findMany({ select: { bioguideId: true } })).map((m) => m.bioguideId));
  const offices = parseDistrictOffices((await raw.read()).toString("utf8")).filter((o) => known.has(o.memberId));
  await db.$transaction([db.memberOffice.deleteMany(), ...chunk(offices, 500).map((data) => db.memberOffice.createMany({ data }))]);

  const members = new Set(offices.map((o) => o.memberId)).size;
  opts.log(`member-offices: ${offices.length} offices for ${members} members`);
  return { offices: offices.length, members, changed: true };
};
