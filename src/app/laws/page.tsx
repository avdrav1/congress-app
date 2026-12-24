import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { placeLabel, roughDollars } from "@/lib/law-facts";
import { billLabel, formatDay, ordinal } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { getDistrictSpending, getLawsAfter } from "@/lib/queries";

export const metadata: Metadata = {
  title: "After a law passes",
  description: "Agency rules that cite recent laws, and money awarded under tracked laws in each congressional district.",
  alternates: { canonical: "/laws" },
};

export default function LawsPage() {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Laws />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");

async function YourDistrict() {
  const where = await readDistrict();
  if (!where) {
    return (
      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>In your district</h2>
            <p className="lead">
              <Link href="/">Look up your district</Link> to see what has been awarded where you live under each tracked law.
            </p>
          </div>
        </div>
      </section>
    );
  }
  const rows = await getDistrictSpending(where.state, where.district);
  return (
    <section className="section section--wide">
      <div className="container opens">
        <div className="head">
          <h2>In your district</h2>
          <p className="lead">
            {placeLabel(where.state, where.district)}.{" "}
            {rows.length ? "Awards recorded there under each law whose spending is tracked." : "No award under a tracked law is recorded there."}
          </p>
        </div>
        {rows.length > 0 && (
          <div className="table-wrap">
            <table className="stack">
              <thead>
                <tr>
                  <th scope="col">Law</th>
                  <th scope="col">Awarded in your district</th>
                  <th scope="col">Paid out so far</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.bill.id}>
                    <th scope="row" className="what">
                      <Link href={`/bills/${r.bill.id}/after`}>{r.bill.title}</Link>
                      <span className="meta"> Public Law {r.bill.lawNumber}</span>
                    </th>
                    <td className="figure" data-label="Awarded in your district">
                      {roughDollars(r.obligated)}
                    </td>
                    <td className="figure" data-label="Paid out so far">
                      {roughDollars(r.outlays)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

async function Laws() {
  const data = await getLawsAfter();
  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>After a law passes</h1>
            <p className="lead">
              Two things the record shows once a bill is signed: the rules agencies write that cite it, and, for some laws, the money
              awarded under it in each district.
            </p>
          </div>
        </div>
      </section>

      <Suspense fallback={null}>
        <YourDistrict />
      </Suspense>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Laws with spending tracked by district</h2>
            <p className="lead">
              The Treasury tracks spending against a named law only for certain emergency, disaster, wildfire and infrastructure money.
              For a law that funds the whole government, only those parts are counted.
            </p>
          </div>
          {data.spending.length ? (
            <ul className="rows">
              {data.spending.map((s) => (
                <li key={s.bill.id}>
                  <span className="rows__title">
                    <Link href={`/bills/${s.bill.id}/after`}>{s.bill.title}</Link>
                    <span className="rows__gist">
                      {roughDollars(s.obligated)} awarded, {roughDollars(s.outlays)} paid out so far
                    </span>
                  </span>
                  <span className="rows__fact label">
                    {billLabel(s.bill.type, s.bill.number)}, Public Law {s.bill.lawNumber}
                  </span>
                  <time className="rows__when meta">{formatDay(s.enacted)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">No spending has been loaded yet.</p>
          )}
          {data.readAt && (
            <p className="source meta">
              Awards are contracts, grants, loans and direct payments. Figures from <a href="https://www.usaspending.gov/">USAspending.gov</a>,
              read {formatDay(data.readAt)}.
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Laws of the {ordinal(data.congress)} Congress that rules cite</h2>
            <p className="lead">
              Laws that a rule or proposed rule in the Federal Register names by number, most cited first. Some of those rules carry the
              law out; others only mention it.
            </p>
          </div>
          {data.cited.length ? (
            <ul className="rows">
              {data.cited.map((c) => (
                <li key={c.bill.id}>
                  <span className="rows__title">
                    <Link href={`/bills/${c.bill.id}/after`}>{c.bill.title}</Link>
                    <span className="rows__gist">
                      {number(c.rules)} {c.rules === 1 ? "rule or proposed rule" : "rules and proposed rules"}, the latest on {formatDay(c.latest)}
                    </span>
                  </span>
                  <span className="rows__fact label">
                    {billLabel(c.bill.type, c.bill.number)}, Public Law {c.bill.lawNumber}
                  </span>
                  <time className="rows__when meta">{formatDay(c.enacted)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">No rule citing a law of this Congress has been loaded yet.</p>
          )}
          <p className="source meta">
            Rules from the <a href="https://www.federalregister.gov/">Federal Register</a>.
          </p>
        </div>
      </section>
    </>
  );
}
