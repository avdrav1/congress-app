import { redirect } from "next/navigation";
import { db } from "@/lib/db";

/** The link in the confirmation email. Marks the address as confirmed and shows the result. */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const found = token
    ? await db.subscriber.updateMany({ where: { token, unsubscribedAt: null }, data: { confirmedAt: new Date() } })
    : { count: 0 };
  redirect(found.count ? "/subscribe/confirmed" : "/subscribe/expired");
}
