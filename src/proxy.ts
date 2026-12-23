import { NextResponse, type NextRequest } from "next/server";
import { adminAllowed } from "@/lib/admin";

/** Asks for the admin password before anything under /admin is served. */
export function proxy(request: NextRequest) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return new NextResponse("Not found", { status: 404 });
  if (adminAllowed(request.headers.get("authorization"), password)) return NextResponse.next();
  return new NextResponse("Sign in to continue.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Suffragia admin", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/admin/:path*"],
};
