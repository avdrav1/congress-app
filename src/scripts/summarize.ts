/**
 * Writes plain-English summaries for bills that have had a roll call vote or
 * become law, newest activity first, skipping any whose latest text already
 * has one.
 *
 *   pnpm summarize [--limit N] [--bill 119-hr-1] [--congress N] [--max-chars N] [--check-over N] [--workers N] [--redo] [--dry-run]
 *
 * Needs Anthropic credentials (ANTHROPIC_API_KEY, or an `ant auth login` profile).
 */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { currentCongress } from "../lib/congress";
import { db } from "../lib/db";
import { billLabel } from "../lib/format";
import { CHECK_OVER_CHARS, PART_CHARS, SINGLE_READ_CHARS, SUMMARY_MODEL, SummaryDeclined, summarizeBill, summarizeLongBill, usage } from "../lib/summarize";
import { billText, billTextParts } from "../ingest/parsers/billtext";
import { fetchRaw, sha256 } from "../ingest/raw";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function latestVersion<T extends { date: Date | null; url: string | null }>(versions: T[]): (T & { url: string }) | null {
  const withText = versions.filter((v): v is T & { url: string } => !!v.url);
  // The enrolled bill, the final text both chambers passed, is published without a date; it is always the newest.
  const at = (v: T) => v.date?.getTime() ?? Infinity;
  withText.sort((a, b) => (at(b) === at(a) ? 0 : at(b) > at(a) ? 1 : -1));
  return withText[0] ?? null;
}

/** This run's row in the log, once there is one. */
let runId: number | null = null;

async function main() {
  const limit = Number(flag("limit") ?? 20);
  // No limit unless one is given. A text too long for one request is read in parts, never cut short;
  // --max-chars skips and lists longer texts instead, to cap what a run can spend.
  const maxChars = Number(flag("max-chars") ?? Number.MAX_SAFE_INTEGER);
  // Texts longer than this are read a second time to check the draft; 0 checks every bill.
  const checkOver = Number(flag("check-over") ?? CHECK_OVER_CHARS);
  const workers = Number(flag("workers") ?? 1);
  const congress = Number(flag("congress") ?? currentCongress());
  const only = flag("bill");
  const dryRun = process.argv.includes("--dry-run");
  // Write again for bills that already have a summary of their latest text, after a change to the prompt.
  const redo = process.argv.includes("--redo");
  if (![limit, maxChars, congress].every((n) => Number.isInteger(n) && n > 0)) {
    console.error("Usage: pnpm summarize [--limit N] [--bill ID] [--congress N] [--max-chars N] [--dry-run]");
    process.exit(2);
  }

  const bills = await db.bill.findMany({
    where: only ? { id: only } : { congressNumber: congress, OR: [{ votes: { some: {} } }, { lawNumber: { not: null } }] },
    orderBy: [{ latestActionDate: "desc" }, { id: "asc" }],
    select: {
      id: true,
      type: true,
      number: true,
      title: true,
      versions: { select: { type: true, date: true, url: true } },
      plain: { select: { textUrl: true } },
    },
  });
  const todo = bills
    .map((b) => ({ bill: b, version: latestVersion(b.versions) }))
    .filter((x) => x.version && (only || (redo ? !!x.bill.plain : x.bill.plain?.textUrl !== x.version.url)));
  console.log(`${todo.length} bill(s) without a summary of their latest text; writing up to ${limit} with ${SUMMARY_MODEL}${dryRun ? " (dry run)" : ""}`);

  const client = dryRun ? null : new Anthropic();
  // Every real run is kept in the log the status page reads, so a run that stops working is seen. One bill by name is not a run.
  const logged = dryRun || only ? null : await db.ingestRun.create({ data: { job: "summaries", congress } });
  runId = logged?.id ?? null;
  let firstFailure = "";
  const stats = { written: 0, inParts: 0, checked: 0, corrected: 0, tooLong: 0, noText: 0, declined: 0, failed: 0 };
  // The limit counts bills sent to the model. A bill skipped for its length or missing text does not use
  // one up, or the same skipped bills would fill every run and nothing newer would be written.
  let sent = 0;
  const one = async ({ bill, version }: (typeof todo)[number]) => {
    const label = billLabel(bill.type, bill.number);
    const v = version!;
    const raw = await fetchRaw(db, "billtext", v.url.split("/").pop()!, v.url, { preferStored: true });
    if (!raw) {
      stats.noText++;
      console.log(`  ${label}: text not found at ${v.url}`);
      return;
    }
    const source = (await raw.read()).toString("utf8");
    const text = billText(source);
    if (text.length > maxChars) {
      stats.tooLong++;
      console.log(`  ${label}: skipped, ${text.length.toLocaleString()} characters is over the ${maxChars.toLocaleString()} limit`);
      return;
    }
    if (sent >= limit) return;
    sent++;
    const parts = text.length > SINGLE_READ_CHARS ? billTextParts(source, PART_CHARS) : null;
    if (!client) {
      console.log(`  ${label}: would summarize "${v.type}", ${text.length.toLocaleString()} characters${parts ? ` in ${parts.length} parts (${parts.map((p) => p.length.toLocaleString()).join(", ")})` : ""}`);
      return;
    }
    try {
      const about = { label, title: bill.title, versionType: v.type };
      const { checked, corrected, ...summary } = parts
        ? await summarizeLongBill(client, { ...about, parts })
        : await summarizeBill(client, { ...about, text }, checkOver);
      if (parts) stats.inParts++;
      if (checked) stats.checked++;
      if (corrected) stats.corrected++;
      const data = {
        ...summary,
        versionType: v.type,
        versionDate: v.date,
        textUrl: v.url,
        textHash: sha256(text),
        model: SUMMARY_MODEL,
        parts: parts?.length ?? 1,
        createdAt: new Date(),
      };
      await db.billSummary.upsert({ where: { billId: bill.id }, create: { billId: bill.id, ...data }, update: data });
      stats.written++;
      console.log(`  ${label}${corrected ? " (corrected on second reading)" : ""}: ${summary.headline}`);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new Error("Anthropic credentials were rejected. Set ANTHROPIC_API_KEY in .env, or run `ant auth login`.");
      } else if (err instanceof SummaryDeclined) {
        stats.declined++;
        console.log(`  ${label}: ${err.message}`);
      } else {
        stats.failed++;
        const said = err instanceof Anthropic.APIError ? `API error ${err.status ?? ""} ${err.message}` : err instanceof Error ? err.message : String(err);
        firstFailure ||= `${label}: ${said}`;
        console.log(`  ${label}: ${said}`);
      }
    }
  };
  // A few at a time: each worker takes the next bill until none are left.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(workers, todo.length) }, async () => { while (next < todo.length && sent < limit) await one(todo[next++]); }));
  console.log(JSON.stringify({ ...stats, tokens: usage }));
  if (runId !== null) {
    const error = stats.failed ? `${stats.failed} of ${stats.failed + stats.written + stats.declined} bills could not be summarized. ${firstFailure}` : null;
    await db.ingestRun.update({ where: { id: runId }, data: { finishedAt: new Date(), ok: !stats.failed, stats: { ...stats, tokens: usage }, error } });
  }
  await db.$disconnect();
  process.exit(stats.failed ? 1 : 0);
}

main().catch(async (err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  if (runId !== null) await db.ingestRun.update({ where: { id: runId }, data: { finishedAt: new Date(), ok: false, error: message } }).catch(() => {});
  await db.$disconnect();
  process.exit(1);
});
