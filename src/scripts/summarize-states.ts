/**
 * Writes plain-English summaries of state bills that passed a chamber or
 * became law, through Claude Code signed in with a Claude plan (not the API).
 *
 *   pnpm summarize:states [--limit N] [--year YYYY] [--state GA] [--concurrency N] [--stop-at 0.85] [--laws-only]
 *
 * --year keeps to bills introduced or acted on since 1 January of that year.
 * --stop-at ends the run once that share of any of the plan's limits is used,
 * leaving the rest for other work.
 *
 * Takes bills that have stored text and no summary yet, laws first and then
 * the most recently acted on. A bill whose stored text has changed since it
 * was summarized (it was amended on the way) is summarized again. --laws-only
 * keeps to bills that became law. A bill whose stored text is only an amendment
 * is summarized from the full text `pnpm texts:states` fetched, or left out
 * until it has been. Safe to stop and re-run: each summary is saved as it is written, and
 * the job stops by itself when the plan's usage limit is reached. Run it on a
 * machine where `claude` is signed in; the server is not one.
 */
import "dotenv/config";
import { db } from "../lib/db";
import { stateName } from "../lib/format";
import { LimitReached, planUse, STATE_SUMMARY_MODEL, summarizeStateBill } from "../lib/state-summarize";

/** Shorter texts are stubs; longer ones are budgets and omnibus bills that need their own handling. */
const MIN_CHARS = 1500;
const MAX_CHARS = 400_000;

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const limit = Number(arg("limit") ?? 50);
  const concurrency = Math.max(1, Number(arg("concurrency") ?? 3));
  const state = arg("state")?.toUpperCase() ?? null;
  const since = arg("year") ? new Date(Date.UTC(Number(arg("year")), 0, 1)) : null;
  const stopAt = arg("stop-at") ? Number(arg("stop-at")) : null;
  const today = new Date();
  const lawsOnly = process.argv.includes("--laws-only");
  // Where the stored words are an amendment, the full text fetched from the state stands in; without one the bill is left out.
  const bills = await db.$queryRaw<{ id: string; state: string; identifier: string; title: string; url: string | null; text: string }[]>`
    select b.id, b.state, b.identifier, b.title, coalesce(f.url, t.url) as url, coalesce(f.text, t.text) as text
    from "StateBill" b join "StateBillText" t on t."billId" = b.id
      left join "StateBillFullText" f on f."billId" = b.id and t.amendment and f.url = t."fullUrl"
    where b.kind = 'bill'
      and (b."becameLawDate" is not null or b."signedDate" is not null
           or (not ${lawsOnly} and (b."passedLowerDate" is not null or b."passedUpperDate" is not null)))
      and (not t.amendment or f."billId" is not null)
      and length(coalesce(f.text, t.text)) between ${MIN_CHARS} and ${MAX_CHARS}
      and b."latestActionDate" <= ${today}
      and (${state}::text is null or b.state = ${state})
      and (${since}::date is null or b."introducedDate" >= ${since} or b."latestActionDate" >= ${since})
      and not exists (select 1 from "StateBillSummary" s where s."billId" = b.id and s."textChars" = length(coalesce(f.text, t.text)))
    order by (b."becameLawDate" is not null or b."signedDate" is not null) desc, b."latestActionDate" desc, b.id
    limit ${limit}`;
  console.log(`${bills.length} state ${lawsOnly ? "law(s)" : "bill(s)"} to summarize with ${STATE_SUMMARY_MODEL} through Claude Code, ${concurrency} at a time`);

  const stats = { written: 0, corrected: 0, failed: 0, chars: 0 };
  const startedAt = Date.now();
  let before: Record<string, number> | null = null;
  let stopped: string | null = null;
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < bills.length && !stopped) {
        const b = bills[next++];
        try {
          const row = { url: b.url, text: b.text };
          const s = await summarizeStateBill({ label: `${stateName(b.state)} ${b.identifier}`, title: b.title, text: row.text });
          before ??= { ...planUse.windows };
          await db.stateBillSummary.upsert({
            where: { billId: b.id },
            create: { billId: b.id, headline: s.headline, points: s.points, model: STATE_SUMMARY_MODEL, textUrl: row.url, textChars: row.text.length },
            update: { headline: s.headline, points: s.points, model: STATE_SUMMARY_MODEL, textUrl: row.url, textChars: row.text.length, createdAt: new Date() },
          });
          stats.written++;
          stats.chars += row.text.length;
          if (s.corrected) stats.corrected++;
          if (stopAt !== null && Object.values(planUse.windows).some((used) => used >= stopAt)) stopped = `${Math.round(stopAt * 100)}% of a plan limit is used`;
          if (stats.written % 10 === 0) console.log(`  ${stats.written} written, limits used: ${JSON.stringify(planUse.windows)}`);
        } catch (err) {
          if (err instanceof LimitReached) {
            stopped = err.message;
            break;
          }
          stats.failed++;
          console.error(`  ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }),
  );
  if (stopped) console.log(`Stopped: ${stopped}. Run again after the limit resets.`);
  else if (next >= bills.length) console.log("Finished the list.");
  console.log(
    JSON.stringify({
      ...stats,
      minutes: Math.round((Date.now() - startedAt) / 6000) / 10,
      requests: planUse.requests,
      inputTokens: planUse.inputTokens,
      outputTokens: planUse.outputTokens,
      listCostUsd: Math.round(planUse.listCost * 100) / 100,
      limitsAfterFirstBill: before,
      limitsNow: planUse.windows,
    }),
  );
  await db.$disconnect();
  process.exit(stats.failed && !stats.written ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
