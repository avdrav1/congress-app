import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DistrictMap } from "@/components/district-map";
import { placeLabel, roughDollars } from "@/lib/law-facts";
import { billLabel, formatDay } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { dollars } from "@/lib/money";
import { getLawAfter, getLawSpendingIn } from "@/lib/queries";

const validId = (id: string) => /^\d+-[a-z]+-\d+$/.test(id);
const number = (n: number) => n.toLocaleString("en-US");

export async function generateMetadata({ params }: PageProps<"/bills/[id]/after">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getLawAfter(id) : null;
  return {
    title: data ? `After it became law: ${data.bill.lawType ?? "Public Law"} ${data.bill.lawNumber}` : "Law not found",
    description: data ? `What followed ${data.bill.lawType ?? "Public Law"} ${data.bill.lawNumber}: the agency rules that cite it, and money awarded under it by congressional district where that is tracked.` : undefined,
    ...addressed(`/bills/${id}/after`),
  };
}

export default function AfterPage({ params }: PageProps<"/bills/[id]/after">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <After params={params} />
    </Suspense>
  );
}

async function YourDistrict({ billId }: { billId: string }) {
  const where = await readDistrict();
  if (!where) {
    return (
      <p className="note">
        <Link href="/">Look up your district</Link> to see the figure for where you live.
      </p>
    );
  }
  const row = await getLawSpendingIn(billId, where.state, where.district);
  return (
    <dl className="facts">
      <div>
        <dt>Your district</dt>
        <dd className="plain">{placeLabel(where.state, where.district)}</dd>
      </div>
      <div>
        <dt>Awarded there under this law</dt>
        <dd>{row ? roughDollars(row.obligated) : "Nothing on record"}</dd>
      </div>
      <div>
        <dt>Paid out so far</dt>
        <dd>{row ? roughDollars(row.outlays) : "Nothing on record"}</dd>
      </div>
    </dl>
  );
}

/** The map, with the reader's own district outlined when they have looked one up. */
async function SpendingMap({ amounts }: { amounts: Record<string, number> }) {
  const where = await readDistrict();
  return <DistrictMap amounts={amounts} highlight={where ? `${where.state}-${where.district}` : null} />;
}

async function After({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getLawAfter(id);
  if (!data) notFound();
  const { bill, rules, spending } = data;
  const ruleCount = data.finalRules + data.proposedRules;
  const law = `${bill.lawType ?? "Public Law"} ${bill.lawNumber}`;

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <p className="label">
            <Link href={`/bills/${bill.id}`}>{billLabel(bill.type, bill.number)}</Link>, {law}{data.enacted ? `, became law ${formatDay(data.enacted)}` : ""}
          </p>
          <div className="head">
            <h1>{bill.title}</h1>
            <div className="lead">
              <p>What the record shows since this became law: agency rules that cite it, and money awarded under it by district.</p>
              <p className="meta">
                A rule that cites a law is not always carrying it out, and only some laws have their spending tracked separately. Both
                limits are explained below.
              </p>
            </div>
          </div>
          <dl className="facts">
            <div>
              <dt>Final rules that cite it</dt>
              <dd>{number(data.finalRules)}</dd>
            </div>
            <div>
              <dt>Proposed rules that cite it</dt>
              <dd>{number(data.proposedRules)}</dd>
            </div>
            <div>
              <dt>Awarded under it</dt>
              <dd className={spending ? undefined : "plain"}>{spending ? roughDollars(spending.obligated) : "Not tracked for this law"}</dd>
            </div>
            <div>
              <dt>Paid out so far</dt>
              <dd className={spending ? undefined : "plain"}>{spending ? roughDollars(spending.outlays) : "Not tracked for this law"}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Spending by district</h2>
            <p className="lead">
              {spending
                ? "Contracts, grants, loans and direct payments that agencies recorded against this law, by the district where the work is done."
                : "The Treasury tracks spending against a named law only for certain emergency, disaster, wildfire and infrastructure money. This law is not one of them, so there is no figure by district."}
            </p>
          </div>
          {spending && (
            <>
              <Suspense fallback={null}>
                <YourDistrict billId={bill.id} />
              </Suspense>
              {spending.districts > 1 && (
                <div>
                  <h3 className="side-head">Where the money was awarded</h3>
                  <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
                    <SpendingMap amounts={spending.byDistrict} />
                  </Suspense>
                  <p className="source meta">
                    Each shade holds about a fifth of the districts with awards, so the map shows which districts received more than others,
                    not how much more: the top few can hold most of the money. City districts are too small to see at this size, and Puerto
                    Rico and the island territories are not drawn; their figures are in the table. Point at a district for its name and amount.
                    Boundaries from the U.S. Census Bureau.
                  </p>
                </div>
              )}
              {spending.top.length > 0 && (
                <div>
                  <h3 className="side-head">
                    {spending.districts > spending.top.length ? `The ${spending.top.length} districts with the most awarded, of ${number(spending.districts)}` : "Every district with awards"}
                  </h3>
                  <div className="table-wrap">
                    <table className="stack">
                      <thead>
                        <tr>
                          <th scope="col">District</th>
                          <th scope="col">Awarded</th>
                          <th scope="col">Paid out so far</th>
                        </tr>
                      </thead>
                      <tbody>
                        {spending.top.map((r) => (
                          <tr key={`${r.state}-${r.district}`}>
                            <th scope="row" className="what">
                              {placeLabel(r.state, r.district)}
                            </th>
                            <td className="figure" data-label="Awarded">
                              {dollars(r.obligated)}
                            </td>
                            <td className="figure" data-label="Paid out so far">
                              {dollars(r.outlays)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              <p className="source meta">
                For a law that funds the whole government, only the parts set apart as emergency, disaster or wildfire money are tracked,
                so the total can be far less than the law provides. Each award is counted once, in the district recorded for its
                first recipient, so money a state or a national programme passes on to others shows up where that recipient is. {spending.unplaced !== 0 ? `${roughDollars(spending.unplaced)} is not placed in any one district. ` : ""}
                A negative figure is money taken back. Districts are those in use today. Figures from{" "}
                <a href="https://www.usaspending.gov/">USAspending.gov</a>, read {formatDay(spending.readAt)}.
              </p>
            </>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Rules that cite this law</h2>
            <p className="lead">
              {ruleCount
                ? `${number(ruleCount)} ${ruleCount === 1 ? "rule or proposed rule in the Federal Register names" : "rules and proposed rules in the Federal Register name"} this law by its number. Some carry the law out; others only mention it.`
                : "No rule or proposed rule in the Federal Register names this law by its number so far."}
            </p>
          </div>
          {rules.length > 0 && (
            <ul className="rows">
              {rules.map((r) => (
                <li key={r.id}>
                  <span className="rows__title">
                    <a href={r.url}>{r.title}</a>
                    <span className="rows__gist">{r.agencies.join("; ")}</span>
                  </span>
                  <span className="rows__fact label">{r.type === "Rule" ? "Final rule" : "Proposed rule"}</span>
                  <time className="rows__when meta">{formatDay(r.publishedAt)}</time>
                </li>
              ))}
            </ul>
          )}
          <p className="source meta">
            {ruleCount > rules.length ? `The latest ${rules.length} of ${number(ruleCount)}. ` : ""}
            Found by searching the <a href="https://www.federalregister.gov/">Federal Register</a> for &ldquo;Public Law {bill.lawNumber}&rdquo;
            and its short forms. A rule that carries out the law without naming its number is missed.
          </p>
        </div>
      </section>
    </>
  );
}
