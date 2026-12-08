import { billId, congressStartYear } from "../../lib/congress";
import { parseLobbyingPage } from "../parsers/lobbying";
import { fetchRaw } from "../raw";
import type { Job } from "./shared";

const API = "https://lda.gov/api/v1/filings/";
const PAGE = 25;

/**
 * Quarterly lobbying reports that name a bill by number, from lda.gov. A
 * report says who paid for the lobbying, who did it, how much was spent and
 * what it was about; it does not say which members were lobbied.
 *
 * Only the original report for each quarter is read, not later amendments.
 * Reports that name no bill in the database are skipped. A bill number is
 * matched to the Congress sitting in the report's year, and ignored when that
 * bill had not been introduced by the end of the quarter.
 *
 * The site allows 15 requests a minute without a key and 120 with one (set
 * LDA_API_KEY), and a quarter is about 900 requests, so this job is not part
 * of `all`. Pages already stored are not fetched again, so a stopped run picks
 * up where it left off.
 */
export const lobbyingJob: Job = async (db, opts) => {
  const first = congressStartYear(opts.congress);
  const now = new Date();
  const key = process.env.LDA_API_KEY;
  const request = {
    headers: key ? { Authorization: `Token ${key}` } : undefined,
    minIntervalMs: key ? 600 : 4200,
    accept: "application/json",
  };
  const bills = new Map(
    (await db.bill.findMany({ where: { congressNumber: opts.congress }, select: { id: true, introducedDate: true } })).map((b) => [b.id, b.introducedDate]),
  );

  const stats = { pages: 0, reportsRead: 0, reportsKept: 0, billsNamed: 0 };
  for (const year of [first, first + 1]) {
    for (const quarter of [1, 2, 3, 4]) {
      const quarterEnd = new Date(Date.UTC(year, quarter * 3, 0));
      // Reports are due 20 days after the quarter ends; before it ends there is nothing to read.
      if (quarterEnd > now) continue;
      for (let page = 1; ; page++) {
        const url = `${API}?filing_year=${year}&filing_type=Q${quarter}&ordering=dt_posted&page_size=${PAGE}&page=${page}`;
        const rawKey = `${year}/Q${quarter}/page-${String(page).padStart(4, "0")}.json`;
        let raw = await fetchRaw(db, "lda", rawKey, url, { ...request, offline: opts.offline, preferStored: true });
        if (!raw) break;
        let parsed = parseLobbyingPage((await raw.read()).toString("utf8"));
        // The last page stored may have filled up, or gained a successor, since it was fetched.
        if (!parsed.more && !opts.offline && !raw.changed) {
          raw = await fetchRaw(db, "lda", rawKey, url, request);
          if (!raw) break;
          parsed = parseLobbyingPage((await raw.read()).toString("utf8"));
        }
        stats.pages++;
        stats.reportsRead += parsed.reports.length;

        for (const report of parsed.reports) {
          const named = report.mentions
            .map((m) => billId(opts.congress, m.type, m.number))
            .filter((id) => {
              const introduced = bills.get(id);
              return introduced !== undefined && (!introduced || introduced <= quarterEnd);
            });
          if (!named.length) continue;
          const { mentions: _mentions, id, ...data } = report;
          void _mentions;
          await db.$transaction([
            db.lobbyingFiling.upsert({ where: { id }, create: { id, ...data }, update: data }),
            db.lobbyingBill.deleteMany({ where: { filingId: id } }),
            db.lobbyingBill.createMany({ data: named.map((b) => ({ filingId: id, billId: b })) }),
          ]);
          stats.reportsKept++;
          stats.billsNamed += named.length;
        }
        if (stats.pages % 50 === 0) opts.log(`lobbying: ${year} Q${quarter} page ${page}, ${stats.reportsKept} reports kept so far`);
        if (!parsed.more) break;
      }
    }
  }
  return stats;
};
