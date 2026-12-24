import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BillRows } from "@/components/bill-rows";
import { VotesTable } from "@/components/votes-table";
import { ordinal, roleLabel, seatLabel } from "@/lib/format";
import { share } from "@/lib/funnel";
import { getPair } from "@/lib/queries";

const validId = (id: string) => /^[A-Z]\d{6}$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

export async function generateMetadata({ params }: PageProps<"/members/[id]/works-with/[other]">): Promise<Metadata> {
  const { id, other } = await params;
  const data = validId(id) && validId(other) ? await getPair(id, other) : null;
  return {
    title: data ? `${data.a.fullName} and ${data.b.fullName}` : "Members not found",
    description: data ? `${data.a.fullName} and ${data.b.fullName} side by side: the bills each signed on to for the other, and the roll calls where they voted differently.` : undefined,
    ...addressed(`/members/${id}/works-with/${other}`),
  };
}

export default function PairPage({ params }: PageProps<"/members/[id]/works-with/[other]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Pair params={params} />
    </Suspense>
  );
}

async function Pair({ params }: { params: Promise<{ id: string; other: string }> }) {
  const { id, other } = await params;
  if (!validId(id) || !validId(other)) notFound();
  const data = await getPair(id, other);
  if (!data) notFound();
  const { a, b, congress } = data;
  const sameChamber = a.chamber === b.chamber;
  const who = (m: typeof a) => `${m.party ?? "Party not recorded"}, ${roleLabel(m).toLowerCase()}, ${seatLabel(m)}`;
  const bills = (rows: typeof data.aBills) => rows.map((r) => ({ ...r, when: r.introducedDate }));

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <p className="label">
            <Link href={`/members/${id}/works-with`}>Who {a.fullName} works with</Link>
          </p>
          <div className="head">
            <h1>
              {a.fullName} and {b.fullName}
            </h1>
            <div className="lead">
              <p>
                <Link href={`/members/${a.bioguideId}`}>{a.fullName}</Link>: {who(a)}.
                <br />
                <Link href={`/members/${b.bioguideId}`}>{b.fullName}</Link>: {who(b)}.
              </p>
              <p className="meta">Bills and roll calls from the {ordinal(congress)} Congress.</p>
            </div>
          </div>
          <dl className="facts">
            <div>
              <dt>Roll calls both voted on</dt>
              <dd>{number(data.both)}</dd>
            </div>
            <div>
              <dt>Voted the same way</dt>
              <dd>
                {number(data.same)}
                {data.both > 0 && <span className="meta"> {share(data.same, data.both)}</span>}
              </dd>
            </div>
            <div>
              <dt>Bills one introduced and the other signed on to</dt>
              <dd>{number(data.aCount + data.bCount)}</dd>
            </div>
            <div>
              <dt>Others&rsquo; bills both signed on to</dt>
              <dd>{number(data.bothSigned)}</dd>
            </div>
          </dl>
          {!sameChamber && (
            <p className="note">
              These two members sit in different chambers, so they do not vote on the same roll calls or sign on to each other&rsquo;s
              bills.
            </p>
          )}
        </div>
      </section>

      {sameChamber && (
        <>
          <section className="section">
            <div className="container opens stack-gap">
              <div className="head">
                <h2>Bills they backed for each other</h2>
                <p className="lead">A member backs a colleague&rsquo;s bill by adding their name to it as a cosponsor.</p>
              </div>
              {[
                { from: a, to: b, rows: data.aBills, count: data.aCount },
                { from: b, to: a, rows: data.bBills, count: data.bCount },
              ].map((g) => (
                <div key={g.from.bioguideId}>
                  <h3 className="side-head">
                    Introduced by {g.from.fullName}, signed by {g.to.fullName}
                  </h3>
                  {g.rows.length ? (
                    <>
                      <BillRows bills={bills(g.rows)} />
                      {g.count > g.rows.length && <p className="source meta">The latest {g.rows.length} of {plural(g.count, "bill")}.</p>}
                    </>
                  ) : (
                    <p className="note">None on record.</p>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="section section--wide">
            <div className="container opens">
              <div className="head">
                <h2>Roll calls where they voted differently</h2>
                <p className="lead">
                  {data.both
                    ? `One voted yes and the other no on ${number(data.both - data.same)} of the ${plural(data.both, "roll call")} both voted on.`
                    : "There is no roll call on record that both voted yes or no on."}
                  {data.differed.length > 0 && data.both - data.same > data.differed.length ? ` The latest ${data.differed.length} are below.` : ""}
                </p>
              </div>
              {data.differed.length > 0 && (
                <VotesTable
                  votes={data.differed}
                  columns={[
                    { id: a.bioguideId, label: a.fullName },
                    { id: b.bioguideId, label: b.fullName },
                  ]}
                />
              )}
              <p className="source meta">
                Positions from the official roll call records of the House and Senate. Cosponsors from{" "}
                <a href="https://www.govinfo.gov/bulkdata/BILLSTATUS">GovInfo&rsquo;s bill status data</a>.
              </p>
            </div>
          </section>
        </>
      )}
    </>
  );
}
