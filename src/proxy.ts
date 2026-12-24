import { NextResponse, type NextRequest } from "next/server";
import { adminAllowed } from "@/lib/admin";
import { db } from "@/lib/db";
import { notFoundHtml, recordsFor, type RecordRef } from "@/lib/records";

/** Asks for the admin password before anything under /admin is served. */
function admin(request: NextRequest) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return new NextResponse("Not found", { status: 404 });
  if (adminAllowed(request.headers.get("authorization"), password)) return NextResponse.next();
  return new NextResponse("Sign in to continue.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Suffragia admin", charset="UTF-8"' },
  });
}

// Records already seen to exist. They are not deleted in the normal run of things, so only "yes" is remembered.
const known = new Set<string>();
const KNOWN_MAX = 50_000;

async function exists(ref: Exclude<RecordRef, "missing" | null>): Promise<boolean> {
  const key = `${ref.kind}:${ref.id}:${ref.seq ?? ""}`;
  if (known.has(key)) return true;
  const { kind, id } = ref;
  const found =
    kind === "member" ? await db.member.findUnique({ where: { bioguideId: id }, select: { bioguideId: true } })
    : kind === "bill" ? await db.bill.findUnique({ where: { id }, select: { id: true } })
    : kind === "vote" ? await db.vote.findUnique({ where: { id }, select: { id: true } })
    : kind === "hearing" ? await db.hearing.findUnique({ where: { id }, select: { id: true } })
    : kind === "omnibus" ? await db.provision.findFirst({ where: { billId: id }, select: { id: true } })
    : kind === "provision" ? await db.provision.findFirst({ where: { billId: id, seq: ref.seq }, select: { id: true } })
    : kind === "stateBill" ? await db.stateBill.findUnique({ where: { id }, select: { id: true } })
    : await db.stateLegislator.findUnique({ where: { id }, select: { id: true } });
  if (found) {
    if (known.size >= KNOWN_MAX) known.clear();
    known.add(key);
  }
  return !!found;
}

/**
 * Pages are sent in parts, and the first part goes out with "200 OK" before a
 * page can find that its record is missing. So the check is made here, ahead
 * of the page: an address for a member, bill, vote, hearing or state record
 * that does not exist is answered here with a not-found page and a real 404.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return admin(request);
  const refs = recordsFor(pathname);
  let missing = refs.includes("missing");
  if (!missing) {
    try {
      for (const ref of refs) if (ref && ref !== "missing" && !(await exists(ref))) missing = true;
    } catch {
      // If the database cannot be asked, let the page answer as it would have.
      return NextResponse.next();
    }
  }
  if (!missing) return NextResponse.next();
  return new NextResponse(notFoundHtml(), { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex" } });
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/members/:path+",
    "/bills/:path+",
    "/votes/:path+",
    "/hearings/:path+",
    "/omnibus/:path+",
    "/state/bills/:path+",
    "/state/legislators/:path+",
    "/state/topics/:path+",
    "/state/:state",
  ],
};
