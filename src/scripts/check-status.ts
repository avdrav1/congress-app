/**
 * Looks at every data load and sends a message when something is out of date.
 *
 *   pnpm status:check [--dry-run]
 *
 * Run once a day after the loads. A message goes to ALERT_EMAIL when what is
 * out of date changes, when everything has recovered, and every few days while
 * the same things stay broken. It also says when what a caller wrote is waiting
 * to be approved: once for each new arrival, then every few days while any
 * wait. Only the number is sent, never the words. Each check is kept in the run log, which is how
 * the next one knows what changed. Without ALERT_EMAIL or SMTP_URL the finding
 * is printed and nothing is sent.
 */
import "dotenv/config";
import { db } from "../lib/db";
import { appUrl, mailIsConfigured, sendMail } from "../lib/email";
import { alertKind, alertMail, CHECK_JOB, reportsDue, type WaitingReports } from "../lib/pipelines";
import { loadStatus } from "../lib/status";

interface Kept {
  problems?: string[];
  mailed?: boolean;
  /** When the newest waiting account the last message mentioned was sent. */
  reportsThrough?: string | null;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const now = new Date();
  const { problems } = await loadStatus(now);
  const queue = await db.callReport.aggregate({ where: { reasonStatus: "PENDING" }, _count: true, _max: { reportedAt: true }, _min: { reportedAt: true } });
  const waiting: WaitingReports | null = queue._count > 0 ? { count: queue._count, newestAt: queue._max.reportedAt!, oldestAt: queue._min.reportedAt! } : null;
  const earlier = await db.ingestRun.findMany({ where: { job: CHECK_JOB, ok: true }, orderBy: { startedAt: "desc" }, take: 60, select: { startedAt: true, stats: true } });
  const previous = (earlier[0]?.stats as Kept | undefined)?.problems ?? null;
  const lastMailedAt = earlier.find((r) => (r.stats as Kept | null)?.mailed)?.startedAt ?? null;
  const keys = problems.map((p) => p.key);
  const kind = alertKind(keys, previous, lastMailedAt, now);
  const toldThrough = earlier.map((r) => (r.stats as Kept | null)?.reportsThrough).find((t) => t !== undefined) ?? null;
  const reports = reportsDue(waiting, toldThrough ? new Date(toldThrough) : null, lastMailedAt, now);
  const due = kind ?? (reports ? "accounts waiting" : null);

  console.log(problems.length === 0 ? "Everything is up to date." : `${problems.length} out of date:\n${problems.map((p) => `  - ${p.text}`).join("\n")}`);
  if (waiting) console.log(`${waiting.count} caller's account(s) waiting for review.`);
  const to = process.env.ALERT_EMAIL;
  let mailed = false;
  if (!due) console.log("No message: nothing has changed since the last one.");
  else if (dryRun) console.log(`Would send a message (${due}).`);
  else if (!to || !mailIsConfigured()) console.log(`No message (${due}): set ALERT_EMAIL and SMTP_URL in .env to have one sent.`);
  else {
    // Any message that goes out mentions the accounts waiting, so one about the data also counts as word of them.
    await sendMail({ to, ...alertMail(kind, problems, appUrl("/status"), waiting && { reports: waiting, reviewUrl: appUrl("/admin/reports"), now }) });
    mailed = true;
    console.log(`Sent a message (${due}).`);
  }
  // A check that could not send is not kept as the last word, so the next one tries again.
  if (!dryRun && (mailed || !due)) {
    const reportsThrough = mailed && waiting ? waiting.newestAt.toISOString() : toldThrough;
    await db.ingestRun.create({ data: { job: CHECK_JOB, startedAt: now, finishedAt: new Date(), ok: true, stats: { problems: keys, mailed, reportsThrough } } });
  }
  await db.$disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await db.$disconnect();
  process.exit(1);
});
