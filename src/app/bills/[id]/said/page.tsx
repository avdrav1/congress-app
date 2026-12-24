import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Said } from "@/components/said";
import { billLabel, seatLabel } from "@/lib/format";
import { getBillSaid } from "@/lib/queries";

const validId = (id: string) => /^\d+-[a-z]+-\d+$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");

export async function generateMetadata({ params }: PageProps<"/bills/[id]/said">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getBillSaid(id) : null;
  return {
    title: data ? `What members said: ${billLabel(data.bill.type, data.bill.number)}` : "Bill not found",
    description: data ? `What members of Congress said on the floor about ${billLabel(data.bill.type, data.bill.number)}, in their own words, beside how each voted on it.` : undefined,
    ...addressed(`/bills/${id}/said`),
  };
}

export default function BillSaidPage({ params }: PageProps<"/bills/[id]/said">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <BillSaid params={params} />
    </Suspense>
  );
}

async function BillSaid({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getBillSaid(id);
  if (!data) notFound();
  const { bill } = data;

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <p className="label">
            <Link href={`/bills/${bill.id}`}>{billLabel(bill.type, bill.number)}</Link>, what members said on the floor
          </p>
          <div className="head">
            <h1>{bill.title}</h1>
            <div className="lead">
              <p>
                {data.memberCount
                  ? `${number(data.memberCount)} ${data.memberCount === 1 ? "member has" : "members have"} remarks about this bill in the Congressional Record. Each is shown beside that member’s own votes on the bill.`
                  : "No member’s remarks about this bill were found in the Congressional Record."}
              </p>
              <p className="meta">
                Each quotation is a passage in the member&rsquo;s own words: whole sentences from where their remarks on the bill begin, not a summary. The page sets the words and the votes side by side
                and draws no conclusion from them.
              </p>
            </div>
          </div>
        </div>
      </section>

      {data.entries.length > 0 && (
        <section className="section section--wide">
          <div className="container opens">
            <ul className="said-list">
              {data.entries.map((e) => (
                <Said
                  key={e.member.bioguideId}
                  heading={
                    <>
                      <Link href={`/members/${e.member.bioguideId}/said`}>{e.member.fullName}</Link>{" "}
                      <span className="label">
                        {e.member.party ?? "Party not recorded"}, {seatLabel(e.member)}
                      </span>
                    </>
                  }
                  remarks={e.remarks}
                  votes={e.votes}
                  noVotes={
                    data.rollCalls
                      ? "No roll call on this bill has this member’s vote."
                      : "There has been no roll call on this bill. Many bills pass by voice vote or never reach a vote."
                  }
                />
              ))}
            </ul>
            <p className="source meta">
              {data.memberCount > data.entries.length ? `The first ${data.entries.length} of ${number(data.memberCount)} members to speak. ` : "In the order they first spoke. "}
              Words from the <a href="https://www.govinfo.gov/app/collection/crec">Congressional Record</a>, which members may revise before
              it is printed. A debate is matched to a bill when the Record&rsquo;s heading for it names the bill; senators&rsquo; remarks
              are included only where they name the bill themselves. Votes from the official roll call records.
            </p>
          </div>
        </section>
      )}
    </>
  );
}
