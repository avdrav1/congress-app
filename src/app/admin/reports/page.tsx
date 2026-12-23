import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { reviewReason } from "@/app/call-actions";
import { getModerationQueue } from "@/lib/call-queries";
import { formatMoment } from "@/lib/format";

export const metadata: Metadata = { title: "Review callers’ accounts", robots: { index: false, follow: false } };

/** The moderation queue. `src/proxy.ts` asks for the admin password before this is served. */
export default function AdminReportsPage() {
  return (
    <section className="section section--first">
      <div className="container">
        <div className="head">
          <h1>Callers’ accounts to review</h1>
          <p className="lead">
            Nothing a caller writes is shown until it is approved here. Reject anything that names a staff member, is abusive, or is
            not an account of what the office said.
          </p>
        </div>
        <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
          <Queue />
        </Suspense>
      </div>
    </section>
  );
}

async function Queue() {
  await connection();
  const { waiting, approved, rejected } = await getModerationQueue();
  return (
    <>
      <p className="meta">
        {waiting.length} waiting, {approved} approved, {rejected} rejected.
      </p>
      {waiting.length === 0 ? (
        <p className="note source">Nothing is waiting.</p>
      ) : (
        <ul className="rows source">
          {waiting.map((r) => (
            <li key={r.id}>
              <span className="rows__title">
                <span className="rows__gist">{r.reason}</span>
              </span>
              <span className="rows__fact label">
                <Link href={`/members/${r.member.bioguideId}`}>{r.member.fullName}</Link>
                <br />
                <Link href={`/votes/${r.vote.id}`}>
                  {r.vote.question}
                  {r.vote.measureRef ? `, ${r.vote.measureRef}` : ""}
                </Link>
                <br />
                <span className="meta">
                  {r.reportedAt ? formatMoment(r.reportedAt) : ""} · {r.inDistrict ? "Caller’s district" : "Not the caller’s district"}
                </span>
              </span>
              <span className="rows__when">
                <form action={reviewReason} className="pager">
                  <input type="hidden" name="id" value={r.id} />
                  <button type="submit" name="decision" value="approve" className="btn btn--quiet btn--primary">
                    Approve
                  </button>
                  <button type="submit" name="decision" value="reject" className="btn btn--quiet">
                    Reject
                  </button>
                </form>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
