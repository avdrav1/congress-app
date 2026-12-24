import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDay, ordinal, roleLabel, seatLabel } from "@/lib/format";
import { getMemberHearings } from "@/lib/queries";

const validId = (id: string) => /^[A-Z]\d{6}$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");

export async function generateMetadata({ params }: PageProps<"/members/[id]/hearings">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getMemberHearings(id) : null;
  return {
    title: data ? `${data.member.fullName} at committee hearings` : "Member not found",
    description: data ? `The committee hearings whose printed transcript lists ${data.member.fullName} as present or records them speaking.` : undefined,
    ...addressed(`/members/${id}/hearings`),
  };
}

export default function MemberHearingsPage({ params }: PageProps<"/members/[id]/hearings">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <MemberHearings params={params} />
    </Suspense>
  );
}

async function MemberHearings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getMemberHearings(id);
  if (!data) notFound();
  const { member: m, congress } = data;

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <p className="label">
            <Link href={`/members/${id}`}>{m.fullName}</Link>, {roleLabel(m).toLowerCase()}, {seatLabel(m)}
          </p>
          <div className="head">
            <h1>At committee hearings</h1>
            <div className="lead">
              <p>
                Hearings of the {ordinal(congress)} Congress where the printed transcript lists this member as present or records them
                speaking.
              </p>
              <p className="meta">
                This is not an attendance record. Many transcripts have no list of who was present, a transcript is printed weeks or
                months after the hearing, and members often have two hearings at the same hour.
              </p>
            </div>
          </div>
          <dl className="facts">
            <div>
              <dt>Hearings they appear in</dt>
              <dd>{number(data.count)}</dd>
            </div>
            <div>
              <dt>Hearings they spoke at</dt>
              <dd>{number(data.spokeIn)}</dd>
            </div>
            <div>
              <dt>Words spoken</dt>
              <dd>{number(data.words)}</dd>
            </div>
            <div>
              <dt>Transcripts loaded</dt>
              <dd className="plain">
                {data.loadedCount ? `${number(data.loadedCount)}, up to ${formatDay(data.loadedTo)}` : "None yet"}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens">
          {data.rows.length ? (
            <div className="table-wrap">
              <table className="stack">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Hearing</th>
                    <th scope="col">Listed as present</th>
                    <th scope="col">Times they spoke</th>
                    <th scope="col">Words</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.hearing.id}>
                      <td className="when">{formatDay(r.hearing.heldDate)}</td>
                      <td className="what">
                        <Link href={`/hearings/${r.hearing.id}`}>{r.hearing.title}</Link>
                        <span className="about">{r.hearing.committeeName}</span>
                      </td>
                      <td data-label="Listed as present">{r.hearing.listsPresent ? (r.present ? "Yes" : "Not on the list") : <span className="meta">No list printed</span>}</td>
                      <td className="figure" data-label="Times they spoke">
                        {number(r.turns)}
                      </td>
                      <td className="figure" data-label="Words">
                        {number(r.words)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="note">
              {data.loadedCount
                ? "No printed transcript loaded so far lists this member as present or records them speaking."
                : "No hearing transcript has been loaded yet."}
            </p>
          )}
          <p className="source meta">
            {data.count > data.rows.length ? `The latest ${data.rows.length} of ${number(data.count)}. ` : ""}
            Turns printed under a title alone, such as &ldquo;The Chairman&rdquo;, are counted for the member who presided when the
            transcript names them. Transcripts from the <a href="https://www.govinfo.gov/app/collection/chrg">Government Publishing Office</a>.{" "}
            <Link href="/hearings">Search every hearing</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
