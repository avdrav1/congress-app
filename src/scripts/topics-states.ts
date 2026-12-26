/**
 * Sorts state bills in current sessions into topics from their titles, through
 * Claude Code signed in with a Claude plan (not the API).
 *
 *   pnpm topics:states [--limit N] [--state GA] [--batch 50] [--concurrency N] [--stop-at 0.7] [--from FILE]
 *
 * Takes bills, proposed bills and constitutional amendments that have no topic
 * yet, or whose title has changed since, in sessions marked current and in
 * each legislature's latest two regular sessions, which the pages compare.
 * Current sessions come first, then the rest, one state at a time so that
 * each state is finished before the next is started.
 * --limit is a number of bills. --stop-at ends the run once that share of any
 * of the plan's limits is used. Safe to stop and re-run: each batch is saved as
 * it comes back, and a bill the model skipped is asked about again next time.
 * Run it on a machine where `claude` is signed in; the server is not one.
 *
 * --from sorts the bills listed in a file instead of looking for them in this
 * database: one JSON object to a line with id, state and title. The server
 * hears of new bills every day and this machine only monthly, so the refresh
 * script lists the server's unsorted bills this way.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { countUse, LimitReached, planUse, readClaudeCodeEvents, runClaudeCode } from "../lib/claude-code";
import { db } from "../lib/db";
import { COMPARED_SESSIONS_SQL, readBillLines, readTopics, STATE_TOPIC_MODEL, TOPIC_KINDS, TOPIC_SCHEMA, topicPrompt, topicSystemPrompt, type TopicBill } from "../lib/state-topics";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

type Row = TopicBill;

async function sortBatch(system: string, bills: Row[]): Promise<number> {
  const stdout = await runClaudeCode({ model: STATE_TOPIC_MODEL, effort: "low", system, prompt: topicPrompt(bills), schema: TOPIC_SCHEMA });
  const reply = readClaudeCodeEvents(stdout);
  countUse(reply);
  if (reply.error) {
    if (reply.limit) throw new LimitReached(reply.error);
    throw new Error(reply.error);
  }
  const topics = readTopics(reply.output, bills.length);
  const rows = [...topics].map(([at, topic]) => ({ billId: bills[at].id, topic, model: STATE_TOPIC_MODEL, titleChars: bills[at].title.length }));
  if (!rows.length) throw new Error("the response named no topics");
  await db.$transaction([db.stateBillTopic.deleteMany({ where: { billId: { in: rows.map((r) => r.billId) } } }), db.stateBillTopic.createMany({ data: rows })]);
  return rows.length;
}

async function main() {
  const limit = Number(arg("limit") ?? 5000);
  const size = Math.max(1, Math.min(200, Number(arg("batch") ?? 50)));
  const concurrency = Math.max(1, Number(arg("concurrency") ?? 4));
  const state = arg("state")?.toUpperCase() ?? null;
  const stopAt = arg("stop-at") ? Number(arg("stop-at")) : null;
  const from = arg("from");
  const bills = from
    ? readBillLines(readFileSync(from, "utf8")).filter((b) => !state || b.state === state).slice(0, limit)
    : // The session list is fixed text from the code; the state and the limit go in as parameters.
      await db.$queryRawUnsafe<Row[]>(
        `
    select b.id, b.state, b.title
    from "StateBill" b join "StateSession" s on s.id = b."sessionId"
    where (s.active or s.id in (select id from (${COMPARED_SESSIONS_SQL}) compared)) and b.kind = any($1)
      and ($2::text is null or b.state = $2)
      and not exists (select 1 from "StateBillTopic" t where t."billId" = b.id and t."titleChars" = length(b.title))
    order by (not s.active), b.state, b.id
    limit $3`,
        TOPIC_KINDS,
        state,
        limit,
      );
  const batches: Row[][] = [];
  for (let i = 0; i < bills.length; i += size) batches.push(bills.slice(i, i + size));
  console.log(`${bills.length} state bill(s) to sort with ${STATE_TOPIC_MODEL} through Claude Code, ${size} to a request, ${concurrency} requests at a time`);

  const system = topicSystemPrompt();
  const stats = { sorted: 0, skipped: 0, failed: 0 };
  const startedAt = Date.now();
  let before: Record<string, number> | null = null;
  let stopped: string | null = null;
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < batches.length && !stopped) {
        const at = next++;
        const batch = batches[at];
        try {
          const done = await sortBatch(system, batch);
          before ??= { ...planUse.windows };
          stats.sorted += done;
          stats.skipped += batch.length - done;
          if (stopAt !== null && Object.values(planUse.windows).some((used) => used >= stopAt)) stopped = `${Math.round(stopAt * 100)}% of a plan limit is used`;
          if ((at + 1) % 20 === 0) console.log(`  ${stats.sorted} sorted, limits used: ${JSON.stringify(planUse.windows)}`);
        } catch (err) {
          if (err instanceof LimitReached) {
            stopped = err.message;
            break;
          }
          stats.failed += batch.length;
          console.error(`  batch from ${batch[0].id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }),
  );
  if (stopped) console.log(`Stopped: ${stopped}. Run again after the limit resets.`);
  else console.log("Finished the list.");
  console.log(
    JSON.stringify({
      ...stats,
      minutes: Math.round((Date.now() - startedAt) / 6000) / 10,
      requests: planUse.requests,
      inputTokens: planUse.inputTokens,
      outputTokens: planUse.outputTokens,
      listCostUsd: Math.round(planUse.listCost * 100) / 100,
      limitsAfterFirstBatch: before,
      limitsNow: planUse.windows,
    }),
  );
  await db.$disconnect();
  process.exit(stats.failed && !stats.sorted ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
