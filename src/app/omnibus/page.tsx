import type { Metadata } from "next";
import { addressed, anySet } from "@/lib/site";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { ProvisionHits } from "@/components/provision-hits";
import { billLabel, formatDay, ordinal } from "@/lib/format";
import { getOmnibusLaws, searchProvisions } from "@/lib/queries";

export async function generateMetadata({ searchParams }: PageProps<"/omnibus">): Promise<Metadata> {
  return {
    title: "Inside the biggest laws",
    description: "Search the largest laws Congress passes, section by section, and see which bills share their wording.",
    ...addressed("/omnibus", anySet(await searchParams, ["q"])),
  };
}

export default function OmnibusPage({ searchParams }: PageProps<"/omnibus">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Omnibus searchParams={searchParams} />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");

async function Omnibus({ searchParams }: Pick<PageProps<"/omnibus">, "searchParams">) {
  const [{ q }, laws] = await Promise.all([searchParams, getOmnibusLaws()]);
  const query = typeof q === "string" ? q.trim() : "";
  const hits = query ? await searchProvisions(query, null) : [];
  const congresses = [...new Set(laws.map((l) => l.congressNumber))];

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>Inside the biggest laws</h1>
            <p className="lead">
              Some laws run to thousands of provisions on unrelated subjects. Each one here is split into its sections so you can
              search it and see what it holds.
            </p>
          </div>
          {laws.length > 0 && (
            <Form action="/omnibus" className="lookup">
              <div className="lookup__row">
                <div className="field">
                  <label htmlFor="q">Search every law listed here</label>
                  <input id="q" name="q" type="search" defaultValue={query} placeholder="For example: rural broadband" />
                </div>
                <button type="submit" className="btn btn--primary">
                  Search
                </button>
              </div>
            </Form>
          )}
        </div>
      </section>

      {query && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>{hits.length ? `Provisions that mention “${query}”` : `Nothing in these laws mentions “${query}”`}</h2>
              <p className="lead">
                {hits.length
                  ? hits.length >= 40
                    ? "The 40 closest matches. Add a word to narrow the search."
                    : `${number(hits.length)} ${hits.length === 1 ? "provision" : "provisions"}, closest match first.`
                  : `This search looks only inside the ${number(laws.length)} large laws listed below. Try fewer words, or a different word for the same thing.`}
              </p>
            </div>
            {hits.length === 0 && (
              <p className="note">
                Looking for a bill or a law by its name or number? <Link href={`/bills?q=${encodeURIComponent(query)}`}>Search every bill for “{query}”</Link>.
              </p>
            )}
            <ProvisionHits hits={hits} lawTitles={Object.fromEntries(laws.map((l) => [l.id, l.title]))} />
          </div>
        </section>
      )}

      {laws.length === 0 ? (
        <section className="section">
          <div className="container opens">
            <p className="note">No large law has been loaded yet.</p>
          </div>
        </section>
      ) : (
        congresses.map((congress) => (
          <section className="section" key={congress}>
            <div className="container opens">
              <div className="head">
                <h2>{ordinal(congress)} Congress</h2>
              </div>
              <ul className="rows">
                {laws
                  .filter((l) => l.congressNumber === congress)
                  .map((l) => (
                    <li key={l.id}>
                      <span className="rows__title">
                        <Link href={`/omnibus/${l.id}`}>{l.title}</Link>
                        <span className="rows__gist">
                          {number(l.provisions)} provisions
                          {l.matched > 0 && `, ${number(l.matched)} with wording also found in another bill`}
                        </span>
                      </span>
                      <span className="rows__fact label">
                        {billLabel(l.type, l.number)}, {l.lawType ?? "Public Law"} {l.lawNumber}
                      </span>
                      <time className="rows__when meta">{formatDay(l.latestActionDate)}</time>
                    </li>
                  ))}
              </ul>
            </div>
          </section>
        ))
      )}
    </>
  );
}
