/**
 * Writes plain-English summaries for bills that have had a roll call vote or
 * become law, newest activity first, skipping any whose latest text already
 * has one.
 *
 *   pnpm summarize [--limit N] [--bill 119-hr-1] [--congress N] [--max-chars N] [--dry-run]
 *
 * Needs Anthropic credentials (ANTHROPIC_API_KEY, or an `ant auth login` profile).
 */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { currentCongress } from "../lib/congress";
import { db } from "../lib/db";
import { billLabel } from "../lib/format";
import { SUMMARY_MODEL, SummaryDeclined, summarizeBill } from "../lib/summarize";
import { billText } from "../ingest/parsers/billtext";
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

async function main() {
  const limit = Number(flag("limit") ?? 20);
  // About 100,000 tokens. Longer texts are skipped and listed, never cut short.
  const maxChars = Number(flag("max-chars") ?? 400_000);
  const congress = Number(flag("congress") ?? currentCongress());
  const only = flag("bill");
  const dryRun = process.argv.includes("--dry-run");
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
    .filter((x) => x.version && (only || x.bill.plain?.textUrl !== x.version.url))
    .slice(0, limit);
  console.log(`${todo.length} bill(s) to summarize with ${SUMMARY_MODEL}${dryRun ? " (dry run)" : ""}`);

  const client = dryRun ? null : new Anthropic();
  const stats = { written: 0, tooLong: 0, noText: 0, declined: 0, failed: 0 };
  for (const { bill, version } of todo) {
    const label = billLabel(bill.type, bill.number);
    const v = version!;
    const raw = await fetchRaw(db, "billtext", v.url.split("/").pop()!, v.url, { preferStored: true });
    if (!raw) {
      stats.noText++;
      console.log(`  ${label}: text not found at ${v.url}`);
      continue;
    }
    const text = billText((await raw.read()).toString("utf8"));
    if (text.length > maxChars) {
      stats.tooLong++;
      console.log(`  ${label}: skipped, ${text.length.toLocaleString()} characters is over the ${maxChars.toLocaleString()} limit`);
      continue;
    }
    if (!client) {
      console.log(`  ${label}: would summarize "${v.type}", ${text.length.toLocaleString()} characters`);
      continue;
    }
    try {
      const summary = await summarizeBill(client, { label, title: bill.title, versionType: v.type, text });
      const data = {
        ...summary,
        versionType: v.type,
        versionDate: v.date,
        textUrl: v.url,
        textHash: sha256(text),
        model: SUMMARY_MODEL,
        createdAt: new Date(),
      };
      await db.billSummary.upsert({ where: { billId: bill.id }, create: { billId: bill.id, ...data }, update: data });
      stats.written++;
      console.log(`  ${label}: ${summary.headline}`);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new Error("Anthropic credentials were rejected. Set ANTHROPIC_API_KEY in .env, or run `ant auth login`.");
      } else if (err instanceof SummaryDeclined) {
        stats.declined++;
        console.log(`  ${label}: ${err.message}`);
      } else if (err instanceof Anthropic.APIError) {
        stats.failed++;
        console.log(`  ${label}: API error ${err.status ?? ""} ${err.message}`);
      } else {
        stats.failed++;
        console.log(`  ${label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  console.log(JSON.stringify(stats));
  await db.$disconnect();
  process.exit(stats.failed ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await db.$disconnect();
  process.exit(1);
});
