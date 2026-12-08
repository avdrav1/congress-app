import { congressRange } from "../../lib/congress";
import { foldName, parseHearingRecord, parseHearingSitemap, parseTranscript, type RosterMember } from "../parsers/hearings";
import { fetchRaw } from "../raw";
import { chunk, type Job } from "./shared";

const SITE = "https://www.govinfo.gov";
const countWords = (text: string) => (text.match(/\S+/g) ?? []).length;

/**
 * Committee hearing transcripts from GovInfo: who was listed as present, who
 * the witnesses were, and every turn of the transcript, so the site can search
 * what was said.
 *
 * A printed transcript does not change, so each is fetched once. Transcripts
 * are printed weeks or months after a hearing, so the newest hearings are
 * missing until they appear.
 *
 * A turn is attributed to a member only when its label can mean one member:
 * someone on the committee's roster, or a member of that chamber named on the
 * transcript's own "Present:" line. Everyone else keeps the label as printed.
 */
export const hearingsJob: Job = async (db, opts) => {
  const { start, end } = congressRange(opts.congress);
  const today = new Date();
  const known = new Set((await db.member.findMany({ select: { bioguideId: true } })).map((m) => m.bioguideId));
  const terms = await db.term.findMany({
    where: { startDate: { lt: end }, endDate: { gt: start } },
    select: { chamber: true, state: true, startDate: true, endDate: true, member: { select: { bioguideId: true, lastName: true } } },
  });
  const stored = new Set((await db.hearing.findMany({ where: { congressNumber: opts.congress }, select: { id: true } })).map((h) => h.id));

  const stats = { listed: 0, written: 0, alreadyStored: 0, turns: 0, noTranscript: 0, failed: 0 };
  const ids = new Set<string>();
  // A hearing can be printed in the year after the Congress ends.
  for (let year = start.getUTCFullYear(); year <= Math.min(end.getUTCFullYear() + 1, today.getUTCFullYear()); year++) {
    const sitemap = await fetchRaw(db, "chrg", `sitemap-${year}.xml`, `${SITE}/sitemap/CHRG_${year}_sitemap.xml`, { offline: opts.offline });
    if (sitemap) for (const id of parseHearingSitemap((await sitemap.read()).toString("utf8"), opts.congress)) ids.add(id);
  }
  stats.listed = ids.size;

  for (const id of ids) {
    if (stored.has(id) && !opts.reparse) {
      stats.alreadyStored++;
      continue;
    }
    try {
      const url = `${SITE}/content/pkg/${id}/html/${id}.htm`;
      const fetch = { offline: opts.offline, preferStored: true };
      const meta = await fetchRaw(db, "chrg", `${id}/mods.xml`, `${SITE}/metadata/pkg/${id}/mods.xml`, { ...fetch, validate: (b) => b.includes("<mods") });
      const text = await fetchRaw(db, "chrg", `${id}/${id}.htm`, url, { ...fetch, validate: (b) => b.includes("<pre") });
      const record = meta ? parseHearingRecord((await meta.read()).toString("utf8")) : null;
      if (!record || !text) {
        stats.noTranscript++;
        continue;
      }
      const html = (await text.read()).toString("utf8");
      const roster = record.roster.filter((m) => known.has(m.bioguideId));
      let transcript = parseTranscript(html, roster, record.witnesses);

      // The roster GovInfo records can miss members. Add anyone the transcript itself lists as present.
      const held = record.heldDate;
      const extra: RosterMember[] = [];
      if (held && record.chamber !== "JOINT") {
        for (const { name } of transcript.presentNames) {
          if (roster.some((m) => foldName(m.surname) === foldName(name))) continue;
          for (const t of terms) {
            if (t.chamber !== record.chamber || t.startDate > held || t.endDate < held) continue;
            if (foldName(t.member.lastName) !== foldName(name) || extra.some((m) => m.bioguideId === t.member.bioguideId)) continue;
            extra.push({ bioguideId: t.member.bioguideId, surname: t.member.lastName, state: t.state });
          }
        }
      }
      if (extra.length) transcript = parseTranscript(html, [...roster, ...extra], record.witnesses);

      const members = new Map<string, { present: boolean; turns: number; words: number }>();
      const entry = (memberId: string) => {
        let e = members.get(memberId);
        if (!e) members.set(memberId, (e = { present: false, turns: 0, words: 0 }));
        return e;
      };
      for (const memberId of transcript.present) entry(memberId).present = true;
      let words = 0;
      const turns = transcript.turns.map((t, seq) => {
        const n = countWords(t.text);
        words += n;
        if (t.memberId) {
          const e = entry(t.memberId);
          e.turns++;
          e.words += n;
        }
        return { hearingId: id, seq, speaker: t.speaker, memberId: t.memberId, body: t.text };
      });

      const data = {
        congressNumber: opts.congress, chamber: record.chamber, title: record.title, heldDate: record.heldDate,
        committeeCode: record.committeeCode, committeeName: record.committeeName, witnesses: record.witnesses,
        listsPresent: transcript.listsPresent, words, url,
      };
      await db.$transaction([
        db.hearing.deleteMany({ where: { id } }),
        db.hearing.create({ data: { id, ...data } }),
        db.hearingMember.createMany({ data: [...members].map(([memberId, m]) => ({ hearingId: id, memberId, ...m })) }),
        ...chunk(turns, 500).map((rows) => db.hearingTurn.createMany({ data: rows })),
      ]);
      stats.written++;
      stats.turns += turns.length;
      if (stats.written % 100 === 0) opts.log(`hearings: ${stats.written} written...`);
    } catch (err) {
      stats.failed++;
      opts.log(`hearings: failed on ${id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return stats;
};
