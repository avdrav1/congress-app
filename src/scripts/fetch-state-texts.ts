/**
 * Fetches the full text of state bills for which Open States holds only an
 * amendment, from the state's own site, so they can be summarized as bills.
 *
 *   pnpm texts:states [--limit N] [--year YYYY] [--state GA]
 *
 * Takes the same bills the summary job does: ones that passed a chamber or
 * became law. For each whose stored words are an amendment, it downloads the
 * newest full version the state lists (chosen when the state was loaded),
 * reads the words out of the PDF or page, and keeps them in StateBillFullText.
 * A summary written from the amendment is removed, so the bill is summarized
 * again from the full text.
 *
 * Needs `pdftotext` (poppler). Safe to stop and re-run: a version already
 * fetched is not fetched again.
 */
import "dotenv/config";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { db } from "../lib/db";
import { fetchPolite } from "../ingest/http";
import { cleanPdfText, htmlToText } from "../lib/state-text";

// Some state sites send their certificate without the intermediate that signed it, which browsers
// fetch for themselves. The intermediates kept here are public ones that chain to roots already trusted.
const intermediates = readFileSync(path.join(__dirname, "../ingest/certs/intermediates.crt"), "utf8").match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
// Node 22.19 and later; the installed type definitions do not list these two yet.
const trust = tls as typeof tls & { getCACertificates(kind: "default"): string[]; setDefaultCACertificates(certs: string[]): void };
trust.setDefaultCACertificates([...trust.getCACertificates("default"), ...intermediates]);

/** Shorter than this and the download was an error page or a scanned image, not a bill. (The summary job has its own, higher floor.) */
const MIN_CHARS = 200;

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function pdfToText(pdf: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("pdftotext", ["-enc", "UTF-8", "-", "-"], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", (e) => reject(new Error(`pdftotext could not be run: ${e.message}`)));
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out).toString("utf8")) : reject(new Error(`pdftotext failed: ${err.trim().slice(0, 200)}`))));
    child.stdin.on("error", () => {});
    child.stdin.end(pdf);
  });
}

/** The words of a downloaded bill, whichever of the two forms it came in. */
async function readDocument(body: Buffer): Promise<string> {
  if (body.subarray(0, 1024).includes("%PDF-")) return cleanPdfText(await pdfToText(body));
  return htmlToText(body.toString("utf8"));
}

async function main() {
  const limit = Number(arg("limit") ?? 5000);
  const state = arg("state")?.toUpperCase() ?? null;
  const since = arg("year") ? new Date(Date.UTC(Number(arg("year")), 0, 1)) : null;

  // A summary whose source was the amendment describes the amendment, not the bill.
  const removed = await db.$executeRaw`
    delete from "StateBillSummary" s using "StateBillText" t
    where t."billId" = s."billId" and t.amendment and s."textUrl" is not distinct from t.url`;
  if (removed) console.log(`Removed ${removed} summaries that were written from an amendment`);

  const bills = await db.$queryRaw<{ id: string; url: string; note: string | null }[]>`
    select b.id, t."fullUrl" as url, t."fullNote" as note
    from "StateBill" b join "StateBillText" t on t."billId" = b.id
    where b.kind = 'bill' and t.amendment and t."fullUrl" is not null
      and (b."becameLawDate" is not null or b."signedDate" is not null or b."passedLowerDate" is not null or b."passedUpperDate" is not null)
      and (${state}::text is null or b.state = ${state})
      and (${since}::date is null or b."introducedDate" >= ${since} or b."latestActionDate" >= ${since})
      and not exists (select 1 from "StateBillFullText" f where f."billId" = b.id and f.url = t."fullUrl")
    order by b."latestActionDate" desc, b.id
    limit ${limit}`;
  console.log(`${bills.length} state bill(s) whose full text to fetch`);

  const stats = { fetched: 0, missing: 0, unreadable: 0, failed: 0 };
  for (const b of bills) {
    try {
      const res = await fetchPolite(b.url, { retries: 2, timeoutMs: 60_000, minIntervalMs: 1000 });
      if (!res.body) {
        stats.missing++;
        console.error(`  ${b.id}: not found at ${b.url}`);
        continue;
      }
      const text = (await readDocument(res.body)).replace(/\u0000/g, "");
      if (text.length < MIN_CHARS) {
        stats.unreadable++;
        console.error(`  ${b.id}: only ${text.length} characters could be read from ${b.url}`);
        continue;
      }
      await db.stateBillFullText.upsert({
        where: { billId: b.id },
        create: { billId: b.id, url: b.url, note: b.note, text },
        update: { url: b.url, note: b.note, text, fetchedAt: new Date() },
      });
      stats.fetched++;
      if (stats.fetched % 25 === 0) console.log(`  ${stats.fetched} fetched`);
    } catch (err) {
      stats.failed++;
      console.error(`  ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.log(JSON.stringify({ removedSummaries: removed, ...stats }));
  await db.$disconnect();
  process.exit(stats.failed && !stats.fetched ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
