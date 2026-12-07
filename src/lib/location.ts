import { cookies } from "next/headers";
import type { District } from "./district";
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

export const ISSUES_COOKIE = "issues";

/** The issues the visitor chose to follow, as slugs. Empty when none were chosen. */
export async function readIssues(): Promise<string[]> {
  return cleanIssues(((await cookies()).get(ISSUES_COOKIE)?.value ?? "").split(","));
}
