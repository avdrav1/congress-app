/**
 * Requests made through Claude Code signed in with a Claude plan (`claude -p`),
 * not through the API, so the work draws on the plan's usage limits. Used by
 * the state summaries and the state topics, on a machine where Claude Code is
 * signed in; the server is not one.
 */
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

/** The plan's usage limit was reached; the job stops and picks up on its next run. */
export class LimitReached extends Error {}

export interface PlanUse {
  /** What the same work would have cost at API prices, as Claude Code reports it. */
  listCost: number;
  inputTokens: number;
  outputTokens: number;
  requests: number;
  /** Share of each of the plan's limits used so far, 0 to 1, as last reported. */
  windows: Record<string, number>;
}
export const planUse: PlanUse = { listCost: 0, inputTokens: 0, outputTokens: 0, requests: 0, windows: {} };

export interface ClaudeCodeReply {
  /** The answer in the form the request asked for; undefined when there was none. */
  output: unknown;
  error: string | null;
  limit: boolean;
  listCost: number;
  inputTokens: number;
  outputTokens: number;
  windows: Record<string, number>;
}

/** Reads what `claude -p --output-format stream-json` printed: one JSON object per line. */
export function readClaudeCodeEvents(stdout: string): ClaudeCodeReply {
  const reply: ClaudeCodeReply = { output: undefined, error: "Claude Code returned no result", limit: false, listCost: 0, inputTokens: 0, outputTokens: 0, windows: {} };
  for (const line of stdout.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === "rate_limit_event") {
      const info = (event.rate_limit_info ?? {}) as { status?: string; unifiedWindows?: Record<string, { utilization?: number; status?: string }> };
      for (const [name, w] of Object.entries(info.unifiedWindows ?? {})) {
        if (typeof w.utilization === "number") reply.windows[name] = w.utilization;
        if (w.status && w.status !== "allowed" && w.status !== "allowed_warning") reply.limit = true;
      }
      if (info.status && info.status !== "allowed" && info.status !== "allowed_warning") reply.limit = true;
    }
    if (event.type !== "result") continue;
    const usage = (event.usage ?? {}) as Record<string, number>;
    reply.listCost = Number(event.total_cost_usd ?? 0);
    reply.inputTokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    reply.outputTokens = usage.output_tokens ?? 0;
    const text = typeof event.result === "string" ? event.result : "";
    if (event.is_error || event.subtype !== "success") {
      reply.output = undefined;
      reply.error = text.slice(0, 300) || `Claude Code stopped (${String(event.subtype)})`;
      if (event.api_error_status === 429 || /usage limit|rate limit|limit reached|out of (extra )?usage/i.test(text)) reply.limit = true;
      continue;
    }
    reply.output = event.structured_output;
    reply.error = null;
  }
  return reply;
}

/** Adds one reply to the running totals for the job. */
export function countUse(reply: ClaudeCodeReply): void {
  planUse.requests++;
  planUse.listCost += reply.listCost;
  planUse.inputTokens += reply.inputTokens;
  planUse.outputTokens += reply.outputTokens;
  Object.assign(planUse.windows, reply.windows);
}

export interface ClaudeCodeRequest {
  model: string;
  effort: "low" | "medium" | "high";
  system: string;
  prompt: string;
  /** JSON Schema, as text, for the form of the answer. */
  schema: string;
}

/** One request: no tools, no project settings, only the given instructions. Returns what Claude Code printed. */
export function runClaudeCode({ model, effort, system, prompt, schema }: ClaudeCodeRequest): Promise<string> {
  // An API key in the environment would make Claude Code bill the API instead of the plan.
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("ANTHROPIC_") || key === "CLAUDE_CODE_USE_BEDROCK" || key === "CLAUDE_CODE_USE_VERTEX") delete env[key];
  const args = [
    "-p", "--model", model, "--effort", effort, "--tools", "", "--disable-slash-commands", "--strict-mcp-config",
    "--setting-sources", "", "--no-session-persistence", "--system-prompt", system, "--output-format", "stream-json", "--verbose", "--json-schema", schema,
  ];
  return new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 15 * 60 * 1000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(out || err);
    });
    child.stdin.end(prompt);
  });
}
