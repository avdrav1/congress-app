import { FingerprintIndex, fingerprints, OMNIBUS_MIN_LINES, splitProvisions, STANDALONE_MAX_LINES } from "../../lib/omnibus";
import { decodeLines, encodeLines, orderVersions } from "../../lib/redline";
import { chunk, type Job } from "./shared";

/** Just the words of a stored text, without the depth each line starts with. */
const wordsOf = (body: string) => body.replace(/^\d+[a-z]?\t/gm, "");

/**
 * Splits each large law of a Congress into provisions, then looks for bills
 * from the same Congress that share most of a provision's wording.
 *
 * It works from the bill texts already stored: run `bill-texts` first, and
 * `all-bill-texts` to compare against every bill and not only those with
 * more than one version.
 */
export const omnibusJob: Job = async (db, opts) => {
  const stats = { laws: 0, provisions: 0, billsCompared: 0, provisionsMatched: 0, matches: 0 };

  // The latest stored text of every bill in this Congress, without its words.
  const [texts, versions] = await Promise.all([
    db.billText.findMany({
      where: { bill: { congressNumber: opts.congress } },
      select: { url: true, billId: true, lineCount: true, sha256: true },
    }),
    db.billVersion.findMany({ where: { bill: { congressNumber: opts.congress } }, select: { url: true, date: true } }),
  ]);
  const dates = new Map(versions.map((v) => [v.url, v.date]));
  const byBill = new Map<string, typeof texts>();
  for (const t of texts) byBill.set(t.billId, [...(byBill.get(t.billId) ?? []), t]);
  const latest = new Map<string, (typeof texts)[number]>();
  for (const [billId, list] of byBill) {
    const ordered = orderVersions(list.map((t) => ({ ...t, date: dates.get(t.url) ?? null })));
    latest.set(billId, ordered[ordered.length - 1]);
  }

  const laws = await db.bill.findMany({
    where: { congressNumber: opts.congress, lawNumber: { not: null } },
    select: { id: true, latestActionDate: true },
  });
  const large = laws.filter((l) => (latest.get(l.id)?.lineCount ?? 0) >= OMNIBUS_MIN_LINES);
  const largeIds = new Set(large.map((l) => l.id));

  // A law that is no longer large enough (its text was corrected) drops out.
  await db.provision.deleteMany({ where: { bill: { congressNumber: opts.congress }, billId: { notIn: [...largeIds] } } });

  // Fingerprint every other bill short enough to be a single-subject bill.
  const index = new FingerprintIndex();
  const docs: string[] = [];
  const candidates = [...latest].filter(([billId, t]) => !largeIds.has(billId) && t.lineCount <= STANDALONE_MAX_LINES);
  for (const batch of chunk(candidates, 400)) {
    const bodies = await db.billText.findMany({ where: { url: { in: batch.map(([, t]) => t.url) } }, select: { billId: true, body: true } });
    for (const b of bodies) {
      const prints = fingerprints(wordsOf(b.body));
      if (!prints.length) continue;
      index.add(prints);
      docs.push(b.billId);
    }
  }
  index.seal();
  stats.billsCompared = docs.length;
  opts.log(`omnibus: ${large.length} large laws, ${docs.length} bills to compare against`);

  const introduced = new Map(
    (await db.bill.findMany({ where: { congressNumber: opts.congress }, select: { id: true, introducedDate: true } })).map((b) => [b.id, b.introducedDate]),
  );

  for (const law of large) {
    const text = latest.get(law.id)!;
    const stored = await db.billText.findUnique({ where: { url: text.url }, select: { body: true } });
    if (!stored) continue;
    const drafts = splitProvisions(decodeLines(stored.body));
    stats.laws++;
    stats.provisions += drafts.length;

    await db.$transaction(
      async (tx) => {
        await tx.provision.deleteMany({ where: { billId: law.id } });
        for (const batch of chunk(drafts, 500)) {
          await tx.provision.createMany({
            data: batch.map((d) => ({
              billId: law.id,
              seq: d.seq,
              kind: d.kind,
              path: d.path,
              heading: d.heading,
              body: encodeLines(d.lines),
              textUrl: text.url,
            })),
          });
        }
      },
      { timeout: 120_000 },
    );

    const ids = new Map((await db.provision.findMany({ where: { billId: law.id }, select: { id: true, seq: true } })).map((p) => [p.seq, p.id]));
    const rows: { provisionId: number; billId: string; ofProvision: number; ofBill: number }[] = [];
    for (const d of drafts) {
      const found = index
        .match(fingerprints(d.lines.map((l) => l.text).join("\n")), { take: 12 })
        // A bill introduced after the law was finished cannot be where its wording came from.
        .filter((m) => {
          const when = introduced.get(docs[m.doc]);
          return !when || !law.latestActionDate || when <= law.latestActionDate;
        })
        .slice(0, 3);
      if (found.length) stats.provisionsMatched++;
      for (const m of found) {
        rows.push({
          provisionId: ids.get(d.seq)!,
          billId: docs[m.doc],
          ofProvision: Math.round(m.ofProvision * 100),
          ofBill: Math.round(m.ofBill * 100),
        });
      }
    }
    for (const batch of chunk(rows, 1000)) await db.provisionMatch.createMany({ data: batch });
    stats.matches += rows.length;
    opts.log(`omnibus: ${law.id}: ${drafts.length} provisions, ${rows.length} matches`);
  }
  return stats;
};
