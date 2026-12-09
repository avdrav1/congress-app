import { cookies } from "next/headers";
import type { District, StateDistricts } from "./district";
import { cleanIssues } from "./issues";

export const DISTRICT_COOKIE = "district";

export function encodeDistrict(d: District): string {
  return `${d.state}-${d.district}`;
}

export function decodeDistrict(value: string | undefined): District | null {
  const m = /^([A-Z]{2})-(\d{1,2})$/.exec(value ?? "");
  if (!m) return null;
  return { state: m[1], district: Number(m[2]) };
}

/** The visitor's saved district, if they have looked one up. Only the state and district number are kept. */
export async function readDistrict(): Promise<District | null> {
  return decodeDistrict((await cookies()).get(DISTRICT_COOKIE)?.value);
}

export const STATE_DISTRICTS_COOKIE = "state-districts";

export function encodeStateDistricts(d: StateDistricts): string {
  return [d.state, d.upper ?? "", d.lower ?? ""].map(encodeURIComponent).join("~");
}

export function decodeStateDistricts(value: string | undefined): StateDistricts | null {
  const parts = (value ?? "").split("~");
  if (parts.length !== 3) return null;
  let state: string, upper: string, lower: string;
  try {
    [state, upper, lower] = parts.map(decodeURIComponent);
  } catch {
    return null;
  }
  if (!/^[A-Z]{2}$/.test(state) || upper.length > 60 || lower.length > 60) return null;
  return { state, upper: upper || null, lower: lower || null };
}

/**
 * The visitor's state legislative districts. Set only by an address lookup: a
 * ZIP code cannot place them. Null when they are not known, or belong to a
 * different state from the saved congressional district.
 */
export async function readStateDistricts(): Promise<StateDistricts | null> {
  const jar = await cookies();
  const found = decodeStateDistricts(jar.get(STATE_DISTRICTS_COOKIE)?.value);
  const district = decodeDistrict(jar.get(DISTRICT_COOKIE)?.value);
  return found && district && found.state === district.state ? found : null;
}

export const ISSUES_COOKIE = "issues";

/** The issues the visitor chose to follow, as slugs. Empty when none were chosen. */
export async function readIssues(): Promise<string[]> {
  return cleanIssues(((await cookies()).get(ISSUES_COOKIE)?.value ?? "").split(","));
}
