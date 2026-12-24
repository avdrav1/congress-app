import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ordinal, roleLabel, seatLabel } from "@/lib/format";
import { share } from "@/lib/funnel";
import { getWorksWith } from "@/lib/queries";

const validId = (id: string) => /^[A-Z]\d{6}$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");

type Data = NonNullable<Awaited<ReturnType<typeof getWorksWith>>>;
type Card = Data["member"];

export async function generateMetadata({ params }: PageProps<"/members/[id]/works-with">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getWorksWith(id) : null;
  return {
    title: data ? `Who ${data.member.fullName} works with` : "Member not found",
    description: data
      ? `The colleagues ${data.member.fullName} signs on to bills with, and those who vote the same way most and least often.`
      : undefined,
    ...addressed(`/members/${id}/works-with`),
  };
}

export default function WorksWithPage({ params }: PageProps<"/members/[id]/works-with">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <WorksWith params={params} />
    </Suspense>
  );
}

/** A colleague's name, linking to the two members side by side, with party and seat beneath. */
function Colleague({ of, m }: { of: string; m: Card }) {
  return (
    <th scope="row" className="what">
      <Link prefetch={false} href={`/members/${of}/works-with/${m.bioguideId}`}>{m.fullName}</Link>
      <span className="meta">
        {" "}
        {m.party ?? "Party not recorded"}, {seatLabel(m)}
        {m.inOffice ? "" : ", no longer in office"}
      </span>
    </th>
  );
}

function VoteTable({ of, rows }: { of: string; rows: Data["votes"]["most"] }) {
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col">Voted the same way</th>
            <th scope="col">Roll calls both voted on</th>
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.memberId}>
              <Colleague of={of} m={r.member} />
              <td className="figure" data-label="Voted the same way">
                {number(r.same)}
              </td>
              <td className="figure" data-label="Roll calls both voted on">
                {number(r.both)}
              </td>
              <td className="figure" data-label="Share">
                {share(r.same, r.both)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PartnerTable({ of, rows }: { of: string; rows: Data["partners"] }) {
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col">Signed on to this member&rsquo;s bills</th>
            <th scope="col">This member signed on to theirs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.memberId}>
              <Colleague of={of} m={r.member} />
              <td className="figure" data-label="Signed on to this member&rsquo;s bills">
                {number(r.signedMine)}
              </td>
              <td className="figure" data-label="This member signed on to theirs">
                {number(r.signedTheirs)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function WorksWith({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getWorksWith(id);
  if (!data) notFound();
  const { member: m, votes, congress } = data;
  const chamber = m.chamber === "SENATE" ? "Senate" : "House";
  const hasVotes = votes.compared > 0;

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <p className="label">
            <Link href={`/members/${id}`}>{m.fullName}</Link>, {roleLabel(m).toLowerCase()}, {seatLabel(m)}
          </p>
          <div className="head">
            <h1>Who they work with</h1>
            <div className="lead">
              <p>
                The colleagues this member signs on to bills with, and those in the {chamber} who vote the same way most and least often,
                in the {ordinal(congress)} Congress.
              </p>
              <p className="meta">
                These are counts from the public record. They do not say why two members agreed, or whether they worked together.
              </p>
            </div>
          </div>
          <dl className="facts">
            <div>
              <dt>Bills introduced</dt>
              <dd>{number(data.sponsoredCount)}</dd>
            </div>
            <div>
              <dt>Members who signed on to them</dt>
              <dd>{number(data.signers)}</dd>
            </div>
            <div>
              <dt>Others&rsquo; bills signed on to</dt>
              <dd>{number(data.signedOn)}</dd>
            </div>
            <div>
              <dt>Roll calls voted yes or no on</dt>
              <dd>{number(data.ownVotes)}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Signing on to each other&rsquo;s bills</h2>
            <p className="lead">
              A member backs a colleague&rsquo;s bill by adding their name to it as a cosponsor.{" "}
              {data.signedOn > 0 &&
                `Of the ${number(data.signedOn)} bills this member signed on to, ${number(data.signedOnOther)} were introduced by a member of another party. `}
              {data.signatures > 0 &&
                `Of the ${number(data.signatures)} signatures on this member’s own bills, ${number(data.signaturesOther)} came from members of another party.`}
            </p>
          </div>
          {data.partners.length ? (
            <>
              <div>
                <h3 className="side-head">
                  {data.partnerCount > data.partners.length ? `The ${data.partners.length} they share the most bills with` : "Everyone they share a bill with"}
                </h3>
                <PartnerTable of={id} rows={data.partners} />
              </div>
              {data.partnersOther.length > 0 && (
                <div>
                  <h3 className="side-head">Members of another party</h3>
                  <PartnerTable of={id} rows={data.partnersOther} />
                </div>
              )}
            </>
          ) : (
            <p className="note">
              No cosponsorships are on record between this member and a colleague in the {ordinal(congress)} Congress.
            </p>
          )}
          <p className="source meta">
            Cosponsors as recorded in <a href="https://www.govinfo.gov/bulkdata/BILLSTATUS">GovInfo&rsquo;s bill status data</a>. Names
            later withdrawn are not counted. Members sign on only to bills from their own chamber.
          </p>
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Voting the same way</h2>
            <p className="lead">
              Counted over every roll call where both members voted yes or no. Many roll calls pass with wide support from both parties,
              so even members who often disagree vote the same way much of the time.
            </p>
          </div>
          {hasVotes ? (
            votes.byParty ? (
              <>
                <div>
                  <h3 className="side-head">Members of another party who voted the same way most often</h3>
                  <VoteTable of={id} rows={votes.otherMost} />
                </div>
                <div>
                  <h3 className="side-head">Members of their own party who voted the same way least often</h3>
                  <VoteTable of={id} rows={votes.ownLeast} />
                </div>
              </>
            ) : (
              <>
                <div>
                  <h3 className="side-head">Voted the same way most often</h3>
                  <VoteTable of={id} rows={votes.most} />
                </div>
                <div>
                  <h3 className="side-head">Voted the same way least often</h3>
                  <VoteTable of={id} rows={votes.least} />
                </div>
              </>
            )
          ) : (
            <p className="note">
              This member has not voted on enough roll calls in the {ordinal(congress)} Congress to compare with colleagues.
            </p>
          )}
          {hasVotes && (
            <p className="source meta">
              Compared with {number(votes.compared)} colleagues who voted on at least {number(data.minShared)} of the same roll calls.
              Those with fewer in common are left out. Positions from the official roll call records of the{" "}
              {m.chamber === "SENATE" ? <a href="https://www.senate.gov/legislative/votes_new.htm">Senate</a> : <a href="https://clerk.house.gov/Votes">Clerk of the House</a>}.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
