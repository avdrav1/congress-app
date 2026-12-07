/**
 * Plain-English bill summaries, written by Claude from the text of the bill.
 * Called only from the `pnpm summarize` job; the web app reads the stored
 * result and never calls the model while serving a page.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

export const SUMMARY_MODEL = process.env.SUMMARY_MODEL || "claude-opus-5-5";

const PlainSummary = z.object({
  headline: z.string().describe("One sentence, at most 30 words, saying what the measure would do."),
  points: z
    .array(z.string())
    .describe("Two to five points, each one or two short sentences, covering the main provisions in order of importance."),
});
export type PlainSummary = z.infer<typeof PlainSummary>;

const SYSTEM = `You write short summaries of bills and resolutions before the United States Congress for a public website. The readers are members of the general public who want to know what their representatives are voting on. Most have no legal or political background, and they come from every part of the political spectrum.

The site exists so that people can read the record and judge it for themselves, so a summary must describe what the text does and stop there. The same summary has to read as fair to someone who supports the measure and to someone who opposes it. That means:

- Describe what the text would change, for whom, and when: who must do something, who may do something, who receives or pays money and how much, which existing law is amended or repealed. Prefer the specific figure, date or agency to a general description.
- Take the content from the legislative text itself. Short titles and findings sections are written by sponsors to persuade, so do not adopt their framing or repeat their claims as fact. If you mention the short title, treat it only as a name.
- Do not predict effects, attribute motives, mention parties or sponsors, or use words that signal approval or disapproval. Do not say whether the measure is good, needed, controversial or likely to pass.
- Write in everyday words and short sentences. Where a legal or procedural term is unavoidable, explain it in a few words the first time.
- If the measure does not change the law, say what kind of measure it is instead: for example, a resolution that states the opinion of the House, sets rules for debating another bill, or names a commemorative week.
- Say only what the text supports. If the text is ambiguous or refers to other laws whose content you cannot see, describe the reference plainly and do not guess at its consequences.

Give a one-sentence headline, then two to five points with the main provisions, most significant first. A very short measure may need only two points; do not pad.`;

export interface SummaryInput {
  /** For example "H.R. 144". */
  label: string;
  title: string;
  /** The stage of the text, for example "Engrossed in House". */
  versionType: string;
  text: string;
}

export class SummaryDeclined extends Error {}

export async function summarizeBill(client: Anthropic, input: SummaryInput): Promise<PlainSummary> {
  const response = await client.beta.messages.parse({
    model: SUMMARY_MODEL,
    max_tokens: 16000,
    // If the model declines a text, the API retries it on another model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: zodOutputFormat(PlainSummary) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Summarize ${input.label}, "${input.title}". This is the text at the stage "${input.versionType}".\n\n<bill_text>\n${input.text}\n</bill_text>`,
      },
    ],
  });
  if (response.stop_reason === "refusal") {
    throw new SummaryDeclined(`the model declined (${response.stop_details?.category ?? "no category given"})`);
  }
  if (response.stop_reason === "max_tokens") throw new Error("the response was cut off before it finished");
  const out = response.parsed_output;
  if (!out || !out.headline.trim() || out.points.length === 0) throw new Error("the response did not contain a summary");
  return { headline: out.headline.trim(), points: out.points.map((p) => p.trim()).filter(Boolean) };
}
