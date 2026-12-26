import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { billLabel, formatDay, ordinal, readBillNumber } from "@/lib/format";
import { BILLS_PER_PAGE, getBillCongresses, searchBills } from "@/lib/queries";
import { addressed, anySet } from "@/lib/site";

/** Every search, choice and later page is the one list with a choice made, so only the plain list is kept by search engines. */
export async function generateMetadata({ searchParams }: PageProps<"/bills">): Promise<Metadata> {
  return {
    title: "Bills in Congress",
    description: "Search every bill and resolution in Congress since 2021 by words in its title or by its number, and see which became law.",
    ...addressed("/bills", anySet(await searchParams, ["q", "congress", "laws", "page"])),
  };
}

export default function BillsPage({ searchParams }: PageProps<"/bills">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Bills searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function Bills({ searchParams }: Pick<PageProps<"/bills">, "searchParams">) {
  const [params, congresses] = await Promise.all([searchParams, getBillCongresses()]);
  const query = one(params.q).trim().slice(0, 200);
  const asked = Number.parseInt(one(params.congress), 10);
  const congress = congresses.includes(asked) ? asked : null;
  const laws = one(params.laws) === "1";
  const page = Math.max(1, Math.min(400, Number.parseInt(one(params.page), 10) || 1));
  const { bills, more } = await searchBills({ query, congress, laws, page });

  const link = (to: number) => {
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    if (congress) p.set("congress", String(congress));
    if (laws) p.set("laws", "1");
    if (to > 1) p.set("page", String(to));
    return `/bills?${p}`;
  };
  const what = laws ? "Bills that became law" : "Bills and resolutions";
  const where = congress ? `the ${ordinal(congress)} Congress` : "every Congress on record";
  const first = (page - 1) * BILLS_PER_PAGE + 1;

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>Bills in Congress</h1>
            <p className="lead">
              Every bill and resolution in Congress since {congresses.length ? `the ${ordinal(Math.min(...congresses))} Congress` : "2021"}, as
              Congress records them. Search by words in a title or by a bill number.
            </p>
          </div>
          <Form action="/bills" className="lookup">
            <div className="lookup__row">
              <div className="field">
                <label htmlFor="q">Words in the title, or a bill number</label>
                <input id="q" name="q" type="search" defaultValue={query} placeholder="For example: rural broadband, or H.R. 4405" maxLength={200} />
              </div>
              <button type="submit" className="btn btn--primary">
                Search
              </button>
            </div>
            <div className="filters">
              <div className="field">
                <label htmlFor="congress">Congress</label>
                <select id="congress" name="congress" defaultValue={congress ? String(congress) : ""}>
                  <option value="">Every Congress</option>
                  {congresses.map((c) => (
                    <option key={c} value={c}>
                      {ordinal(c)} Congress
                    </option>
                  ))}
                </select>
              </div>
              <label className="check">
                <input type="checkbox" name="laws" value="1" defaultChecked={laws} /> Only those that became law
              </label>
            </div>
          </Form>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>{query ? `Matching “${query}”` : "Latest to move"}</h2>
            <p className="lead">
              {what} in {where}, {query && !readBillNumber(query) ? "the closest title first" : "the most recent action first"}.
              {page > 1 ? ` Page ${page}.` : ""}
            </p>
          </div>
          {bills.length ? (
            <ul className="rows">
              {bills.map((b) => (
                <li key={b.id}>
                  <span className="rows__title">
                    <Link href={`/bills/${b.id}`}>{b.title}</Link>
                    {b.latestActionText && <span className="rows__gist">Latest action: {b.latestActionText}</span>}
                  </span>
                  <span className="rows__fact label">
                    {billLabel(b.type, b.number)}, {ordinal(b.congressNumber)} Congress
                    {b.lawNumber ? `, ${b.lawType ?? "Public Law"} ${b.lawNumber}` : ""}
                  </span>
                  <time className="rows__when meta">{formatDay(b.latestActionDate)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">
              {page > 1
                ? "There are no more results."
                : query
                  ? `No ${laws ? "law" : "bill"} matches those words${congress ? ` in the ${ordinal(congress)} Congress` : ""}. Search looks at titles and bill numbers, not the full text. Try fewer words.`
                  : "Nothing is on record for that choice."}
            </p>
          )}
          {(page > 1 || more) && (
            <nav className="pager source" aria-label="More results">
              {page > 1 && (
                <Link className="btn btn--quiet" href={link(page - 1)}>
                  Previous {BILLS_PER_PAGE}
                </Link>
              )}
              {more && (
                <Link className="btn btn--quiet" href={link(page + 1)}>
                  Next {BILLS_PER_PAGE}
                </Link>
              )}
            </nav>
          )}
          <p className="source meta">
            {bills.length > 0 && `Showing ${first} to ${first + bills.length - 1}. `}
            Search covers titles and bill numbers, not the words of the bills. To search inside the largest laws, section by section, use{" "}
            <Link href="/omnibus">Inside the biggest laws</Link>. For bills before the state legislatures, use{" "}
            <Link href="/state/bills">State bills</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
