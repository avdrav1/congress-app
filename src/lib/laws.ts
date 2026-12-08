import type { Db } from "./db";

/**
 * The day each bill became law, from its recorded actions. A law's latest
 * action can be much later (a correction, a printing), so that date will not do.
 */
export async function enactedDates(db: Db, billIds: string[]): Promise<Map<string, Date>> {
  const rows = await db.billAction.groupBy({
    by: ["billId"],
    where: { billId: { in: billIds }, text: { startsWith: "Became Public Law", mode: "insensitive" } },
    _min: { actionDate: true },
  });
  return new Map(rows.flatMap((r) => (r._min.actionDate ? [[r.billId, r._min.actionDate] as const] : [])));
}
