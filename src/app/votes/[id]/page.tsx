import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CallButton, type CallOfficeInfo } from "@/components/call-center";
import { CallRecord } from "@/components/call-record";
import { CastMark, SplitBar, toneOfCast } from "@/components/vote-marks";
import { getDistrictOffices, getPositionsOnVote, getVote, getVoteCallRecord } from "@/lib/call-queries";
import { voteAbout } from "@/lib/calls";
import { billLabel, castLabel, formatMoment, roleLabel, seatLabel, votePage } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { getDistrictMembers } from "@/lib/queries";

const validId = (id: string) => /^\d{1,3}-[hs]-\d-\d{1,5}$/.test(id);

export async function generateMetadata({ params }: PageProps<"/votes/[id]">): Promise<Metadata> {
  const { id } = await params;
  const vote = validId(id) ? await getVote(id) : null;
  if (!vote) return { title: "Vote not found" };
  return { title: `${vote.chamber === "HOUSE" ? "House" : "Senate"} vote ${vote.rollNumber}: ${vote.question}` };
}

export default function VotePage({ params }: PageProps<"/votes/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Vote params={params} />
    </Suspense>
  );
}

type VoteHead = NonNullable<Awaited<ReturnType<typeof getVote>>>;

const aboutOf = (vote: VoteHead) =>
  voteAbout({ question: vote.question, measureRef: vote.measureRef, bill: vote.bill && { label: billLabel(vote.bill.type, vote.bill.number) } });

async function Vote({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const vote = await getVote(id);
  if (!vote) notFound();
  const chamber = vote.chamber === "HOUSE" ? "House" : "Senate";

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <div className="head">
            <h1>{vote.question}</h1>
            <p className="lead">
              {chamber} roll call {vote.rollNumber}, {formatMoment(vote.votedAt)}
            </p>
          </div>
          {vote.bill ? (
            <p className="gist">
              On <Link href={`/bills/${vote.bill.id}`}>{billLabel(vote.bill.type, vote.bill.number)}</Link>, {vote.bill.title}
            </p>
          ) : (
            (vote.description ?? vote.measureRef) && <p className="gist">{vote.description ?? vote.measureRef}</p>
          )}
          <dl className="facts">
            <div>
              <dt>Result</dt>
              <dd className="plain">{vote.result}</dd>
            </div>
            <div>
              <dt>Yes</dt>
              <dd>{vote.yeas}</dd>
            </div>
            <div>
              <dt>No</dt>
              <dd>{vote.nays}</dd>
            </div>
            <div>
              <dt>Present or not voting</dt>
              <dd>{vote.present + vote.notVoting}</dd>
            </div>
          </dl>
          <SplitBar yes={vote.yeas} no={vote.nays} other={vote.present + vote.notVoting} />
          <p className="source label">
            <a href={votePage(vote)}>The official record of this vote, with every member’s position</a>
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>How your members voted</h2>
            <p className="lead">You can call their office from your own phone and ask why.</p>
          </div>
          <YourMembers vote={vote} />
        </div>
      </section>

      <section className="section">
        <div className="container">
          <Reported vote={vote} />
        </div>
      </section>
    </>
  );
}

/** The visitor's own members who took part in this roll call, each with a button to call about it. */
async function YourMembers({ vote }: { vote: VoteHead }) {
  const district = await readDistrict();
  if (!district) {
    return (
      <p className="note">
        <Link href="/">Look up your district</Link> to see how your own members voted on this, and to call their offices about it.
      </p>
    );
  }
  const { representative, senators } = await getDistrictMembers(district.state, district.district);
  const all = [representative, ...senators].filter((m) => m !== null);
  const ids = all.map((m) => m.bioguideId);
  const [positions, offices] = await Promise.all([getPositionsOnVote(vote.id, ids), getDistrictOffices(ids)]);
  const members = all.filter((m) => positions.some((p) => p.memberId === m.bioguideId));
  if (!members.length) {
    return (
      <p className="note">
        None of your members has a recorded position on this vote. It was a {vote.chamber === "HOUSE" ? "House" : "Senate"} vote.
      </p>
    );
  }
  const about = aboutOf(vote);
  return (
    <ul className="members">
      {members.map((m) => {
        const p = positions.find((x) => x.memberId === m.bioguideId)!;
        const numbers: CallOfficeInfo[] = [
          ...(m.phone ? [{ kind: "DC" as const, label: "Washington office", phone: m.phone }] : []),
          ...offices.filter((o) => o.memberId === m.bioguideId).map((o) => ({ kind: "DISTRICT" as const, label: `${o.city} office`, phone: o.phone })),
        ];
        return (
          <li key={m.bioguideId}>
            <span className="members__name">
              <Link href={`/members/${m.bioguideId}`}>{m.fullName}</Link>
            </span>
            <span className="members__seat">
              <CastMark tone={toneOfCast(p.cast)} />
              {castLabel(p.cast, p.rawCast)}
              <br />
              <span className="meta">
                {roleLabel(m)}, {seatLabel(m)}
              </span>
            </span>
            <span className="members__contact">
              {numbers.length > 0 && (
                <CallButton
                  info={{ memberId: m.bioguideId, memberName: m.fullName, voteId: vote.id, about, cast: p.cast, castLabel: castLabel(p.cast, p.rawCast), offices: numbers }}
                  context={m.fullName}
                />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

async function Reported({ vote }: { vote: VoteHead }) {
  const { summary, reasons } = await getVoteCallRecord(vote.id);
  return (
    <CallRecord
      summary={summary}
      whose="about this vote"
      empty="Nobody has reported a call about this vote yet."
      reasons={reasons.map((r) => ({
        id: r.id,
        reason: r.reason,
        reportedAt: r.reportedAt,
        about: (
          <>
            of a call to the office of <Link href={`/members/${r.member.bioguideId}`}>{r.member.fullName}</Link>
          </>
        ),
      }))}
    />
  );
}
