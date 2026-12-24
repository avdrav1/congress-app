import type { Metadata } from "next";
import { addressed, anySet } from "@/lib/site";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { HearingHits } from "@/components/hearing-hits";
import { formatDay, ordinal } from "@/lib/format";
import { getHearings, searchHearingList, searchHearings } from "@/lib/queries";

export async function generateMetadata({ searchParams }: PageProps<"/hearings">): Promise<Metadata> {
  return {
    title: "Search committee hearings",
    description: "Search what members of Congress and witnesses said at committee hearings, from the printed transcripts.",
    ...addressed("/hearings", anySet(await searchParams, ["q", "who"])),
  };
}

export default function HearingsPage({ searchParams }: PageProps<"/hearings">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Hearings searchParams={searchParams} />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");
type HearingRow = Awaited<ReturnType<typeof getHearings>>["latest"][number];

function HearingRows({ hearings }: { hearings: HearingRow[] }) {
  return (
    <ul className="rows">
      {hearings.map((h) => (
        <li key={h.id}>
          <span className="rows__title">
            <Link href={`/hearings/${h.id}`}>{h.title}</Link>
            {h.witnesses.length > 0 && (
              <span className="rows__gist">
                Witnesses: {h.witnesses.slice(0, 3).join("; ")}
                {h.witnesses.length > 3 ? `; and ${h.witnesses.length - 3} more` : ""}
              </span>
            )}
          </span>
          <span className="rows__fact label">
            {h.chamber === "JOINT" ? "Joint" : h.chamber === "SENATE" ? "Senate" : "House"}
            {h.committeeName ? `, ${h.committeeName.replace(/^Committee on /, "")}` : ""}
          </span>
          <time className="rows__when meta">{formatDay(h.heldDate)}</time>
        </li>
      ))}
    </ul>
  );
}

async function Hearings({ searchParams }: Pick<PageProps<"/hearings">, "searchParams">) {
  const [{ q, who }, data] = await Promise.all([searchParams, getHearings()]);
  const query = typeof q === "string" ? q.trim() : "";
  const membersOnly = who === "members";
  const [hits, listed] = query ? await Promise.all([searchHearings(query, membersOnly ? "members" : "all", null), searchHearingList(query)]) : [[], []];

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>Search committee hearings</h1>
            <p className="lead">
              What members and witnesses said at committee hearings, from the printed transcripts.{" "}
              {data.count > 0
                ? `${number(data.count)} hearings of the ${ordinal(data.congress)} Congress are loaded, held from ${formatDay(data.from)} to ${formatDay(data.to)}. A transcript is printed weeks or months after the hearing, so the newest are missing.`
                : "No hearing has been loaded yet."}
            </p>
          </div>
          {data.count > 0 && (
            <Form action="/hearings" className="lookup">
              <div className="lookup__row">
                <div className="field">
                  <label htmlFor="q">Words spoken, a witness, an organization or a subject</label>
                  <input id="q" name="q" type="search" defaultValue={query} placeholder="For example: insulin prices" />
                </div>
                <button type="submit" className="btn btn--primary">
                  Search
                </button>
              </div>
              <label className="check">
                <input type="checkbox" name="who" value="members" defaultChecked={membersOnly} /> Only what members of Congress said
              </label>
            </Form>
          )}
        </div>
      </section>

      {query && listed.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Hearings and witnesses matching “{query}”</h2>
              <p className="lead">The words appear in the hearing&rsquo;s title, its committee or its list of witnesses. Latest first.</p>
            </div>
            <HearingRows hearings={listed} />
          </div>
        </section>
      )}

      {query && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>{hits.length ? `Said at a hearing: “${query}”` : `Nobody is on record saying “${query}”`}</h2>
              <p className="lead">
                {hits.length
                  ? hits.length >= 40
                    ? "The 40 closest matches. Add a word to narrow the search."
                    : `${number(hits.length)} ${hits.length === 1 ? "passage" : "passages"}, closest match first.`
                  : "Try fewer words, or a different word for the same thing."}{" "}
                {membersOnly ? "Only passages attributed to a member of Congress are shown." : ""}
              </p>
            </div>
            <HearingHits hits={hits} />
          </div>
        </section>
      )}

      {!query && data.latest.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Latest transcripts</h2>
              <p className="lead">The most recent hearings whose transcripts have been printed.</p>
            </div>
            <HearingRows hearings={data.latest} />
            <p className="source meta">
              Transcripts from the <a href="https://www.govinfo.gov/app/collection/chrg">Government Publishing Office</a>.
            </p>
          </div>
        </section>
      )}
    </>
  );
}
