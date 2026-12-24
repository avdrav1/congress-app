/**
 * Plain-English summaries of state bills. Unlike the federal summaries these
 * are written through Claude Code signed in with a Claude plan (`claude -p`),
 * not through the API, so the work draws on the plan's usage limits. Called
 * only from `pnpm summarize:states`, on a machine where Claude Code is signed in.
 */
import { countUse, LimitReached, readClaudeCodeEvents, runClaudeCode, type ClaudeCodeReply } from "./claude-code";
import { HEADLINE_WORDS, SYSTEM as FEDERAL_SYSTEM, wordCount, type PlainSummary } from "./summarize";

export { LimitReached, planUse } from "./claude-code";

export const STATE_SUMMARY_MODEL = process.env.STATE_SUMMARY_MODEL || "claude-opus-5-5";
export const POINT_WORDS = 40;

const FEDERAL_SUBJECT = "bills and resolutions before the United States Congress";
const FEDERAL_FORM =
  "Give a one-sentence headline of at most 30 words (count them), then two to five points with the main provisions, most significant first. A very short measure may need only two points; do not pad.";

const STATE_FORM = `Length and register matter as much as accuracy here, because these readers will stop at the first thing that reads like a statute book:

- Give a one-sentence headline of at most ${HEADLINE_WORDS} words (count them), then two to four points, most significant first. Each point is one or two sentences and at most ${POINT_WORDS} words. A short or single-purpose bill needs only two points; do not pad to fill the form, and do not give a point to the effective date, definitions, codification instructions or reporting copies unless that is one of the main things the bill does.
- Choose what matters to a resident of the state and leave the rest out. A summary is not an inventory of sections. Fold a condition or a date into the point it belongs to.
- Name laws and offices in words ("the state's wiretapping law", "the pharmacy commission"), not by citation. Do not write section, chapter or statute numbers such as "42 Pa.C.S. § 67A01" or "subsection (c)", and do not narrate the bill's structure ("Section 2 adds a paragraph to...").
- Start the headline with a verb in the present tense ("Requires...", "Creates...", "Raises...") and write as if the reader has only this page.

The text was read out of the legislature's published file, often a PDF. That can lose the marks showing what a bill removes and adds, and can leave page headers and line numbers in the text. Handle this silently: the summary must never mention the file, the text, its formatting, missing marks, or what you could or could not see. Where old and new wording sit side by side and it is not clear which is new, describe what the provision now covers without stating a before-and-after; if you cannot tell what a figure was before, give only the new figure. If the text turns out to be only an amendment to the bill, summarize what the amendment changes, in the same plain form, and begin the headline with "Amends the bill to".`;

/** The federal instructions with the subject and the closing form swapped for the state ones. */
export function stateSystemPrompt(): string {
  if (!FEDERAL_SYSTEM.includes(FEDERAL_SUBJECT) || !FEDERAL_SYSTEM.includes(FEDERAL_FORM)) {
    throw new Error("the federal summary prompt changed; update the state prompt to match");
  }
  return FEDERAL_SYSTEM.replace(FEDERAL_SUBJECT, "bills in state legislatures in the United States that have passed at least one chamber").replace(FEDERAL_FORM, STATE_FORM);
}

const SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    headline: { type: "string", description: `One sentence, at most ${HEADLINE_WORDS} words, starting with a present-tense verb, saying what the measure does.` },
    points: {
      type: "array",
      items: { type: "string" },
      description: `Two to four points, each one or two sentences and at most ${POINT_WORDS} words, covering the main provisions in order of importance.`,
    },
  },
  required: ["headline", "points"],
  additionalProperties: false,
});

/** Reads what `claude -p --output-format stream-json` printed and takes the summary out of it. */
export function readClaudeCodeOutput(stdout: string): ClaudeCodeReply & { summary: PlainSummary | null } {
  const reply = readClaudeCodeEvents(stdout);
  if (reply.error) return { ...reply, summary: null };
  const out = reply.output as { headline?: unknown; points?: unknown } | undefined;
  const points = Array.isArray(out?.points) ? out.points.filter((p): p is string => typeof p === "string").map((p) => p.trim()).filter(Boolean) : [];
  if (!out || typeof out.headline !== "string" || !out.headline.trim() || points.length === 0) {
    return { ...reply, summary: null, error: "the response did not contain a summary" };
  }
  return { ...reply, summary: { headline: out.headline.trim(), points } };
}

/** One request through Claude Code: no tools, no project settings, only the given instructions. */
async function ask(system: string, prompt: string): Promise<PlainSummary> {
  const stdout = await runClaudeCode({ model: STATE_SUMMARY_MODEL, effort: "medium", system, prompt, schema: SCHEMA });
  const reply = readClaudeCodeOutput(stdout);
  countUse(reply);
  if (reply.summary) return reply.summary;
  if (reply.limit) throw new LimitReached(reply.error ?? "the plan's usage limit was reached");
  throw new Error(reply.error ?? stdout.slice(0, 300));
}

const show = (s: PlainSummary) => `Headline: ${s.headline}\n${s.points.map((p) => `- ${p}`).join("\n")}`;

export interface StateSummaryInput {
  /** For example "Georgia HB 651". */
  label: string;
  title: string;
  text: string;
}

/**
 * Writes the summary in two requests, as the federal job does: a draft, then a
 * fresh reading that checks the draft against the text and returns it corrected.
 */
export async function summarizeStateBill(input: StateSummaryInput): Promise<PlainSummary & { corrected: boolean }> {
  const system = stateSystemPrompt();
  const about = `${input.label}, "${input.title}"`;
  const text = `This is the text of ${about}.\n\n<bill_text>\n${input.text}\n</bill_text>\n\n`;
  const draft = await ask(system, `${text}Summarize ${about}.`);
  let summary = await ask(
    system,
    `${text}Below is a draft summary of ${about}, written by someone else. Check it against the text before it is published. Go through every claim: each number, date, deadline and count; who must or may do what; whether a provision is conditional; whether a list reads as complete when it is not. Count listed items yourself. Then return the summary as it should be published: keep what the text supports, in the draft's words where they are right, and correct or remove what it does not. If the draft leaves out one of the measure's main provisions, put it in place of a lesser one. A correction replaces the wrong words; it does not add a sentence. The published summary keeps to the form: two to four points, each one or two sentences and at most ${POINT_WORDS} words, no statute citations, and no mention of the file or its formatting. If the draft breaks that form, fix it by cutting secondary detail.\n\n<draft>\n${show(draft)}\n</draft>`,
  );
  const corrected = show(summary) !== show(draft);
  // The limit on the headline is checked here, not left to the model.
  for (let attempt = 0; wordCount(summary.headline) > HEADLINE_WORDS; attempt++) {
    if (attempt === 2) throw new Error(`the headline stayed over ${HEADLINE_WORDS} words`);
    const shorter = await ask(
      system,
      `This summary of ${about} is ready to publish except that its headline is ${wordCount(summary.headline)} words and the limit is ${HEADLINE_WORDS}. Return it with a shorter headline and the points unchanged. Cut detail that the points already carry; do not add or change any fact.\n\n<summary>\n${show(summary)}\n</summary>`,
    );
    summary = { headline: shorter.headline, points: summary.points };
  }
  return { ...summary, corrected };
}
