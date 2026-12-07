import { congressRange } from "../../lib/congress";
import { parseLegislators, type ParsedMember } from "../parsers/legislators";
import { fetchRaw } from "../raw";
import { type Job, type JobStats } from "./shared";

const BASE = "https://unitedstates.github.io/congress-legislators";

/**
 * Members and their terms, from the unitedstates/congress-legislators project.
 * Loads everyone currently serving plus anyone who served since the start of
 * the Congress before the target one, so votes and sponsorships by people who
 * have since left still resolve.
 */
export const membersJob: Job = async (db, opts): Promise<JobStats> => {
  const servedSince = congressRange(opts.congress - 1).start;
  const files = [
    { key: "legislators-current.json", current: true },
    { key: "legislators-historical.json", current: false },
  ];

  const parsed = new Map<string, { member: ParsedMember; inOffice: boolean }>();
  let changed = false;
  for (const f of files) {
    const raw = await fetchRaw(db, "legislators", f.key, `${BASE}/${f.key}`, { offline: opts.offline });
    if (!raw) throw new Error(`Could not fetch ${f.key}`);
    changed ||= raw.changed;
    const members = parseLegislators((await raw.read()).toString("utf8"), f.current ? undefined : servedSince);
    for (const m of members) {
      // The current file wins if someone appears in both.
      if (f.current || !parsed.has(m.bioguideId)) parsed.set(m.bioguideId, { member: m, inOffice: f.current });
    }
  }

  // Skip only when the files are unchanged and everyone they describe is already
  // loaded. An earlier target Congress widens the cutoff, which can add people
  // even though the files themselves have not changed.
  const have = new Set((await db.member.findMany({ select: { bioguideId: true } })).map((m) => m.bioguideId));
  const complete = [...parsed.keys()].every((id) => have.has(id));
  if (!changed && !opts.reparse && complete) {
    opts.log("members: source files unchanged, nothing to do");
    return { members: have.size, changed: false };
  }

  let terms = 0;
  for (const { member: m, inOffice } of parsed.values()) {
    const data = {
      lisId: m.lisId,
      firstName: m.firstName,
      lastName: m.lastName,
      fullName: m.fullName,
      birthday: m.birthday,
      party: m.party,
      state: m.state,
      district: m.district,
      chamber: m.chamber,
      senateClass: m.senateClass,
      inOffice,
      officialUrl: m.officialUrl,
      phone: m.phone,
      contactForm: m.contactForm,
      fecIds: m.fecIds,
      govtrackId: m.govtrackId,
      icpsrId: m.icpsrId,
    };
    await db.$transaction([
      db.member.upsert({ where: { bioguideId: m.bioguideId }, create: { bioguideId: m.bioguideId, ...data }, update: data }),
      db.term.deleteMany({ where: { memberId: m.bioguideId } }),
      db.term.createMany({ data: m.terms.map((t) => ({ memberId: m.bioguideId, ...t })) }),
    ]);
    terms += m.terms.length;
  }

  // Anyone still flagged in office who is no longer in the current file has left.
  const currentIds = [...parsed.values()].filter((p) => p.inOffice).map((p) => p.member.bioguideId);
  const departed = await db.member.updateMany({
    where: { inOffice: true, bioguideId: { notIn: currentIds } },
    data: { inOffice: false },
  });

  opts.log(`members: ${parsed.size} people (${currentIds.length} in office), ${terms} terms`);
  return { members: parsed.size, inOffice: currentIds.length, terms, departed: departed.count, changed: true };
};
