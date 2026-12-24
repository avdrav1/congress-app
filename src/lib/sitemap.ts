/**
 * The sitemap: a list of the pages worth a search engine's visit, split into
 * files because one file may hold 50,000 addresses. /sitemap.xml lists the
 * files; /sitemaps/[name] is one file. Pure functions; the queries are in
 * sitemap-queries.ts.
 */
import { absoluteUrl } from "./site";

/** Addresses to a file, under the protocol's limit of 50,000. */
export const SITEMAP_CHUNK = 40_000;

export interface SitemapEntry {
  path: string;
  /** When the record last changed, where that is known. A date in the future is left out. */
  changed?: Date | null;
}

export interface SitemapCounts {
  bills: number;
  stateBills: number;
}

/** Kinds that fit in one file, and those split into numbered files. */
export const SINGLE_FILES = ["pages", "members", "votes", "hearings", "state-legislators"] as const;
export const SPLIT_FILES = ["bills", "state-bills"] as const;
export type SitemapKind = (typeof SINGLE_FILES)[number] | (typeof SPLIT_FILES)[number];

/** The names of the files, for the counts as they stand: "pages", "bills-1", "bills-2", … */
export function sitemapNames(counts: SitemapCounts): string[] {
  const split = (kind: string, n: number) => Array.from({ length: Math.max(1, Math.ceil(n / SITEMAP_CHUNK)) }, (_, i) => `${kind}-${i + 1}`);
  return [...SINGLE_FILES, ...split("bills", counts.bills), ...split("state-bills", counts.stateBills)];
}

/** Takes a file's name apart: its kind and, for a split kind, which file (from 0). Null for a name that is not a file. */
export function parseSitemapName(name: string): { kind: SitemapKind; chunk: number } | null {
  const base = name.replace(/\.xml$/, "");
  if ((SINGLE_FILES as readonly string[]).includes(base)) return { kind: base as SitemapKind, chunk: 0 };
  const m = /^(bills|state-bills)-([1-9]\d{0,3})$/.exec(base);
  return m ? { kind: m[1] as SitemapKind, chunk: Number(m[2]) - 1 } : null;
}

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** One file of addresses. */
export function sitemapXml(entries: SitemapEntry[], now = new Date()): string {
  const rows = entries.map((e) => {
    const when = e.changed && e.changed <= now ? `<lastmod>${e.changed.toISOString().slice(0, 10)}</lastmod>` : "";
    return `<url><loc>${escapeXml(absoluteUrl(e.path))}</loc>${when}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

/** The list of files. */
export function sitemapIndexXml(names: string[]): string {
  const rows = names.map((n) => `<sitemap><loc>${escapeXml(absoluteUrl(`/sitemaps/${n}.xml`))}</loc></sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</sitemapindex>\n`;
}
