import type { Metadata } from "next";
import { addressed, anySet } from "@/lib/site";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { formatDay, STATE_NAMES, stateName } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { furthestStep } from "@/lib/state-facts";
import { getLoadedStates, searchStateBills, STATE_BILLS_PER_PAGE, type StateBillStep } from "@/lib/state-queries";

/** Every search, state and later page is the one list with a choice made, so only the plain list is kept by search engines. */
export async function generateMetadata({ searchParams }: PageProps<"/state/bills">): Promise<Metadata> {
  return {
    title: "State bills",
    description: "Browse and search the bills before the 50 state legislatures since 2021, by state, by words in the title or by bill number.",
    ...addressed("/state/bills", anySet(await searchParams, ["q", "state", "step", "kind", "page"])),
  };
}

export default function StateBillsPage({ searchParams }: PageProps<"/state/bills">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <StateBills searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function StateBills({ searchParams }: Pick<PageProps<"/state/bills">, "searchParams">) {
  const [params, states, district] = await Promise.all([searchParams, getLoadedStates(), readDistrict()]);
  const query = one(params.q).trim().slice(0, 200);
  // With no state asked for, a visitor who has looked up an address starts in their own state.
  const asked = one(params.state).toUpperCase();
  const state = asked === "ALL" ? null : states.includes(asked) ? asked : !asked && district && states.includes(district.state) ? district.state : null;
  const step: StateBillStep = one(params.step) === "law" ? "law" : one(params.step) === "passed" ? "passed" : "any";
  const resolutions = one(params.kind) === "all";
  const page = Math.max(1, Math.min(400, Number.parseInt(one(params.page), 10) || 1));
  const { bills, more, capped } = await searchStateBills({ query, state, step, resolutions, page });

  const link = (to: number) => {
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    p.set("state", state ?? "all");
    if (step !== "any") p.set("step", step);
    if (resolutions) p.set("kind", "all");
    if (to > 1) p.set("page", String(to));
    return `/state/bills?${p}`;
  };
  const where = state ? `the ${stateName(state)} legislature` : "every state legislature";
  const kinds = resolutions ? "bills and resolutions" : "bills";
  const what = step === "law" ? `Signed or enacted ${kinds}` : step === "passed" ? `${resolutions ? "Bills and resolutions" : "Bills"} that passed a chamber` : resolutions ? "Bills and resolutions" : "Bills";
  const first = (page - 1) * STATE_BILLS_PER_PAGE + 1;

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>State bills</h1>
            <p className="lead">
              Bills before the state legislatures since 2021, as each legislature records them. Search by words in a title or by a bill number.
            </p>
          </div>
          <p className="source label">
            <Link href="/state/topics">What the legislatures are working on, by topic</Link>
          </p>
          <Form action="/state/bills" className="lookup">
            <div className="lookup__row">
              <div className="field">
                <label htmlFor="q">Words in the title, or a bill number</label>
                <input id="q" name="q" type="search" defaultValue={query} placeholder="For example: school zone cameras, or HB 651" maxLength={200} />
              </div>
              <button type="submit" className="btn btn--primary">
                Search
              </button>
            </div>
            <div className="filters">
              <div className="field">
                <label htmlFor="state">State</label>
                <select id="state" name="state" defaultValue={state ?? "all"}>
                  <option value="all">Every state</option>
                  {states.map((s) => (
                    <option key={s} value={s}>
                      {STATE_NAMES[s] ?? s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="step">How far it got</label>
                <select id="step" name="step" defaultValue={step}>
                  <option value="any">Any step</option>
                  <option value="passed">Passed at least one chamber</option>
                  <option value="law">Signed or became law</option>
                </select>
              </div>
              <label className="check">
                <input type="checkbox" name="kind" value="all" defaultChecked={resolutions} /> Include resolutions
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
              {what} in {where}, the most recent action first.
              {page > 1 ? ` Page ${page}.` : ""}
            </p>
          </div>
          {bills.length ? (
            <ul className="rows">
              {bills.map((b) => {
                const fact = furthestStep(b, b.session.legislature) ?? (b.kind === "bill" ? null : b.kind);
                return (
                  <li key={b.id}>
                    <span className="rows__title">
                      <Link href={`/state/bills/${b.id}`}>{b.title}</Link>
                      {b.latestActionText && <span className="rows__gist">Latest action: {b.latestActionText}</span>}
                    </span>
                    <span className="rows__fact label">
                      {state ? "" : `${stateName(b.state)}, `}
                      {b.identifier}
                      {fact ? `, ${fact.toLowerCase()}` : ""}
                    </span>
                    <time className="rows__when meta">{formatDay(b.latestActionDate)}</time>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="note">
              {page > 1
                ? "There are no more results."
                : query
                  ? `No ${resolutions ? "bill or resolution" : "bill"} matches those words${state ? ` in ${stateName(state)}` : ""}${step !== "any" ? " at that step" : ""}. Search looks at titles and bill numbers, not the full text.`
                  : "Nothing is on record for that choice."}
            </p>
          )}
          {(page > 1 || more) && (
            <nav className="pager source" aria-label="More results">
              {page > 1 && (
                <Link className="btn btn--quiet" href={link(page - 1)}>
                  Previous {STATE_BILLS_PER_PAGE}
                </Link>
              )}
              {more && (
                <Link className="btn btn--quiet" href={link(page + 1)}>
                  Next {STATE_BILLS_PER_PAGE}
                </Link>
              )}
            </nav>
          )}
          <p className="source meta">
            {bills.length > 0 && `Showing ${first} to ${first + bills.length - 1}. `}
            {capped && "A very common word matches more bills than are searched at once; add a word or choose a state to narrow it. "}
            Search covers titles and bill numbers, not the words of the bills. A few bills whose latest entry is a date still to come, such as the
            day a law takes effect, are found by search but not listed here. Collected by <a href="https://open.pluralpolicy.com/">Open States</a>.
          </p>
        </div>
      </section>
    </>
  );
}
