/**
 * Polite HTTP for ingestion: identifies itself, spaces out requests per host,
 * and retries transient failures with backoff.
 */

const MIN_INTERVAL_MS = 300;
const nextAllowed = new Map<string, number>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface FetchResult {
  status: number;
  /** null on 304 Not Modified and on 404. */
  body: Buffer | null;
  etag: string | null;
  lastModified: string | null;
}

export interface FetchOptions {
  etag?: string | null;
  lastModified?: string | null;
  accept?: string;
  retries?: number;
  timeoutMs?: number;
  /** Extra request headers, such as an API key. */
  headers?: Record<string, string>;
  /** A longer gap between requests to this host, for sources with a strict limit. */
  minIntervalMs?: number;
  /** A JSON body, sent with POST, for sources that take their query that way. */
  json?: unknown;
}

async function throttle(host: string, interval = MIN_INTERVAL_MS): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextAllowed.get(host) ?? 0);
  nextAllowed.set(host, at + interval);
  if (at > now) await sleep(at - now);
}

export async function fetchPolite(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const { retries = 4, timeoutMs = 180_000 } = opts;
  const host = new URL(url).host;
  const headers: Record<string, string> = {
    "User-Agent": process.env.INGEST_USER_AGENT || "congress-app/0.1",
    ...opts.headers,
  };
  if (opts.accept) headers.Accept = opts.accept;
  const body = opts.json === undefined ? undefined : JSON.stringify(opts.json);
  if (body) headers["Content-Type"] = "application/json";
  if (opts.etag) headers["If-None-Match"] = opts.etag;
  if (opts.lastModified) headers["If-Modified-Since"] = opts.lastModified;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await throttle(host, opts.minIntervalMs);
    try {
      const res = await fetch(url, { method: body ? "POST" : "GET", body, headers, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
      const meta = { etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
      if (res.status === 304 || res.status === 404) {
        return { status: res.status, body: null, ...meta };
      }
      if (res.ok) {
        return { status: res.status, body: Buffer.from(await res.arrayBuffer()), ...meta };
      }
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get("retry-after"));
        lastError = new Error(`HTTP ${res.status} for ${url}`);
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt);
        continue;
      }
      throw new HttpError(res.status, url);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      lastError = err;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw new Error(`Giving up on ${url} after ${retries + 1} attempts: ${String(lastError)}`);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}
