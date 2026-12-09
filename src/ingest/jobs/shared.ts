import yauzl from "yauzl";
import type { Db } from "../../lib/db";
import { congressStartYear } from "../../lib/congress";

export interface JobOptions {
  congress: number;
  /** Re-normalise from stored files even when nothing changed upstream. */
  reparse: boolean;
  /** Do not contact the network; work only from the raw store. */
  offline: boolean;
  /** Two-letter state code, for the jobs that load a state legislature. */
  state?: string;
  /** The first year to load, for the same jobs. */
  since?: number;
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

/** Yields each entry of a zip file with the given ending, without loading the whole archive into memory. */
export async function* zipEntries(file: string, ending = ".xml"): AsyncGenerator<{ name: string; data: Buffer }> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true }, (err, z) => (err || !z ? reject(err) : resolve(z))),
  );
  try {
    while (true) {
      const entry = await new Promise<yauzl.Entry | null>((resolve, reject) => {
        zip.once("entry", resolve);
        zip.once("end", () => resolve(null));
        zip.once("error", reject);
        zip.readEntry();
      });
      zip.removeAllListeners("entry").removeAllListeners("end").removeAllListeners("error");
      if (!entry) return;
      if (!entry.fileName.toLowerCase().endsWith(ending)) continue;
      const data = await new Promise<Buffer>((resolve, reject) => {
        zip.openReadStream(entry, (err, stream) => {
          if (err || !stream) return reject(err);
          const chunks: Buffer[] = [];
          stream.on("data", (c: Buffer) => chunks.push(c));
          stream.on("end", () => resolve(Buffer.concat(chunks)));
          stream.on("error", reject);
        });
      });
      yield { name: entry.fileName, data };
    }
  } finally {
    zip.close();
  }
}

