"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { adminAllowed } from "@/lib/admin";
import { cleanReport, dayHash, dayKey, mayReport, mayStart, represents, stillOpen } from "@/lib/calls";
import { db } from "@/lib/db";
import { readDistrict } from "@/lib/location";

const DEVICE_COOKIE = "device";
// Without a configured secret the hashes still work but reset when the site restarts.
const SECRET = process.env.CALL_HASH_SECRET || randomBytes(24).toString("base64url");

/**
 * The connection and browser behind a request, as today's hashes. The
 * connection is the last address in X-Forwarded-For, the one the web server
 * saw itself. The browser is a random cookie that says nothing about the
 * person; it is set the first time they open a call card.
 */
async function whoIsCalling(): Promise<{ ipHash: string; deviceHash: string }> {
  const forwarded = (await headers()).get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",").pop()?.trim() || "unknown";
  const jar = await cookies();
  let device = jar.get(DEVICE_COOKIE)?.value;
  if (!device || !/^[\w-]{20,64}$/.test(device)) {
    device = randomBytes(18).toString("base64url");
    jar.set(DEVICE_COOKIE, device, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
  }
  const day = dayKey(new Date());
  return { ipHash: dayHash(SECRET, day, `ip:${ip}`), deviceHash: dayHash(SECRET, day, `device:${device}`) };
}

function startOfToday(): Date {
  return new Date(`${dayKey(new Date())}T00:00:00Z`);
}

export interface StartResult {
  /** Identifies the pending call; the browser keeps it to file the report. */
  token?: string;
  /** Set when this visitor has opened too many call cards today. They can still call. */
  limited?: boolean;
  error?: string;
}

/** Records that a visitor opened the call card for a member and a vote. Nothing about the visitor is kept but whether the member is theirs. */
export async function startCall(memberId: string, voteId: string): Promise<StartResult> {
  if (!/^[A-Z]\d{6}$/.test(memberId) || !/^\d{1,3}-[hs]-\d-\d{1,5}$/.test(voteId)) return { error: "That vote could not be found." };
  const position = await db.votePosition.findUnique({
    where: { voteId_memberId: { voteId, memberId } },
    select: { member: { select: { inOffice: true, chamber: true, state: true, district: true } } },
  });
  if (!position?.member.inOffice) return { error: "That vote could not be found." };

  const { ipHash, deviceHash } = await whoIsCalling();
  const today = { gte: startOfToday() };
  const [ipForMember, deviceForMember, ipTotal] = await Promise.all([
    db.callReport.count({ where: { memberId, ipHash, createdAt: today } }),
    db.callReport.count({ where: { memberId, deviceHash, createdAt: today } }),
    db.callReport.count({ where: { ipHash, createdAt: today } }),
  ]);
  if (!mayStart({ ipForMember, deviceForMember, ipTotal })) return { limited: true };

  const token = randomBytes(18).toString("base64url");
  await db.callReport.create({
    data: { id: token, memberId, voteId, inDistrict: represents(position.member, await readDistrict()), ipHash, deviceHash },
  });
  return { token };
}

export interface ReportState {
  done?: boolean;
  /** True when the report included an account that now waits for review. */
  held?: boolean;
  error?: string;
}

/** Files the one report a pending call can take. */
export async function reportCall(_prev: ReportState, formData: FormData): Promise<ReportState> {
  const token = String(formData.get("token") ?? "");
  const gone = { error: "This call can no longer be reported. Open the call card again to start a new one." };
  if (!/^[\w-]{20,40}$/.test(token)) return gone;
  const call = await db.callReport.findUnique({
    where: { id: token },
    select: { memberId: true, createdAt: true, reportedAt: true, member: { select: { fullName: true, firstName: true, lastName: true } } },
  });
  if (!call || !stillOpen(call.createdAt, new Date())) return gone;
  if (call.reportedAt) return { done: true };

  const report = cleanReport(
    {
      outcome: String(formData.get("outcome") ?? ""),
      position: String(formData.get("position") ?? ""),
      office: String(formData.get("office") ?? ""),
      reason: String(formData.get("reason") ?? "").slice(0, 2000),
    },
    [call.member.fullName, call.member.firstName, call.member.lastName],
  );
  if ("error" in report) return report;

  const { ipHash, deviceHash } = await whoIsCalling();
  const [ipForMember, deviceForMember] = await Promise.all([
    db.callReport.count({ where: { memberId: call.memberId, ipHash, reportedAt: { not: null } } }),
    db.callReport.count({ where: { memberId: call.memberId, deviceHash, reportedAt: { not: null } } }),
  ]);
  if (!mayReport({ ipForMember, deviceForMember })) {
    return { error: "You have reported as many calls to this office as one person can in a day. Thank you for the ones you sent." };
  }

  // The condition on reportedAt makes a second submission of the same token a no-op.
  // The hashes are replaced with today's, so the daily count is of reports filed today.
  await db.callReport.updateMany({
    where: { id: token, reportedAt: null },
    data: { ...report, reasonStatus: report.reason ? "PENDING" : null, reportedAt: new Date(), ipHash, deviceHash },
  });
  return { done: true, held: Boolean(report.reason) };
}

/** Approves or rejects one account waiting for review. Only for a signed-in admin. */
export async function reviewReason(formData: FormData): Promise<void> {
  if (!adminAllowed((await headers()).get("authorization"), process.env.ADMIN_PASSWORD)) throw new Error("Not allowed");
  const id = String(formData.get("id") ?? "");
  const decision = formData.get("decision") === "approve" ? "APPROVED" : formData.get("decision") === "reject" ? "REJECTED" : null;
  if (!id || !decision) return;
  await db.callReport.updateMany({
    where: { id, reason: { not: null }, reasonStatus: { not: null } },
    data: { reasonStatus: decision, reviewedAt: new Date() },
  });
  revalidatePath("/admin/reports");
}
