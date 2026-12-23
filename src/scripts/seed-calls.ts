/**
 * Fills the call reports with made-up sample data, so the pages have
 * something to show on a development machine:
 *
 *   pnpm seed:calls            add sample reports for every sitting member
 *   pnpm seed:calls --clear    take them out again
 *
 * Every sample row has an id starting "seed-" and nothing else is touched.
 * It refuses to run where APP_URL names a public site, because the reports
 * would be shown there as if people had sent them.
 */
import "dotenv/config";
import { db } from "../lib/db";

const REASONS = [
  "They said the member voted that way because of what the bill would cost.",
  "The staffer read a short statement: the member supports the goal but not this version.",
  "I was told the vote followed what most people calling from the district had asked for.",
  "They said the member wanted an amendment that was not allowed a vote.",
  "The office said a statement on the vote is on the member's website and read me part of it.",
  "I was told the member thought the bill had not had a proper hearing.",
];

/** A small repeatable random number generator, so every run seeds the same data. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const args = process.argv.slice(2);
  // A live site always has APP_URL set to its public address; a development machine has localhost or nothing.
  const local = /localhost|127\.0\.0\.1/.test(process.env.APP_URL || "http://localhost:3000");
  if (!local && !args.includes("--force")) {
    console.error("APP_URL is not on localhost. Sample reports are for development only; nothing was changed.");
    process.exit(2);
  }
  const cleared = await db.callReport.deleteMany({ where: { id: { startsWith: "seed-" } } });
  if (args.includes("--clear")) {
    console.log(`Removed ${cleared.count} sample reports.`);
    return;
  }

  const members = await db.member.findMany({ where: { inOffice: true }, orderBy: { bioguideId: "asc" }, select: { bioguideId: true } });
  // How many reports a member gets. Some stay under the minimum sample, so "not enough reports yet" shows too.
  const SIZES = [0, 2, 4, 7, 12, 20, 35];
  const rand = random(119);
  const now = Date.now();
  const rows = [];
  for (const [i, m] of members.entries()) {
    const size = SIZES[i % SIZES.length];
    if (!size) continue;
    const votes = await db.votePosition.findMany({
      where: { memberId: m.bioguideId },
      orderBy: { vote: { votedAt: "desc" } },
      take: 3,
      select: { voteId: true },
    });
    if (!votes.length) continue;
    // Each office answers at its own rate.
    const answers = 0.15 + rand() * 0.6;
    for (let n = 0; n < size; n++) {
      const r = rand();
      const outcome = r < 0.08 ? "DID_NOT_CALL" : r < 0.08 + answers ? "SPOKE" : rand() < 0.7 ? "VOICEMAIL" : "NO_ANSWER";
      const p = rand();
      const position = outcome !== "SPOKE" ? null : p < 0.45 ? "YES" : p < 0.75 ? "NO" : "FOLLOW_UP";
      const reason = position === "YES" && rand() < 0.8 ? REASONS[Math.floor(rand() * REASONS.length)] : null;
      const s = rand();
      const at = new Date(now - Math.floor(rand() * 20 * 24 * 60 * 60 * 1000));
      rows.push({
        id: `seed-${m.bioguideId}-${n}`,
        memberId: m.bioguideId,
        voteId: votes[Math.floor(rand() * votes.length)].voteId,
        inDistrict: rand() < 0.9,
        createdAt: at,
        reportedAt: at,
        office: outcome === "DID_NOT_CALL" ? null : rand() < 0.8 ? ("DC" as const) : ("DISTRICT" as const),
        outcome: outcome as "SPOKE" | "VOICEMAIL" | "NO_ANSWER" | "DID_NOT_CALL",
        position: position as "YES" | "NO" | "FOLLOW_UP" | null,
        reason,
        reasonStatus: reason ? (s < 0.7 ? ("APPROVED" as const) : s < 0.9 ? ("PENDING" as const) : ("REJECTED" as const)) : null,
        ipHash: "seed",
        deviceHash: "seed",
      });
    }
  }
  for (let i = 0; i < rows.length; i += 1000) await db.callReport.createMany({ data: rows.slice(i, i + 1000) });
  const waiting = rows.filter((r) => r.reasonStatus === "PENDING").length;
  console.log(`Added ${rows.length} sample reports for ${members.length} members; ${waiting} accounts wait for review at /admin/reports.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
