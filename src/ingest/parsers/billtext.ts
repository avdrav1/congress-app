const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Elements that end a line of legislative text. */
const BLOCKS =
  "section|subsection|paragraph|subparagraph|clause|subclause|item|subitem|header|enum|text|title|subtitle|part|subpart|chapter|division|toc-entry|quoted-block|whereas|resolution-body|legis-body|preamble|official-title|action|continuation-text|p|tr|row|entry|li|br|pre";

/**
 * Turns a bill's text file from GovInfo (XML, or the older HTML wrapping a
 * <pre> block) into plain text. Front-matter metadata is dropped; the words of
 * the bill are kept in order, one provision per line.
 */
export function billText(source: string): string {
  return source
    .replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[\s\S]*?>/g, "")
    .replace(/<(metadata|dublinCore|head|style|script)\b[\s\S]*?<\/\1>/gi, "")
    .replace(new RegExp(`</?(?:${BLOCKS})\\b[^>]*>`, "gi"), "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[ \t\r\f]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
