import { sitemapIndexXml, sitemapNames } from "@/lib/sitemap";
import { sitemapCounts } from "@/lib/sitemap-queries";

/** The list of sitemap files. robots.txt points here. */
export async function GET() {
  return new Response(sitemapIndexXml(sitemapNames(await sitemapCounts())), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
