/** The one check that guards the moderation pages: HTTP basic auth against ADMIN_PASSWORD. */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Whether an Authorization header carries the admin password. Any user name
 * is accepted. With no password configured nobody gets in.
 */
export function adminAllowed(authorization: string | null | undefined, password: string | undefined): boolean {
  if (!password) return false;
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authorization ?? "");
  if (!m) return false;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const at = decoded.indexOf(":");
  if (at < 0) return false;
  return timingSafeEqual(digest(decoded.slice(at + 1)), digest(password));
}
