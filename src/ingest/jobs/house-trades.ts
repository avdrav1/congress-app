import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { congressStartYear } from "../../lib/congress";
import { isElectronic, parseFdIndex, parsePtrText } from "../parsers/ptr";
import { fetchRaw } from "../raw";
import { zipEntries, type Job } from "./shared";

const run = promisify(execFile);
const BASE = "https://disclosures-clerk.house.gov/public_disc";

/** The words of a PDF, laid out as on the page. Needs `pdftotext`, from the poppler tools. */
async function pdfText(file: string): Promise<string> {
  try {
    const { stdout } = await run("pdftotext", ["-layout", file, "-"], { maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("house-trades needs the pdftotext command. Install poppler (poppler-utils on Debian and Ubuntu).");
    }
    throw err;
  }
}

const letters = (s: string) => s.normalize("NFD").replace(/[^A-Za-z]/g, "").toLowerCase();

/**
 * Stock trades House members reported in periodic transaction reports, from
 * the Clerk of the House. Only reports filed electronically are read: those
 * filed on paper are scanned images, and are recorded with a link but no
 * trades. Senators file with the Senate, which this job does not cover.
 *
 * A report never changes once filed, so each is fetched once. Runs after
 * `members`.
 */
export const houseTradesJob: Job = async (db, opts) => {
  const first = congressStartYear(opts.congress);
  const years = [first, first + 1].filter((y) => y <= new Date().getUTCFullYear());
  const terms = await db.term.findMany({
    where: { chamber: "HOUSE", endDate: { gte: new Date(Date.UTC(first, 0, 1)) } },
    select: { memberId: true, state: true, district: true, startDate: true, endDate: true, member: { select: { lastName: true } } },
  });
  const done = new Set((await db.tradeReport.findMany({ where: { year: { in: years } }, select: { docId: true } })).map((r) => r.docId));

  const stats = { reports: 0, alreadyStored: 0, onPaper: 0, trades: 0, noMember: 0, noTradesRead: 0, failed: 0 };
  for (const year of years) {
    const index = await fetchRaw(db, "house-fd", `${year}FD.zip`, `${BASE}/financial-pdfs/${year}FD.zip`, { offline: opts.offline, noCompress: true });
    if (!index) continue;
    let xml = "";
    for await (const entry of zipEntries(index.file, ".xml")) xml = entry.data.toString("utf8");

    for (const row of parseFdIndex(xml)) {
      if (row.filingType !== "P" || !row.filedDate) continue;
      if (done.has(row.docId) && !opts.reparse) {
        stats.alreadyStored++;
        continue;
      }
      // The index names the filer and their seat; the member is whoever held that seat on the day.
      const when = row.filedDate.getTime();
      const last = letters(row.last);
      const term = terms.find(
        (t) =>
          t.state === row.state &&
          (t.district ?? 0) === row.district &&
          t.startDate.getTime() <= when &&
          when <= t.endDate.getTime() &&
          (letters(t.member.lastName).includes(last) || last.includes(letters(t.member.lastName))),
      );
      if (!term) {
        stats.noMember++;
        continue;
      }
      const electronic = isElectronic(row.docId);
      const url = `${BASE}/ptr-pdfs/${year}/${row.docId}.pdf`;
      const report = { memberId: term.memberId, year, filedDate: row.filedDate, electronic, url };
      try {
        let trades: ReturnType<typeof parsePtrText> = [];
        if (electronic) {
          const raw = await fetchRaw(db, "house-ptr", `${year}/${row.docId}.pdf`, url, {
            offline: opts.offline,
            preferStored: true,
            noCompress: true,
            validate: (body) => body.subarray(0, 5).toString("latin1") === "%PDF-",
          });
          if (!raw) {
            stats.failed++;
            continue;
          }
          trades = parsePtrText(await pdfText(raw.file));
          if (!trades.length) stats.noTradesRead++;
        } else {
          stats.onPaper++;
        }
        await db.$transaction([
          db.tradeReport.upsert({ where: { docId: row.docId }, create: { docId: row.docId, ...report }, update: report }),
          db.stockTrade.deleteMany({ where: { docId: row.docId } }),
          db.stockTrade.createMany({ data: trades.map((t, seq) => ({ ...t, docId: row.docId, seq, memberId: term.memberId })) }),
        ]);
        stats.reports++;
        stats.trades += trades.length;
        if (stats.reports % 100 === 0) opts.log(`house-trades: ${stats.reports} reports read...`);
      } catch (err) {
        if (err instanceof Error && err.message.includes("pdftotext command")) throw err;
        stats.failed++;
        opts.log(`house-trades: failed on ${row.docId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return stats;
};
