import type { Metadata } from "next";
import { addressed, anySet, clip, describe, TITLE_MAX } from "@/lib/site";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { HearingHits } from "@/components/hearing-hits";
import { formatDay, seatLabel } from "@/lib/format";
import { getHearing, getHearingPassage, searchHearings } from "@/lib/queries";

const validId = (id: string) => /^CHRG-\d+[hsj]hrg\d+$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");

export async function generateMetadata({ params, searchParams }: PageProps<"/hearings/[id]">): Promise<Metadata> {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const data = validId(id) ? await getHearing(id) : null;
  if (!data) return { title: "Hearing not found" };
  return {
    title: clip(`Hearing: ${data.hearing.title}`, TITLE_MAX),
    description: describe(`Who spoke at the committee hearing "${clip(data.hearing.title, 90)}" and what they said, from the printed transcript`),
    ...addressed(`/hearings/${id}`, anySet(query, ["q", "at"])),
  };
}

export default function HearingPage(props: PageProps<"/hearings/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Hearing {...props} />
    </Suspense>
  );
}

async function Hearing({ params, searchParams }: PageProps<"/hearings/[id]">) {
  const [{ id }, { q, at }] = await Promise.all([params, searchParams]);
  if (!validId(id)) notFound();
  const data = await getHearing(id);
  if (!data) notFound();
  const { hearing: h, members, others } = data;
  const query = typeof q === "string" ? q.trim() : "";
  const seq = typeof at === "string" && /^\d{1,6}$/.test(at) ? Number(at) : null;
  const [hits, passage] = await Promise.all([query ? searchHearings(query, "all", id) : [], seq === null ? [] : getHearingPassage(id, seq)]);
  const chamber = h.chamber === "JOINT" ? "Joint" : h.chamber === "SENATE" ? "Senate" : "House";

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <p className="label">
            <Link href="/hearings">Committee hearings</Link>, {chamber}
            {h.committeeName ? `, ${h.committeeName}` : ""}
          </p>
          <div className="head">
            <h1>{h.title}</h1>
            <div className="lead">
              <p>
                Held {formatDay(h.heldDate) || "on a date the record does not give"}.{" "}
                {h.words
                  ? `The transcript runs to ${number(h.words)} spoken words.`
                  : "The words of this transcript are published only as a PDF, so they cannot be searched or counted here."}
              </p>
              <p className="meta">
                <a href={h.url}>Read the whole transcript at the Government Publishing Office</a>
              </p>
            </div>
          </div>
          <Form action={`/hearings/${id}`} className="lookup">
            <div className="lookup__row">
              <div className="field">
                <label htmlFor="q">Search this hearing</label>
                <input id="q" name="q" type="search" defaultValue={query} />
              </div>
              <button type="submit" className="btn btn--primary">
                Search
              </button>
            </div>
          </Form>
        </div>
      </section>

      {passage.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>From the transcript</h2>
              <p className="lead">The passage you opened, with what was said just before and after it.</p>
            </div>
            <div className="passage">
              {passage.map((t) => (
                <div key={t.seq} className={t.seq === seq ? "passage__turn passage__turn--at" : "passage__turn"}>
                  <h3 className="label">
                    {t.member ? <Link href={`/members/${t.member.bioguideId}/hearings`}>{t.member.fullName}</Link> : t.speaker}
                    {t.member ? <span className="meta"> printed as {t.speaker}</span> : null}
                  </h3>
                  <p>{t.body.length > 6000 ? `${t.body.slice(0, 6000).trimEnd()}…` : t.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {query && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>{hits.length ? `Said at this hearing: “${query}”` : `Nobody at this hearing is on record saying “${query}”`}</h2>
            </div>
            <HearingHits hits={hits} withinHearing />
          </div>
        </section>
      )}

      <section className="section section--wide">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Members of Congress</h2>
            <p className="lead">
              {h.listsPresent
                ? "The transcript opens with a list of the members present. A member can be present without speaking, and can speak after arriving late without being on the list."
                : "This transcript has no list of members present, so only those who spoke are shown. A member may have attended without speaking."}
            </p>
          </div>
          {members.length ? (
            <div className="table-wrap">
              <table className="stack">
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    {h.listsPresent && <th scope="col">Listed as present</th>}
                    <th scope="col">Times they spoke</th>
                    <th scope="col">Words</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.member.bioguideId}>
                      <th scope="row" className="what">
                        <Link href={`/members/${m.member.bioguideId}/hearings`}>{m.member.fullName}</Link>
                        <span className="meta">
                          {" "}
                          {m.member.party ?? "Party not recorded"}, {seatLabel(m.member)}
                        </span>
                      </th>
                      {h.listsPresent && <td data-label="Listed as present">{m.present ? "Yes" : "Not on the list"}</td>}
                      <td className="figure" data-label="Times they spoke">
                        {number(m.turns)}
                      </td>
                      <td className="figure" data-label="Words">
                        {number(m.words)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="note">
              {h.words ? "No speaker in this transcript could be matched to a member of Congress." : "Nothing can be read from this transcript."}
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Witnesses and other speakers</h2>
            <p className="lead">
              {h.witnesses.length
                ? "The witnesses as the record lists them, then everyone in the transcript who is not matched to a member."
                : "The record does not list witnesses for this hearing. These are the speakers in the transcript who are not matched to a member."}
            </p>
          </div>
          {h.witnesses.length > 0 && (
            <ul className="timeline">
              {h.witnesses.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {others.length > 0 && (
            <div className="table-wrap">
              <table className="stack">
                <thead>
                  <tr>
                    <th scope="col">As printed in the transcript</th>
                    <th scope="col">Times they spoke</th>
                    <th scope="col">Words</th>
                  </tr>
                </thead>
                <tbody>
                  {others.map((o) => (
                    <tr key={o.speaker}>
                      <th scope="row" className="what">
                        {o.speaker}
                      </th>
                      <td className="figure" data-label="Times they spoke">
                        {number(o.turns)}
                      </td>
                      <td className="figure" data-label="Words">
                        {number(o.words)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="source meta">
            A speaker is matched to a member only when the name can mean one member of the committee, or one member listed as present.
            Statements and letters printed into the record are not counted as spoken words. Transcript from the{" "}
            <a href={h.url}>Government Publishing Office</a>.
          </p>
        </div>
      </section>
    </>
  );
}
