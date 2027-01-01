import { siteUrl } from "@/lib/site";
import { BROWSER_EVENTS, isBot, viewSource, type EventName } from "@/lib/traffic";
import { countEvent, countView } from "@/lib/traffic-db";

/**
 * Where a visitor's browser reports a page opened, or one of the few events
 * only it can know about. What is kept is a count; see src/lib/traffic.ts.
 * The answer is always empty, whether or not anything was counted.
 */
export async function POST(request: Request) {
  const done = new Response(null, { status: 204 });
  if (isBot(request.headers.get("user-agent"))) return done;
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 2000) return done;
    body = JSON.parse(text);
  } catch {
    return done;
  }
  if (!body || typeof body !== "object") return done;
  const { path, referrer, named, event } = body as Record<string, unknown>;
  if (typeof event === "string") {
    if ((BROWSER_EVENTS as readonly string[]).includes(event)) await countEvent(event as EventName);
    return done;
  }
  if (typeof path !== "string") return done;
  const own = request.headers.get("host") ?? new URL(siteUrl()).host;
  await countView(path, viewSource(typeof referrer === "string" ? referrer : null, own, typeof named === "string" ? named : null));
  return done;
}
