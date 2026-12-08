import { billId, congressRange } from "../../lib/congress";
import { billNamer, parseCrecDay, parseCrecSitemap, parseTurns, remarkFrom } from "../parsers/crec";
import { fetchRaw } from "../raw";
import type { Job } from "./shared";

const SITE = "https://www.govinfo.gov";
/** A day's Record is corrected for a while after it is printed; after this long the stored copy is used. */
const SETTLED_DAYS = 30;

/**
 * What members said on the floor about bills, from the Congressional Record.
 *
 * GovInfo publishes, for each day, a list of the Record's parts with who spoke
 * in each and which bills its heading names. For every part about a bill in
 * the database, the part's text is fetched and split into each member's turns,
 * and the opening of each member's first turn of any length is kept.
 *
 * House debate must stay on the bill, so every such turn counts. A debate on
 * the rule for taking up several bills is matched to the rule alone. Senators may
 * speak on anything while a bill is pending, and statements printed in the
 * Extensions of Remarks are filed under loose headings, so there a turn counts
 * only when it names the bill, and the excerpt opens where it does.
 */
export const floorRemarksJob: Job = async (db, opts) => {
  const { start, end } = congressRange(opts.congress);
  const from = start.toISOString().slice(0, 10);
  const to = end.toISOString().slice(0, 10);
  const today = new Date();
  const settledBefore = new Date(today.getTime() - SETTLED_DAYS * 86_400_000).toISOString().slice(0, 10);

  const bills = new Map(
    (await db.bill.findMany({ where: { congressNumber: opts.congress }, select: { id: true, type: true, number: true, title: true } })).map((b) => [b.id, b]),
  );
  const members = new Set((await db.member.findMany({ select: { bioguideId: true } })).map((m) => m.bioguideId));

  const stats = { days: 0, partsRead: 0, remarks: 0, billLinks: 0, failed: 0 };
  for (let year = start.getUTCFullYear(); year <= Math.min(end.getUTCFullYear(), today.getUTCFullYear()); year++) {
    const sitemap = await fetchRaw(db, "crec", `sitemap-${year}.xml`, `${SITE}/sitemap/CREC_${year}_sitemap.xml`, { offline: opts.offline });
    if (!sitemap) continue;
    const days = parseCrecSitemap((await sitemap.read()).toString("utf8")).filter((d) => d >= from && d < to);

    for (const day of days) {
      try {
        const raw = await fetchRaw(db, "crec", `${day}/mods.xml`, `${SITE}/metadata/pkg/CREC-${day}/mods.xml`, {
          offline: opts.offline,
          preferStored: day < settledBefore,
          validate: (body) => body.includes("<mods"),
        });
        if (!raw) continue;
        stats.days++;
        const remarks = [];
        const links = [];
        for (const part of parseCrecDay((await raw.read()).toString("utf8"))) {
          // The day's closing orders name pending bills but are not debate.
          if (!/^(HOUSE|SENATE|EXTENSIONS)$/.test(part.section) || /^ORDERS? (FOR|OF) /i.test(part.title)) continue;
          let about = part.bills.flatMap((b) => {
            const bill = b.congress === opts.congress ? bills.get(billId(b.congress, b.type, b.number)) : undefined;
            return bill ? [bill] : [];
          });
          // A debate on the rule for taking up several bills is about the rule, not about each bill it names.
          if (/^PROVIDING FOR (FURTHER )?CONSIDERATION OF /i.test(part.title) && about.some((b) => b.type === "hres")) {
            about = about.filter((b) => b.type === "hres");
          }
          const speakers = part.speakers.filter((s) => members.has(s.bioguideId));
          if (!about.length || !speakers.length) continue;

          const url = `${SITE}/content/pkg/CREC-${day}/html/${part.id}.htm`;
          const text = await fetchRaw(db, "crec", `${day}/${part.id}.htm`, url, {
            offline: opts.offline,
            preferStored: true,
            validate: (body) => body.includes("<pre"),
          });
          if (!text) continue;
          stats.partsRead++;
          for (const { bioguideId, turns } of parseTurns((await text.read()).toString("utf8"), speakers)) {
            // Usually one excerpt serves every bill the part is about; a senator may speak to each bill in a different place.
            const found = new Map<string, { words: number; bills: string[] }>();
            for (const bill of about) {
              const remark = remarkFrom(turns, part.section === "HOUSE" ? undefined : billNamer(bill));
              if (!remark) continue;
              const same = found.get(remark.excerpt) ?? { words: remark.words, bills: [] };
              same.bills.push(bill.id);
              found.set(remark.excerpt, same);
            }
            let n = 0;
            for (const [excerpt, { words, bills: named }] of found) {
              const id = `${part.id}:${bioguideId}${n++ ? `:${n}` : ""}`;
              remarks.push({
                id, memberId: bioguideId, date: new Date(`${day}T00:00:00Z`), section: part.section, title: part.title,
                citation: part.citation, url, excerpt, words,
              });
              for (const b of named) links.push({ remarkId: id, billId: b });
            }
          }
        }
        await db.$transaction([
          db.remark.deleteMany({ where: { date: new Date(`${day}T00:00:00Z`) } }),
          db.remark.createMany({ data: remarks }),
          db.remarkBill.createMany({ data: links }),
        ]);
        stats.remarks += remarks.length;
        stats.billLinks += links.length;
        if (stats.days % 25 === 0) opts.log(`floor remarks: ${stats.days} days, ${stats.remarks} remarks so far`);
      } catch (err) {
        stats.failed++;
        opts.log(`floor remarks: failed on ${day}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return stats;
};
