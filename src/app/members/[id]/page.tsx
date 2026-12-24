import type { Metadata } from "next";
import { addressed, memberMeta } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BillRows } from "@/components/bill-rows";
import { CallButton, type CallOfficeInfo } from "@/components/call-center";
import { CallRecord } from "@/components/call-record";
import { VotesTable, type VoteRow } from "@/components/votes-table";
import { getDistrictOffices, getMemberCallRecord } from "@/lib/call-queries";
import { represents, voteAbout } from "@/lib/calls";
import { billLabel, castLabel, formatDay, ordinal, roleLabel, seatLabel } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { getMember } from "@/lib/queries";

const validId = (id: string) => /^[A-Z]\d{6}$/.test(id);

export async function generateMetadata({ params }: PageProps<"/members/[id]">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getMember(id) : null;
  return data ? { ...memberMeta(data.member), ...addressed(`/members/${id}`) } : { title: "Member not found" };
}

export default function MemberPage({ params }: PageProps<"/members/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Member params={params} />
    </Suspense>
  );
}

async function Member({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getMember(id);
  if (!data) notFound();
  const { member: m, positions, sponsored, sponsoredCount, cosponsoredCount, cosponsored, committees, congress } = data;
  const votes = positions.map((p) => ({ ...p.vote, positions: [{ memberId: id, cast: p.cast, rawCast: p.rawCast }] }));

  // The call button is for the visitor's own members: the offices answer to the people they represent.
  const yours = m.inOffice && represents(m, await readDistrict());
  const numbers: CallOfficeInfo[] = yours
    ? [
        ...(m.phone ? [{ kind: "DC" as const, label: "Washington office", phone: m.phone }] : []),
        ...(await getDistrictOffices([id])).map((o) => ({ kind: "DISTRICT" as const, label: `${o.city} office`, phone: o.phone })),
      ]
    : [];
  const callAbout = (v: VoteRow) => {
    const about = voteAbout({ question: v.question, measureRef: v.measureRef, bill: v.bill && { label: billLabel(v.bill.type, v.bill.number) } });
    const p = v.positions?.[0];
    if (!p) return null;
    return (
      <CallButton
        info={{ memberId: id, memberName: m.fullName, voteId: v.id, about, cast: p.cast, castLabel: castLabel(p.cast, p.rawCast), offices: numbers }}
        context={about}
      />
    );
  };

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <div className="head">
            <h1>{m.fullName}</h1>
            <p className="lead">
              {m.inOffice ? "" : "Former "}
              {roleLabel(m)}, {seatLabel(m)}
            </p>
          </div>
          <dl className="facts">
            <div>
              <dt>Party</dt>
              <dd className="plain">{m.party ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt>Bills sponsored, {ordinal(congress)} Congress</dt>
              <dd>{sponsoredCount}</dd>
            </div>
            <div>
              <dt>Bills cosponsored</dt>
              <dd>{cosponsoredCount}</dd>
            </div>
            <div>
              <dt>Office</dt>
              <dd className="plain">
                {m.phone ? <a href={`tel:${m.phone}`}>{m.phone}</a> : "No phone listed"}
                {m.officialUrl && (
                  <>
                    <br />
                    <a href={m.officialUrl}>Official website</a>
                  </>
                )}
              </dd>
            </div>
          </dl>
          <p className="source label">
            <a href={`https://bioguide.congress.gov/search/bio/${m.bioguideId}`}>
              Official biography in the Biographical Directory of Congress
            </a>
          </p>
          <p className="source">
            <Link className="btn btn--quiet" href={`/members/${m.bioguideId}/money`}>
              Campaign money, lobbying and trades, month by month
            </Link>
            {" "}
            <Link className="btn btn--quiet" href={`/members/${m.bioguideId}/works-with`}>
              Who they work with
            </Link>
            {" "}
            <Link className="btn btn--quiet" href={`/members/${m.bioguideId}/said`}>
              What they said and how they voted
            </Link>
            {" "}
            <Link className="btn btn--quiet" href={`/members/${m.bioguideId}/hearings`}>
              At committee hearings
            </Link>
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Latest votes</h2>
            <p className="lead">The fifteen most recent roll calls, newest first.</p>
          </div>
          {votes.length ? (
            <VotesTable
              votes={votes}
              columns={[{ id, label: "Position" }]}
              action={numbers.length ? { label: "Ask why", render: callAbout } : undefined}
            />
          ) : (
            <p className="note">No roll call votes are on record for this member in the Congresses loaded so far.</p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container">
          <Reported id={id} name={m.fullName} />
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Committees</h2>
            <p className="lead">The full committees this member sits on today.</p>
          </div>
          {committees.length ? (
            <ul className="rows">
              {committees.map((c) => (
                <li key={c.committeeId}>
                  <span className="rows__title">
                    {c.committeeUrl ? <a href={c.committeeUrl}>{c.committeeName}</a> : c.committeeName}
                  </span>
                  <span className="rows__fact label">{c.title ?? "Member"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">
              {m.inOffice ? "No committee seats are on record for this member." : "Committee seats are listed only for members now in office."}
            </p>
          )}
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens">
          <div className="head">
            <h2>Bills sponsored</h2>
            <p className="lead">The ten most recent of {sponsoredCount} in this Congress.</p>
          </div>
          {sponsored.length ? (
            <ul className="rows">
              {sponsored.map((b) => (
                <li key={b.id}>
                  <span className="rows__title">
                    <Link href={`/bills/${b.id}`}>{b.title}</Link>
                  </span>
                  <span className="rows__fact label">{billLabel(b.type, b.number)}</span>
                  <time className="rows__when meta">{formatDay(b.introducedDate)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">This member has not sponsored a bill in the {ordinal(congress)} Congress.</p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Bills cosponsored</h2>
            <p className="lead">The ten this member most recently signed on to, of {cosponsoredCount} in this Congress.</p>
          </div>
          {cosponsored.length ? (
            <BillRows bills={cosponsored.map((c) => ({ ...c.bill, when: c.sponsorshipDate }))} />
          ) : (
            <p className="note">This member has not cosponsored a bill in the {ordinal(congress)} Congress.</p>
          )}
        </div>
      </section>
    </>
  );
}

async function Reported({ id, name }: { id: string; name: string }) {
  const { summary, reasons } = await getMemberCallRecord(id);
  return (
    <CallRecord
      summary={summary}
      whose={`the office of ${name}`}
      empty="Nobody has reported a call to this office yet."
      reasons={reasons.map((r) => ({
        id: r.id,
        reason: r.reason,
        reportedAt: r.reportedAt,
        about: (
          <>
            of a call about{" "}
            <Link href={`/votes/${r.vote.id}`}>
              {voteAbout({ question: r.vote.question, measureRef: r.vote.measureRef, bill: r.vote.bill && { label: billLabel(r.vote.bill.type, r.vote.bill.number) } })}
            </Link>
          </>
        ),
      }))}
    />
  );
}
