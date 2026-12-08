import { enactedDates } from "../../lib/laws";
import { lawCitationQuery, parseDistrictSpending, parseRulesPage, parseTrackingCodes } from "../parsers/after-law";
import { fetchRaw } from "../raw";
import type { Job } from "./shared";

const REGISTER = "https://www.federalregister.gov/api/v1/documents.json";
const SPENDING = "https://api.usaspending.gov/api/v2";

/**
 * Rules and proposed rules in the Federal Register that cite a law of this
 * Congress by its public law number. Citing a law is not the same as carrying
 * it out: an agency also cites laws it is only describing.
 */
export const lawRulesJob: Job = async (db, opts) => {
  const laws = await db.bill.findMany({
    where: { congressNumber: opts.congress, lawNumber: { not: null }, lawType: "Public Law" },
    select: { id: true, lawNumber: true },
  });
  const stats = { laws: laws.length, lawsCited: 0, rules: 0, failed: 0 };
  for (const law of laws) {
    try {
      const query = new URLSearchParams({ "conditions[term]": lawCitationQuery(law.lawNumber!), per_page: "1000", order: "newest" });
      for (const type of ["RULE", "PRORULE"]) query.append("conditions[type][]", type);
      for (const field of ["document_number", "type", "title", "abstract", "publication_date", "agencies", "html_url"]) query.append("fields[]", field);

      const rules = [];
      let url: string | null = `${REGISTER}?${query}`;
      for (let page = 1; url && page <= 20; page++) {
        const raw = await fetchRaw(db, "federalregister", `${law.lawNumber}/page-${page}.json`, url, { offline: opts.offline, accept: "application/json" });
        if (!raw) break;
        const parsed = parseRulesPage((await raw.read()).toString("utf8"));
        rules.push(...parsed.rules);
        url = parsed.nextUrl;
      }
      await db.$transaction([
        ...rules.map(({ id, ...data }) => db.regulation.upsert({ where: { id }, create: { id, ...data }, update: data })),
        db.regulationLaw.deleteMany({ where: { billId: law.id } }),
        db.regulationLaw.createMany({ data: [...new Set(rules.map((r) => r.id))].map((regulationId) => ({ regulationId, billId: law.id })) }),
      ]);
      if (rules.length) stats.lawsCited++;
      stats.rules += rules.length;
    } catch (err) {
      stats.failed++;
      opts.log(`law rules: failed on ${law.lawNumber}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return stats;
};

/**
 * Spending by congressional district under the laws the Treasury tracks
 * separately: mostly emergency, disaster and infrastructure laws. Money keeps
 * going out for years, so this reads every such law in the database, whichever
 * Congress passed it. Most laws are not tracked this way and have no figures.
 *
 * Amounts are awards (contracts, grants, loans and direct payments) by where
 * the work is done, on today's district lines.
 */
export const lawSpendingJob: Job = async (db, opts) => {
  const codesRaw = await fetchRaw(db, "usaspending", "def-codes.json", `${SPENDING}/references/def_codes/`, { offline: opts.offline, accept: "application/json" });
  if (!codesRaw) return { laws: 0 };
  const codes = parseTrackingCodes((await codesRaw.read()).toString("utf8"));
  const laws = await db.bill.findMany({
    where: { lawNumber: { in: [...codes.keys()] }, lawType: "Public Law" },
    select: { id: true, lawNumber: true, latestActionDate: true },
  });

  const enacted = await enactedDates(db, laws.map((l) => l.id));
  const now = new Date();
  const stats = { trackedLaws: codes.size, laws: laws.length, withSpending: 0, rows: 0, failed: 0 };
  for (const law of laws) {
    try {
      const mine = codes.get(law.lawNumber!)!;
      // Fiscal years run from October: start with the one the law was signed in.
      const signed = enacted.get(law.id) ?? law.latestActionDate ?? now;
      const startYear = signed.getUTCFullYear() - (signed.getUTCMonth() >= 9 ? 0 : 1);
      const raw = await fetchRaw(db, "usaspending", `district/${law.lawNumber}.json`, `${SPENDING}/search/spending_by_geography/`, {
        offline: opts.offline,
        accept: "application/json",
        json: {
          scope: "place_of_performance",
          geo_layer: "district",
          spending_level: "awards",
          filters: { def_codes: mine, time_period: [{ start_date: `${startYear}-10-01`, end_date: `${now.getUTCFullYear() + 1}-09-30` }] },
        },
      });
      if (!raw) continue;
      const rows = parseDistrictSpending((await raw.read()).toString("utf8")).filter((r) => r.obligated !== BigInt(0) || r.outlays !== BigInt(0));
      await db.$transaction([
        db.lawSpending.deleteMany({ where: { billId: law.id } }),
        db.lawSpending.createMany({ data: rows.map((r) => ({ billId: law.id, ...r })) }),
        db.lawSpendingRead.upsert({ where: { billId: law.id }, create: { billId: law.id, codes: mine, readAt: now }, update: { codes: mine, readAt: now } }),
      ]);
      if (rows.length) stats.withSpending++;
      stats.rows += rows.length;
    } catch (err) {
      stats.failed++;
      opts.log(`law spending: failed on ${law.lawNumber}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return stats;
};
