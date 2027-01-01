/**
 * Ingestion entry point.
 *
 *   pnpm ingest <job> [--congress N] [--reparse] [--offline]
 *
 * Jobs: members, member-offices, committees, bills, bill-texts, omnibus, house-votes, senate-votes, zip-districts,
 * campaign-money, house-trades, floor-remarks, hearings, news, law-rules, law-spending, all, and all-bill-texts and lobbying, which take hours and are only run by name.
 * `all` runs them in dependency order. The Congress defaults to the one
 * sitting today, so the same command keeps working after a new Congress starts.
 */
import "dotenv/config";
import { currentCongress } from "../lib/congress";
import { db } from "../lib/db";
import { blocker, DAILY_ORDER } from "../lib/pipelines";
import { lawRulesJob, lawSpendingJob } from "./jobs/after-law";
import { stateJob, stateUpdatesJob } from "./jobs/states";
import { allBillTextsJob, billTextsJob } from "./jobs/bill-texts";
import { billsJob } from "./jobs/bills";
import { campaignMoneyJob } from "./jobs/campaign-money";
import { committeesJob } from "./jobs/committees";
import { floorRemarksJob } from "./jobs/floor-remarks";
import { hearingsJob } from "./jobs/hearings";
import { houseTradesJob } from "./jobs/house-trades";
import { lobbyingJob } from "./jobs/lobbying";
import { memberOfficesJob } from "./jobs/member-offices";
import { membersJob } from "./jobs/members";
import { newsJob } from "./jobs/news";
import { omnibusJob } from "./jobs/omnibus";
import type { Job, JobStats } from "./jobs/shared";
import { houseVotesJob, relinkVotes, senateVotesJob } from "./jobs/votes";
import { zipDistrictsJob } from "./jobs/zip-districts";

const JOBS: Record<string, Job> = {
  members: membersJob,
  "member-offices": memberOfficesJob,
  committees: committeesJob,
  bills: billsJob,
  "bill-texts": billTextsJob,
  "all-bill-texts": allBillTextsJob,
  omnibus: omnibusJob,
  "house-votes": houseVotesJob,
  "senate-votes": senateVotesJob,
  "zip-districts": zipDistrictsJob,
  "campaign-money": campaignMoneyJob,
  "house-trades": houseTradesJob,
  lobbying: lobbyingJob,
  "floor-remarks": floorRemarksJob,
  hearings: hearingsJob,
  news: newsJob,
  "law-rules": lawRulesJob,
  "law-spending": lawSpendingJob,
  state: stateJob,
  "state-updates": stateUpdatesJob,
};
// Bill texts come near the end: thousands of small files that only the omnibus job waits on.
// The list is in src/lib/pipelines.ts, where the status page reads it too.
const ORDER = DAILY_ORDER;

function usage(): never {
  console.error(`Usage: pnpm ingest <${[...ORDER, "all", "all-bill-texts", "lobbying"].join("|")}> [--congress N] [--reparse] [--offline]`);
  process.exit(2);
}

async function main() {
  const args = process.argv.slice(2);
  const name = args.find((a, i) => !a.startsWith("--") && !/^--(congress|state|since)$/.test(args[i - 1] ?? ""));
  if (!name || (name !== "all" && !JOBS[name])) usage();

  let congress = currentCongress();
  const ci = args.indexOf("--congress");
  if (ci >= 0) {
    congress = Number(args[ci + 1]);
    if (!Number.isInteger(congress) || congress < 1) usage();
  }
  const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const since = value("--since") ? Number(value("--since")) : undefined;
  if (since !== undefined && !(Number.isInteger(since) && since > 1900)) usage();
  const opts = {
    congress,
    state: value("--state")?.toUpperCase(),
    since,
    reparse: args.includes("--reparse"),
    offline: args.includes("--offline"),
    log: (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`),
  };

  // One failure does not end the run: only the loads that build on the failed one are skipped, and the rest carry on.
  const failed = new Set<string>();
  for (const jobName of name === "all" ? ORDER : [name]) {
    const waitingOn = blocker(jobName, failed);
    if (waitingOn) {
      opts.log(`${jobName}: skipped, because ${waitingOn} failed`);
      continue;
    }
    const run = await db.ingestRun.create({ data: { job: jobName, congress } });
    opts.log(`${jobName}: starting (Congress ${congress})`);
    try {
      const stats: JobStats = await JOBS[jobName](db, opts);
      if (jobName.endsWith("-votes") || jobName === "bills") {
        const linked = await relinkVotes(db, congress);
        if (linked) stats.votesLinkedToBills = linked;
      }
      await db.ingestRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, stats } });
      opts.log(`${jobName}: done ${JSON.stringify(stats)}`);
    } catch (err) {
      failed.add(jobName);
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      await db.ingestRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, error: message } });
      console.error(`${jobName}: FAILED\n${message}`);
    }
  }
  await db.$disconnect();
  if (failed.size) console.error(`Failed: ${[...failed].join(", ")}`);
  process.exit(failed.size ? 1 : 0);
}

main();
