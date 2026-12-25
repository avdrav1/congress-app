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

export const SYSTEM = `You write short summaries of bills and resolutions before the United States Congress for a public website. The readers are members of the general public who want to know what their representatives are voting on. Most have no legal or political background, and they come from every part of the political spectrum.

The site exists so that people can read the record and judge it for themselves, so a summary must describe what the text does and stop there. The same summary has to read as fair to someone who supports the measure and to someone who opposes it. That means:

- Describe what the text would change, for whom, and when: who must do something, who may do something, who receives or pays money and how much, which existing law is amended or repealed. Prefer the specific figure, date or agency to a general description.
- Take the content from the legislative text itself. Short titles and findings sections are written by sponsors to persuade, so do not adopt their framing or repeat their claims as fact. If you mention the short title, treat it only as a name.
- Do not predict effects, attribute motives, mention parties or sponsors, or use words that signal approval or disapproval. Do not say whether the measure is good, needed, controversial or likely to pass.
- Write in everyday words and short sentences. Where a legal or procedural term is unavoidable, explain it in a few words the first time.
- If the measure does not change the law, say what kind of measure it is instead: for example, a resolution that states the opinion of the House, sets rules for debating another bill, or names a commemorative week.
- Say only what the text supports. If the text is ambiguous or refers to other laws whose content you cannot see, describe the reference plainly and do not guess at its consequences.

Readers will check a summary against the bill, and one wrong detail costs their trust in all of it. These are the places summaries most often go wrong:

- Added detail. Do not describe something the text only names: if the bill refers to "commercial harbor craft" or to "persons under section 10" of another law without saying what or who they are, do not supply an example, a size or a description from your own knowledge. A short, general explanation of a well-known law or procedure the measure relies on is welcome when you are sure of it; say that it comes from that law, not from this text.
- The force of a provision. Keep "must" where the text says "shall" and "may" where it says "may". Keep the scope the text gives: do not turn the sole right to hold events in a building into exclusive use of it, or a shield against some lawsuits into a shield against most. Avoid words that estimate size or reach, such as "most", "broad" or "small".
- Conditions. If a provision applies only after a finding, a date or another event, say so with that provision. Do not set it beside unconditional provisions as if it were one of them.
- Lists and counts. If you name some of several things the text requires, show that the list is partial ("including"). Before you give a count, count the items; if you are not certain, leave the number out.
- Claims in the text. When the text asserts something as fact in its findings or in the name of an offence, report it as what the bill says, not as established.
- Terms. Explain or replace words a general reader would not know (a "redemption" is cashing out shares in a fund; a "franchisor" is the company that licenses its brand). Spell out an agency's name the first time it appears.

Give a one-sentence headline of at most 30 words (count them), then two to five points with the main provisions, most significant first. A very short measure may need only two points; do not pad.`;

export interface SummaryInput {
  /** For example "H.R. 144". */
  label: string;
  title: string;
  /** The stage of the text, for example "Engrossed in House". */
  versionType: string;
  text: string;
}

export class SummaryDeclined extends Error {}

/** Texts longer than this get a second reading: the draft is checked against the text in a fresh request. 0 means every text. */
export const CHECK_OVER_CHARS = 0;
export const HEADLINE_WORDS = 30;

export const wordCount = (text: string) => (text.match(/\S+/g) ?? []).length;

/** Tokens used since the process started, for the job's closing line. */
export const usage = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };

type Stream = Anthropic["beta"]["messages"]["stream"];

async function send<T>(client: Anthropic, format: z.ZodType<T>, params: Pick<Parameters<Stream>[0], "system" | "messages">): Promise<T> {
  // Streamed, because reading a long bill takes minutes and a plain request can time out before it answers.
  const response = await client.beta.messages
    .stream({
      model: SUMMARY_MODEL,
      max_tokens: 16000,
      // If the model declines a text, the API retries it on another model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: zodOutputFormat(format) },
      ...params,
    })
    .finalMessage();
  usage.input += response.usage.input_tokens;
  usage.cacheWrite += response.usage.cache_creation_input_tokens ?? 0;
  usage.cacheRead += response.usage.cache_read_input_tokens ?? 0;
  usage.output += response.usage.output_tokens;
  if (response.stop_reason === "refusal") {
    throw new SummaryDeclined(`the model declined (${response.stop_details?.category ?? "no category given"})`);
  }
  if (response.stop_reason === "max_tokens") throw new Error("the response was cut off before it finished");
  const out = response.parsed_output;
  if (!out) throw new Error("the response did not contain what was asked for");
  return out as T;
}

async function ask(client: Anthropic, params: Pick<Parameters<Stream>[0], "system" | "messages">): Promise<PlainSummary> {
  const out = await send(client, PlainSummary, params);
  if (!out.headline.trim() || out.points.length === 0) throw new Error("the response did not contain a summary");
  return { headline: out.headline.trim(), points: out.points.map((p) => p.trim()).filter(Boolean) };
}

const show = (s: PlainSummary) => `Headline: ${s.headline}\n${s.points.map((p) => `- ${p}`).join("\n")}`;

/** The limit on the headline is checked here, not left to the model. */
async function withShortHeadline(client: Anthropic, about: string, summary: PlainSummary): Promise<PlainSummary> {
  for (let attempt = 0; wordCount(summary.headline) > HEADLINE_WORDS; attempt++) {
    if (attempt === 2) throw new Error(`the headline stayed over ${HEADLINE_WORDS} words`);
    const shorter = await ask(client, {
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `This summary of ${about} is ready to publish except that its headline is ${wordCount(summary.headline)} words and the limit is ${HEADLINE_WORDS}. Return it with a shorter headline and the points unchanged. Cut detail that the points already carry; do not add or change any fact.\n\n<summary>\n${show(summary)}\n</summary>`,
        },
      ],
    });
    summary = { headline: shorter.headline, points: summary.points };
  }
  return summary;
}

export interface SummaryResult extends PlainSummary {
  /** Whether the draft was checked against the text in a second request. */
  checked: boolean;
  /** Whether that check changed anything. */
  corrected: boolean;
}

/**
 * Writes the summary. The text is read twice (by default; see CHECK_OVER_CHARS): the second request starts
 * afresh with the same text and the draft, and returns the summary with
 * anything the text does not support put right. The text is the same in both
 * requests and comes first, so the second reads it from the prompt cache.
 */
export async function summarizeBill(client: Anthropic, input: SummaryInput, checkOver = CHECK_OVER_CHARS): Promise<SummaryResult> {
  const check = input.text.length > checkOver;
  const about = `${input.label}, "${input.title}"`;
  const text: Anthropic.Beta.BetaTextBlockParam = {
    type: "text",
    text: `This is the text of ${about} at the stage "${input.versionType}".\n\n<bill_text>\n${input.text}\n</bill_text>`,
    ...(check ? { cache_control: { type: "ephemeral" as const } } : {}),
  };
  const request = (instruction: string) => ask(client, { system: SYSTEM, messages: [{ role: "user", content: [text, { type: "text", text: instruction }] }] });

  let summary = await request(`Summarize ${about}.`);
  let corrected = false;
  if (check) {
    const draft = summary;
    summary = await request(
      `Below is a draft summary of ${about}, written by someone else. Check it against the text before it is published. Go through every claim: each number, date, deadline and count; who must or may do what; whether a provision is conditional; whether a list reads as complete when it is not. Count listed items yourself. Then return the summary as it should be published: keep what the text supports, in the draft's words where they are right, and correct or remove what it does not. If the draft leaves out one of the measure's main provisions, add it. Keep the form: two to five points of one or two short sentences each. A correction should replace the wrong words, not add a paragraph; leave secondary detail out.\n\n<draft>\n${show(draft)}\n</draft>`,
    );
    corrected = show(summary) !== show(draft);
  }
  summary = await withShortHeadline(client, about, summary);
  return { ...summary, checked: check, corrected };
}

/**
 * Plain text longer than this is read in parts. The model reads 1,000,000
 * tokens at once and legislative text runs near three characters a token, so
 * this leaves room for the instructions and the answer.
 */
export const SINGLE_READ_CHARS = 2_000_000;
/** The length each part of a longer text is cut to, about half the model's window. */
export const PART_CHARS = 1_500_000;

/**
 * Writes the summary of a bill too long to read in one request. Each part is
 * read whole and its main provisions noted; the summary is written from the
 * notes on every part, then checked against each part's text in turn. Nothing
 * is left unread. The parts are held in the prompt cache for an hour, so the
 * check reads each from there.
 */
export async function summarizeLongBill(client: Anthropic, input: Omit<SummaryInput, "text"> & { parts: string[] }): Promise<SummaryResult> {
  const about = `${input.label}, "${input.title}"`;
  const n = input.parts.length;
  const part = (i: number): Anthropic.Beta.BetaTextBlockParam => ({
    type: "text",
    text: `The text of ${about} at the stage "${input.versionType}" is too long to read at once, so it is divided into ${n} parts in order. This is part ${i + 1} of ${n}.\n\n<bill_text part="${i + 1}">\n${input.parts[i]}\n</bill_text>`,
    cache_control: { type: "ephemeral", ttl: "1h" },
  });
  // Notes and the check ask for the same form of answer, because the form is part of what the cache matches on.
  const request = (i: number, instruction: string) =>
    ask(client, { system: SYSTEM, messages: [{ role: "user", content: [part(i), { type: "text", text: instruction }] }] });

  const notes: PlainSummary[] = [];
  for (let i = 0; i < n; i++) {
    notes.push(
      await request(
        i,
        `Do not write the published summary yet. Write notes on this part for a colleague who will write the summary of the whole measure from your notes and the notes on the other parts, without seeing the text. As the headline, say in one sentence what this part covers. As the points, list its main provisions, most significant to the public first; for these notes the limit of five does not apply, so give up to 15, each one or two sentences with the figures, dates and agencies the text gives, and say which division or title it is in. Follow every rule above about accuracy and neutral wording.`,
      ),
    );
  }

  const draft = await ask(client, {
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `${about} at the stage "${input.versionType}" is too long to read at once. Below are notes on the main provisions of each of its ${n} parts, in order, each written by someone who read that part in full. Summarize the measure as a whole from them: the headline should say what kind of measure it is and what it covers, and the points should be its most significant provisions wherever they fall, not one point for each part. Use only what the notes say.\n\n${notes
          .map((note, i) => `<notes part="${i + 1}">\nCovers: ${note.headline}\n${note.points.map((p) => `- ${p}`).join("\n")}\n</notes>`)
          .join("\n\n")}`,
      },
    ],
  });

  let summary = draft;
  for (let i = 0; i < n; i++) {
    summary = await request(
      i,
      `Below is a draft summary of the whole of ${about}, written from notes on each part. Check it against this part before it is published. Go through every claim this part's text bears on: each number, date, deadline and count; who must or may do what; whether a provision is conditional; whether a list reads as complete when it is not. Leave unchanged any claim about a matter this part does not cover; another part supports it and is checked separately. Then return the whole summary as it should be published: keep what is right in the draft's words, and correct or remove what this part's text contradicts. Keep the form: two to five points of one or two short sentences each.\n\n<draft>\n${show(summary)}\n</draft>`,
    );
  }
  const corrected = show(summary) !== show(draft);
  summary = await withShortHeadline(client, about, summary);
  return { ...summary, checked: true, corrected };
}
