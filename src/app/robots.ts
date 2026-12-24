import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";

/** Everything is open to crawlers except the pages that act for one person: moderation, and the links sent by email. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin/", "/api/", "/subscribe/", "/unsubscribe"] },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
