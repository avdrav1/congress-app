/**
 * Raw store. Every downloaded file is kept on disk under RAW_DIR and indexed
 * in the RawDocument table, so a parser fix can be applied by re-reading the
 * stored file (`--reparse`) instead of downloading everything again.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Db } from "../lib/db";
import { fetchPolite } from "./http";

export function rawDir(): string {
  return path.resolve(process.env.RAW_DIR || "data/raw");
}

export function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

export interface RawResult {
  /** Absolute path of the stored file. */
  file: string;
  sha256: string;
  /** True when the content differs from what was stored before (or is new). */
  changed: boolean;
  /** Reads the stored bytes (decompressing if the store gzipped them). */
  read(): Promise<Buffer>;
}

export interface FetchRawOptions {
  /** Never contact the server: use the stored copy, or return null if there is none. */
  offline?: boolean;
  /** Use the stored copy when there is one; only fetch what is missing. */
  preferStored?: boolean;
  /** Store as-is instead of gzipping (for files that are already compressed). */
  noCompress?: boolean;
  accept?: string;
  headers?: Record<string, string>;
  minIntervalMs?: number;
  /** How many times to try again after a failure; the fetcher's usual number when not given. */
  retries?: number;
  /** A JSON body, sent with POST. */
  json?: unknown;
  /** Return false to reject a response that is not the real document (soft 404s). */
  validate?: (body: Buffer) => boolean;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function reader(file: string, compressed: boolean): () => Promise<Buffer> {
  return async () => {
    const buf = await readFile(file);
    return compressed ? gunzipSync(buf) : buf;
  };
}

/**
 * Fetches `url` into the raw store under (source, key), using a conditional
 * request when a copy is already stored. Returns null when the document does
 * not exist upstream.
 */
export async function fetchRaw(
  db: Db,
  source: string,
  key: string,
  url: string,
  opts: FetchRawOptions = {},
): Promise<RawResult | null> {
  const compressed = !opts.noCompress;
  const rel = path.join(source, compressed ? `${key}.gz` : key);
  const file = path.join(rawDir(), rel);
  const prior = await db.rawDocument.findUnique({ where: { source_key: { source, key } } });
  const onDisk = prior ? await exists(file) : false;

  if (prior && onDisk && (opts.offline || opts.preferStored)) {
    return { file, sha256: prior.sha256, changed: false, read: reader(file, compressed) };
  }
  if (opts.offline) return null;

  const res = await fetchPolite(url, {
    accept: opts.accept,
    headers: opts.headers,
    minIntervalMs: opts.minIntervalMs,
    retries: opts.retries,
    json: opts.json,
    etag: onDisk ? prior?.etag : null,
    lastModified: onDisk ? prior?.lastModified : null,
  });

  if (res.status === 304 && prior) {
    return { file, sha256: prior.sha256, changed: false, read: reader(file, compressed) };
  }
  if (!res.body) return null;
  if (opts.validate && !opts.validate(res.body)) return null;

  const hash = sha256(res.body);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, compressed ? gzipSync(res.body) : res.body);
  const data = {
    path: rel,
    sha256: hash,
    bytes: res.body.length,
    etag: res.etag,
    lastModified: res.lastModified,
    fetchedAt: new Date(),
  };
  await db.rawDocument.upsert({
    where: { source_key: { source, key } },
    create: { source, key, ...data },
    update: data,
  });
  return { file, sha256: hash, changed: !prior || !onDisk || prior.sha256 !== hash, read: reader(file, compressed) };
}
