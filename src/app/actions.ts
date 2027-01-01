"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentCongress } from "@/lib/congress";
import { db } from "@/lib/db";
import { countEvent } from "@/lib/traffic-db";
import { lookupAddress, lookupZip, type District, type StateDistricts } from "@/lib/district";
import { confirmationMail, sendMail } from "@/lib/email";
import { STATE_NAMES, districtLabel } from "@/lib/format";
import { cleanIssues } from "@/lib/issues";
import { DISTRICT_COOKIE, ISSUES_COOKIE, STATE_DISTRICTS_COOKIE, encodeDistrict, encodeStateDistricts, readDistrict, readIssues, readStateDistricts } from "@/lib/location";

export interface LookupState {
  error?: string;
  /** Set when a ZIP code spans districts and the visitor has to pick one. */
  choices?: District[];
  query?: string;
}

/** Saves the congressional district, and the state districts when an address gave them; a ZIP code clears any saved before. */
async function saveDistrict(d: District, stateDistricts: StateDistricts | null = null): Promise<void> {
  const jar = await cookies();
  const options = {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  } as const;
  jar.set(DISTRICT_COOKIE, encodeDistrict(d), options);
  if (stateDistricts && (stateDistricts.upper || stateDistricts.lower)) jar.set(STATE_DISTRICTS_COOKIE, encodeStateDistricts(stateDistricts), options);
  else jar.delete(STATE_DISTRICTS_COOKIE);
}

export async function findDistrict(_prev: LookupState, formData: FormData): Promise<LookupState> {
  const query = String(formData.get("q") ?? "").trim().slice(0, 200);
  if (!query) return { error: "Enter a street address or a five-digit ZIP code." };
  const congress = currentCongress();

  let found: District | null = null;
  let stateDistricts: StateDistricts | null = null;
  const zip = /^(\d{5})(-\d{4})?$/.exec(query);
  if (zip) {
    const candidates = await lookupZip(db, zip[1], congress);
    if (candidates.length === 0) {
      return { query, error: `No congressional district was found for ZIP code ${zip[1]}. Try a street address.` };
    }
    if (candidates.length > 1 && candidates[0].share < 0.98) {
      return { query, choices: candidates.map(({ state, district }) => ({ state, district })) };
    }
    found = candidates[0];
  } else {
    let match;
    try {
      match = await lookupAddress(query, congress);
    } catch {
      return { query, error: "The address service did not respond. Try again, or enter a ZIP code." };
    }
    if (!match) {
      return { query, error: "That address could not be placed. Check the street, city and state, or enter a ZIP code." };
    }
    found = match;
    stateDistricts = match.stateDistricts;
  }
  await saveDistrict({ state: found.state, district: found.district }, stateDistricts);
  await countEvent("lookup");
  redirect("/");
}

export async function chooseDistrict(formData: FormData): Promise<void> {
  const state = String(formData.get("state") ?? "");
  const district = Number(formData.get("district"));
  if (!STATE_NAMES[state] || !Number.isInteger(district) || district < 0 || district > 99) return;
  await saveDistrict({ state, district });
  await countEvent("lookup");
  redirect("/");
}

export async function clearDistrict(): Promise<void> {
  const jar = await cookies();
  jar.delete(DISTRICT_COOKIE);
  jar.delete(STATE_DISTRICTS_COOKIE);
  redirect("/");
}

/** Saves the issues ticked in the picker, then returns to the page the form was on. */
export async function saveIssues(formData: FormData): Promise<void> {
  const issues = cleanIssues(formData.getAll("issue").map(String));
  const jar = await cookies();
  if (issues.length) {
    jar.set(ISSUES_COOKIE, issues.join(","), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
  } else {
    jar.delete(ISSUES_COOKIE);
  }
  redirect(formData.get("back") === "digest" ? "/digest" : "/");
}

export interface SubscribeState {
  error?: string;
  done?: boolean;
  email?: string;
}

/**
 * Signs an email address up for the weekly digest for the saved district and
 * issues. Nothing is sent until the address is confirmed from the link mailed
 * to it. The reply is the same whether or not the address was already on the
 * list, so the form cannot be used to find out who subscribes.
 */
export async function subscribe(_prev: SubscribeState, formData: FormData): Promise<SubscribeState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { email, error: "Enter an email address, such as name@example.com." };
  const district = await readDistrict();
  if (!district) return { email, error: "Look up your district first, so the digest can cover your own members." };
  const issues = await readIssues();
  // Known only when the district came from a street address; the digest then covers state legislators too.
  const stateDistricts = await readStateDistricts();
  const place = { ...district, stateUpper: stateDistricts?.upper ?? null, stateLower: stateDistricts?.lower ?? null };

  const existing = await db.subscriber.findUnique({ where: { email } });
  const active = existing?.confirmedAt && !existing.unsubscribedAt;
  // One confirmation message per address every ten minutes at most.
  const recently = existing?.confirmSentAt && Date.now() - existing.confirmSentAt.getTime() < 10 * 60 * 1000;
  if (active) {
    await db.subscriber.update({ where: { email }, data: { ...place, issues } });
  } else if (!recently) {
    const token = randomBytes(24).toString("base64url");
    const data = { ...place, issues, token, confirmSentAt: new Date(), confirmedAt: null, unsubscribedAt: null };
    await db.subscriber.upsert({ where: { email }, create: { email, ...data }, update: data });
    await countEvent("signup");
    try {
      await sendMail(confirmationMail(email, token, districtLabel(district.state, district.district)));
    } catch (err) {
      console.error("Could not send the confirmation message", err);
      return { email, error: "The confirmation message could not be sent. Try again in a few minutes." };
    }
  }
  return { done: true };
}

export async function unsubscribe(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  if (token) {
    const stopped = await db.subscriber.updateMany({ where: { token, unsubscribedAt: null }, data: { unsubscribedAt: new Date() } });
    if (stopped.count) await countEvent("unsubscribe");
  }
  redirect("/unsubscribe?done=1");
}
