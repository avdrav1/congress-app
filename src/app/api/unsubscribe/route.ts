import { db } from "@/lib/db";
import { countEvent } from "@/lib/traffic-db";

/** One-click unsubscribe, called by mail programs from the List-Unsubscribe header. */
export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (token) {
    const stopped = await db.subscriber.updateMany({ where: { token, unsubscribedAt: null }, data: { unsubscribedAt: new Date() } });
    if (stopped.count) await countEvent("unsubscribe");
  }
  return new Response(null, { status: 200 });
}
