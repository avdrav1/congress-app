import { text, xmlParser } from "./xml";

type Node = Record<string, unknown>;

/** One article as a feed lists it. `summary` and `text` are read to find bills and then dropped; neither is stored. */
export interface FeedItem {
  url: string;
  headline: string;
  summary: string;
  text: string;
  publishedAt: Date;
}

const parser = xmlParser(["item", "entry", "link"]);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…" };

/** Plain words from a feed's HTML: tags and scripts out, entities read, spaces run together. */
export function feedText(html: string | null | undefined): string {
  if (!html) return "";
  const decode = (s: string) =>
    s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = name[1].toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    });
  // Feeds often carry HTML that was escaped once more on the way in, so entities are read before the tags go and again after.
  return decode(
    decode(html)
      .replace(/<(script|style|figure|figcaption)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/** An article's address without what only tracks the reader: `utm_` parameters and the part after "#". Null unless it is a web address. */
export function cleanUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|source$|cmpid$|ocid$)/i.test(name)) url.searchParams.delete(name);
  }
  url.hash = "";
  return url.toString();
}

/** The address an Atom entry gives for reading it: the "alternate" link, or the only one. */
function atomLink(links: unknown): string | null {
  const list = (Array.isArray(links) ? links : []) as (Node | string)[];
  const href = (l: Node | string) => (typeof l === "string" ? l : text(l["@_href"]));
  const alternate = list.find((l) => typeof l !== "string" && (l["@_rel"] ?? "alternate") === "alternate");
  return (alternate ? href(alternate) : null) ?? (list[0] ? href(list[0]) : null);
}

/**
 * The articles in an RSS or Atom feed. An item without an address, a headline
 * or a date that can be read is left out. Throws when the document is neither
 * kind of feed.
 */
export function parseFeed(xml: string): FeedItem[] {
  const doc = parser.parse(xml) as Node;
  const channel = (doc.rss as Node | undefined)?.channel as Node | undefined;
  const feed = doc.feed as Node | undefined;
  const rdf = doc["rdf:RDF"] as Node | undefined;
  if (!channel && !feed && !rdf) throw new Error("Not an RSS or Atom feed");
  const nodes = ((channel?.item ?? rdf?.item ?? feed?.entry ?? []) as Node[]).filter((n) => n && typeof n === "object");

  const out: FeedItem[] = [];
  for (const n of nodes) {
    const isAtom = !!feed;
    const link = isAtom ? atomLink(n.link) : (text((n.link as unknown[] | undefined)?.[0]) ?? (text(n.guid)?.startsWith("http") ? text(n.guid) : null));
    const url = cleanUrl(link);
    const headline = feedText(text(n.title)).slice(0, 300);
    const when = text(n.pubDate) ?? text(n["dc:date"]) ?? text(n.published) ?? text(n.updated);
    const publishedAt = when ? new Date(when.replace(/\s+/g, " ")) : null;
    if (!url || !headline || !publishedAt || Number.isNaN(publishedAt.getTime())) continue;
    out.push({
      url,
      headline,
      summary: feedText(text(n.description) ?? text(n.summary)),
      text: feedText(text(n["content:encoded"]) ?? text(n.content)),
      publishedAt,
    });
  }
  return out;
}
