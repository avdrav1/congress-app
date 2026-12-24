import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Said } from "@/components/said";
import { billLabel, formatDay, ordinal, roleLabel, seatLabel } from "@/lib/format";
import { getMemberSaid } from "@/lib/queries";

const validId = (id: string) => /^[A-Z]\d{6}$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");
/** Rules for taking up several bills have titles a paragraph long. */
const clip = (text: string, max = 140) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export async function generateMetadata({ params }: PageProps<"/members/[id]/said">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getMemberSaid(id) : null;
  return {
    title: data ? `What ${data.member.fullName} said and how they voted` : "Member not found",
    description: data ? `${data.member.fullName}'s own words on the floor about bills, beside their votes on the same bills.` : undefined,
    ...addressed(`/members/${id}/said`),
  };
}

export default function SaidPage({ params }: PageProps<"/members/[id]/said">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <MemberSaid params={params} />
    </Suspense>
  );
}

async function MemberSaid({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getMemberSaid(id);
  if (!data) notFound();
  const { member: m, congress } = data;
  const senate = m.chamber === "SENATE";

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <p className="label">
            <Link href={`/members/${id}`}>{m.fullName}</Link>, {roleLabel(m).toLowerCase()}, {seatLabel(m)}
          </p>
          <div className="head">
            <h1>Said and voted</h1>
            <div className="lead">
              <p>
                This member&rsquo;s own words about a bill, as printed in the Congressional Record, beside their votes on the same bill, in
                the {ordinal(congress)} Congress.
              </p>
              <p className="meta">
                Each quotation is a passage in the member&rsquo;s own words: whole sentences from where their remarks on the bill begin, not a summary. The page sets the words and the votes side by side and
                draws no conclusion from them.
              </p>
            </div>
          </div>
          <dl className="facts">
            <div>
              <dt>Bills they spoke on</dt>
              <dd>{number(data.billCount)}</dd>
            </div>
            <div>
              <dt>Of those, bills with a roll call they have a vote on</dt>
              <dd>{number(data.withVotes)}</dd>
            </div>
            <div>
              <dt>Remarks on record</dt>
              <dd>{number(data.remarkCount)}</dd>
            </div>
            <div>
              <dt>Record read up to</dt>
              <dd className="plain">{formatDay(data.loadedTo) || "Not loaded"}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens">
          {data.entries.length ? (
            <ul className="said-list">
              {data.entries.map((e) => (
                <Said
                  key={e.bill.id}
                  heading={
                    <>
                      <Link href={`/bills/${e.bill.id}`}>{clip(e.bill.title)}</Link> <span className="label">{billLabel(e.bill.type, e.bill.number)}</span>
                    </>
                  }
                  remarks={e.remarks}
                  votes={e.votes}
                  noVotes="No roll call on this bill has this member's vote. Many bills pass by voice vote or never reach a vote."
                />
              ))}
            </ul>
          ) : (
            <p className="note">
              {data.loadedTo
                ? `No remarks by this member about a bill were found in the Congressional Record for the ${ordinal(congress)} Congress.`
                : "The Congressional Record has not been loaded yet."}
            </p>
          )}
          <p className="source meta">
            {data.billCount > data.entries.length ? `The ${data.entries.length} latest of ${number(data.billCount)} bills, those with a roll call first. ` : ""}
            Words from the <a href="https://www.govinfo.gov/app/collection/crec">Congressional Record</a>, which members may revise before it
            is printed. A debate is matched to a bill when the Record&rsquo;s heading for it names the bill
            {senate ? "; a senator’s remarks are included only where they name the bill themselves, because senators may speak on any subject" : ""}
            . Turns of fewer than 75 words are left out as procedure. Votes from the official roll call records.
          </p>
        </div>
      </section>
    </>
  );
}
