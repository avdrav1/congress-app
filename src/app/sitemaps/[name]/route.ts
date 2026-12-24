import { parseSitemapName, sitemapXml } from "@/lib/sitemap";
import { sitemapEntries } from "@/lib/sitemap-queries";

/** One sitemap file, such as /sitemaps/bills-1.xml. */
export async function GET(_request: Request, { params }: RouteContext<"/sitemaps/[name]">) {
  const file = parseSitemapName((await params).name);
  if (!file) return new Response("Not found", { status: 404 });
  const entries = await sitemapEntries(file.kind, file.chunk);
  // A numbered file past the last one has nothing in it.
  if (!entries.length) return new Response("Not found", { status: 404 });
  return new Response(sitemapXml(entries), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
