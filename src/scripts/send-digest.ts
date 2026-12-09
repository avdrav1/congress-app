/**
 * Sends the weekly digest to every confirmed subscriber who has not had it yet.
 *
 *   pnpm digest:send [--week YYYY-MM-DD] [--dry-run]
 *
 * The week defaults to the last one that has fully ended. Safe to re-run: each
 * subscriber's last week is recorded, so nobody gets the same digest twice.
 * Without SMTP_URL the messages are printed instead of sent, and nothing is
 * recorded as sent.
 */
import "dotenv/config";
import { db } from "../lib/db";
import { addDays, digestIsEmpty, loadDigest, parseWeek, weekKey, weekStartFor, type Digest } from "../lib/digest";
import { digestMail } from "../lib/digest-email";
import { mailIsConfigured, sendMail } from "../lib/email";
import { areasFor } from "../lib/issues";
import { loadStateDigest, type StateDigest } from "../lib/state-digest";

async function main() {
  const i = process.argv.indexOf("--week");
  const dryRun = process.argv.includes("--dry-run") || !mailIsConfigured();
  const weekStart = i >= 0 ? parseWeek(process.argv[i + 1]) : addDays(weekStartFor(new Date()), -7);
  if (!weekStart) {
    console.error("Usage: pnpm digest:send [--week YYYY-MM-DD] [--dry-run]   (the date must be a Monday)");
    process.exit(2);
  }
  if (addDays(weekStart, 7).getTime() > weekStartFor(new Date()).getTime()) {
    console.error(`The week of ${weekKey(weekStart)} has not ended yet.`);
    process.exit(2);
  }

  const subscribers = await db.subscriber.findMany({
    where: {
      confirmedAt: { not: null },
      unsubscribedAt: null,
      OR: [{ lastDigestWeek: null }, { lastDigestWeek: { lt: weekStart } }],
    },
    orderBy: { id: "asc" },
  });
  console.log(`Week of ${weekKey(weekStart)}: ${subscribers.length} subscriber(s) to send to${dryRun ? " (dry run, nothing recorded)" : ""}`);

  const showHeadlines = process.env.SHOW_PLAIN_SUMMARIES === "on";
  // Subscribers in the same district with the same issues get the same digest, so it is built once.
  const built = new Map<string, { digest: Digest; headlines: Record<string, string> }>();
  // The state half depends only on the state districts, so it is built once for each pair.
  const builtState = new Map<string, StateDigest | null>();
  const stats = { sent: 0, empty: 0, failed: 0 };
  for (const s of subscribers) {
    const key = `${s.state}-${s.district}|${s.issues.join(",")}`;
    let entry = built.get(key);
    if (!entry) {
      const digest = await loadDigest(db, { weekStart, district: s, areas: areasFor(s.issues) });
      const ids = [...digest.laws, ...digest.moved, ...digest.sponsored].map((b) => b.id);
      const rows = showHeadlines && ids.length ? await db.billSummary.findMany({ where: { billId: { in: ids } } }) : [];
      entry = { digest, headlines: Object.fromEntries(rows.map((r) => [r.billId, r.headline])) };
      built.set(key, entry);
    }
    let stateDigest: StateDigest | null = null;
    if (s.stateUpper || s.stateLower) {
      const stateKey = `${s.state}|${s.stateUpper ?? ""}|${s.stateLower ?? ""}`;
      if (!builtState.has(stateKey)) builtState.set(stateKey, await loadStateDigest(db, { weekStart, state: s.state, upper: s.stateUpper, lower: s.stateLower }));
      stateDigest = builtState.get(stateKey) ?? null;
    }
    if (digestIsEmpty(entry.digest) && !stateDigest?.votes.length) {
      // A week with nothing to report is not worth an email; mark it done so it is not retried.
      stats.empty++;
      if (!dryRun) await db.subscriber.update({ where: { id: s.id }, data: { lastDigestWeek: weekStart } });
      continue;
    }
    try {
      const mail = digestMail(s, entry.digest, entry.headlines, stateDigest);
      if (dryRun) console.log(`\n--- would send ---\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n---`);
      else await sendMail(mail);
      if (!dryRun) await db.subscriber.update({ where: { id: s.id }, data: { lastDigestWeek: weekStart } });
      stats.sent++;
    } catch (err) {
      stats.failed++;
      console.error(`  subscriber ${s.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.log(JSON.stringify(stats));
  await db.$disconnect();
  process.exit(stats.failed ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
