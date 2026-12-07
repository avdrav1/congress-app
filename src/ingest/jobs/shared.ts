import type { Db } from "../../lib/db";
import { congressStartYear } from "../../lib/congress";

export interface JobOptions {
  congress: number;
  /** Re-normalise from stored files even when nothing changed upstream. */
  reparse: boolean;
  /** Do not contact the network; work only from the raw store. */
  offline: boolean;
  log: (message: string) => void;
}

export type JobStats = Record<string, number | string | boolean>;
export type Job = (db: Db, opts: JobOptions) => Promise<JobStats>;

export async function ensureCongress(db: Db, congress: number): Promise<void> {
  const startYear = congressStartYear(congress);
  await db.congress.upsert({
    where: { number: congress },
    create: { number: congress, startYear, endYear: startYear + 2 },
    update: {},
  });
}

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
