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

/**
 * A bill too long to read in one request, as the fewest parts of about equal
 * length that each stay near `maxChars` of plain text. Cuts fall where a
 * division or title begins, so no provision is split; a text without those
 * marks is cut at the end of a line.
 */
export function billTextParts(source: string, maxChars: number): string[] {
  const whole = billText(source);
  const count = Math.ceil(whole.length / maxChars);
  if (count <= 1) return [whole];
  const marks = [...source.matchAll(/<(?:division|title)\b/gi)].map((m) => m.index);
  if (marks.length < count) {
    // No structure to cut at: cut the plain text at the line end nearest each even share.
    const cuts = Array.from({ length: count - 1 }, (_, i) => {
      const target = Math.round(((i + 1) * whole.length) / count);
      const at = whole.indexOf("\n", target);
      return at < 0 ? target : at + 1;
    });
    return [0, ...cuts].map((from, i) => whole.slice(from, cuts[i] ?? whole.length).trim()).filter(Boolean);
  }
  const cuts: number[] = [];
  for (let i = 1; i < count; i++) {
    const target = (i * source.length) / count;
    const last = cuts[cuts.length - 1] ?? 0;
    const open = marks.filter((m) => m > last);
    if (open.length === 0) break;
    cuts.push(open.reduce((best, m) => (Math.abs(m - target) < Math.abs(best - target) ? m : best)));
  }
  return [0, ...cuts].map((from, i) => billText(source.slice(from, cuts[i] ?? source.length))).filter(Boolean);
}
