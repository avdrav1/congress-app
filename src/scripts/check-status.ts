/**
 * Looks at every data load and sends a message when something is out of date.
 *
 *   pnpm status:check [--dry-run]
 *
 * Run once a day after the loads. A message goes to ALERT_EMAIL when what is
 * out of date changes, when everything has recovered, and every few days while
 * the same things stay broken. Each check is kept in the run log, which is how
 * the next one knows what changed. Without ALERT_EMAIL or SMTP_URL the finding
 * is printed and nothing is sent.
 */
import "dotenv/config";
import { db } from "../lib/db";
import { appUrl, mailIsConfigured, sendMail } from "../lib/email";
import { alertKind, alertMail, CHECK_JOB } from "../lib/pipelines";
import { loadStatus } from "../lib/status";

interface Kept {
  problems?: string[];
  mailed?: boolean;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const now = new Date();
  const { problems } = await loadStatus(now);
  const earlier = await db.ingestRun.findMany({ where: { job: CHECK_JOB, ok: true }, orderBy: { startedAt: "desc" }, take: 60, select: { startedAt: true, stats: true } });
  const previous = (earlier[0]?.stats as Kept | undefined)?.problems ?? null;
  const lastMailedAt = earlier.find((r) => (r.stats as Kept | null)?.mailed)?.startedAt ?? null;
  const keys = problems.map((p) => p.key);
  const kind = alertKind(keys, previous, lastMailedAt, now);

  console.log(problems.length === 0 ? "Everything is up to date." : `${problems.length} out of date:\n${problems.map((p) => `  - ${p.text}`).join("\n")}`);
  const to = process.env.ALERT_EMAIL;
  let mailed = false;
  if (!kind) console.log("No message: nothing has changed since the last one.");
  else if (dryRun) console.log(`Would send a message (${kind}).`);
  else if (!to || !mailIsConfigured()) console.log(`No message (${kind}): set ALERT_EMAIL and SMTP_URL in .env to have one sent.`);
  else {
    await sendMail({ to, ...alertMail(kind, problems, appUrl("/status")) });
    mailed = true;
    console.log(`Sent a message (${kind}).`);
  }
  // A check that could not send is not kept as the last word, so the next one tries again.
  if (!dryRun && (mailed || !kind)) {
    await db.ingestRun.create({ data: { job: CHECK_JOB, startedAt: now, finishedAt: new Date(), ok: true, stats: { problems: keys, mailed } } });
  }
  await db.$disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await db.$disconnect();
  process.exit(1);
});
