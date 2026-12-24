import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { billLabel, formatDay, ordinal, roleLabel, seatLabel } from "@/lib/format";
import { MoneyStrips } from "@/components/money-strips";
import { amountRange, buildStrips, dollars, GIVER_KINDS, TRADE_OWNERS, tradeKind } from "@/lib/money";
import { getMemberMoney, TRADE_WINDOW_DAYS } from "@/lib/queries";

const validId = (id: string) => /^[A-Z]\d{6}$/.test(id);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const QUARTERS = ["January to March", "April to June", "July to September", "October to December"];
const number = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

export async function generateMetadata({ params }: PageProps<"/members/[id]/money">): Promise<Metadata> {
  const { id } = await params;
  const data = validId(id) ? await getMemberMoney(id) : null;
  return {
    title: data ? `Money and timing: ${data.member.fullName}` : "Member not found",
    description: data
      ? `Campaign money, lobbying on their bills, stock trades and work in Congress for ${data.member.fullName}, month by month.`
      : undefined,
    ...addressed(`/members/${id}/money`),
  };
}

export default function MoneyPage({ params }: PageProps<"/members/[id]/money">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Money params={params} />
    </Suspense>
  );
}

async function Money({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const data = await getMemberMoney(id);
  if (!data) notFound();
  const { member: m, totals, timeline, congress, cycle } = data;
  const peak = Math.max(1, ...timeline.map((t) => t.given));
  const kindPeak = Math.max(1, ...data.kinds.map((k) => k.total));
  const house = m.chamber === "HOUSE";
  const lobbyingLoaded = data.lobbyingQuarters.length > 0;
  const lastQuarter = data.lobbyingQuarters[data.lobbyingQuarters.length - 1];

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <p className="label">
            <Link href={`/members/${id}`}>{m.fullName}</Link>, {roleLabel(m).toLowerCase()}, {seatLabel(m)}
          </p>
          <div className="head">
            <h1>Money and timing</h1>
            <div className="lead">
              <p>
                Money given to this member&rsquo;s campaign, lobbying on bills they sponsored, {house ? "trades they reported, " : ""}
                and their work in Congress, on one calendar.
              </p>
              <p className="meta">
                The dates are the only link shown between these records. Nothing on this page shows that one event led to another.
              </p>
            </div>
          </div>
          {totals ? (
            <dl className="facts">
              <div>
                <dt>
                  Raised, {cycle - 1} to {cycle}
                </dt>
                <dd>{dollars(totals.receipts)}</dd>
              </div>
              <div>
                <dt>From individuals</dt>
                <dd>{dollars(totals.fromIndividuals)}</dd>
              </div>
              <div>
                <dt>From PACs and other committees</dt>
                <dd>{dollars(totals.fromCommittees + totals.fromParty)}</dd>
              </div>
              <div>
                <dt>Reports cover up to</dt>
                <dd className="plain">{formatDay(totals.coverageEnd) || "Not stated"}</dd>
              </div>
            </dl>
          ) : (
            <p className="note">The Federal Election Commission lists no campaign fundraising for this member in the {cycle} election cycle.</p>
          )}
          {totals && (
            <p className="source meta">
              Totals as the campaign reported them to the{" "}
              <a href={`https://www.fec.gov/data/candidate/${totals.candidateId}/?cycle=${cycle}`}>Federal Election Commission</a>.
              {house ? "" : " A senator\u2019s total can cover the whole six years before their election."}
            </p>
          )}
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens">
          <div className="head">
            <h2>Month by month</h2>
            <p className="lead">
              The {ordinal(congress)} Congress so far. Committee money is counted in the month it was given, and lobbying reports cover three
              months at a time.
            </p>
          </div>
          <MoneyStrips timeline={timeline} strips={buildStrips(timeline, house)} />
          <div className="table-wrap">
            <table className="stack months">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Given by PACs and committees</th>
                  <th scope="col">Votes cast</th>
                  <th scope="col">Bills introduced</th>
                  <th scope="col">Bills reported by their committees</th>
                  {house && <th scope="col">Trades reported</th>}
                  <th scope="col">Lobbying reports naming their bills</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((t, i) => {
                  const opensQuarter = i === 0 || timeline[i - 1].quarter !== t.quarter || timeline[i - 1].year !== t.year;
                  const span = timeline.filter((o) => o.year === t.year && o.quarter === t.quarter).length;
                  return (
                    <tr key={t.key}>
                      <th scope="row" className="what">
                        {MONTHS[t.month - 1]} {t.year}
                      </th>
                      <td className="figure" data-label="Given by PACs and other committees">
                        <span className="bar" aria-hidden="true">
                          <span style={{ width: `${(100 * Math.max(0, t.given)) / peak}%` }} />
                        </span>
                        {dollars(t.given)} <span className="meta">{t.gifts ? plural(t.gifts, "gift") : ""}</span>
                      </td>
                      <td className="figure" data-label="Votes cast">
                        {number(t.votes)}
                      </td>
                      <td className="figure" data-label="Bills introduced">
                        {number(t.introduced)}
                      </td>
                      <td className="figure" data-label="Bills reported by their committees">
                        {number(t.reported)}
                      </td>
                      {house && (
                        <td className="figure" data-label="Trades reported">
                          {number(t.trades)}
                        </td>
                      )}
                      {opensQuarter && (
                        <td className="figure months__quarter" rowSpan={span} data-label={`Lobbying reports naming their bills, ${QUARTERS[t.quarter - 1]}`}>
                          {t.lobbying === null ? <span className="meta">Not loaded</span> : number(t.lobbying)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="source meta">
            Committee money from the FEC&rsquo;s record of contributions by committees
            {data.latestGift ? `, the latest dated ${formatDay(data.latestGift)}` : ""}. Votes, bills and committee reports from the official
            records of the House, the Senate and <a href="https://www.govinfo.gov/bulkdata/BILLSTATUS">GovInfo</a>.
            {house ? " Trades from reports filed with the Clerk of the House." : ""} Lobbying reports from{" "}
            <a href="https://lda.gov/">lda.gov</a>.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Who gave</h2>
            <p className="lead">
              {data.giftCount
                ? `${plural(data.giftCount, "contribution")} from ${plural(data.giverCount, "committee")}, ${dollars(data.itemized)} in all.`
                : "No contributions from committees are on record for this cycle."}{" "}
              Committees must report every contribution they make. Money from individuals is in the total above but is not listed one by
              one here.
            </p>
          </div>
          {data.kinds.length > 0 && (
            <>
              <ol className="funnel">
                {data.kinds.map((k) => (
                  <li key={k.kind}>
                    <div className="funnel__step">
                      <h3>{GIVER_KINDS[k.kind].label}</h3>
                      <p className="meta">{GIVER_KINDS[k.kind].detail}</p>
                    </div>
                    <div className="funnel__bar" aria-hidden="true">
                      <span style={{ width: `${(100 * Math.max(0, k.total)) / kindPeak}%` }} />
                    </div>
                    <p className="funnel__figure">
                      <strong>{dollars(k.total)}</strong> <span className="meta">{plural(k.gifts, "contribution")}</span>
                    </p>
                  </li>
                ))}
              </ol>
              <p className="note">
                The FEC records what kind of organization sponsors a PAC, not which industry it belongs to, so there is no breakdown by
                industry here.
              </p>
              <div>
                <h3 className="side-head">The {data.givers.length < data.giverCount ? `${data.givers.length} largest` : "committees"}</h3>
                <div className="table-wrap">
                  <table className="stack">
                    <thead>
                      <tr>
                        <th scope="col">Committee</th>
                        <th scope="col">Kind</th>
                        <th scope="col">Given</th>
                        <th scope="col">Contributions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.givers.map((g) => (
                        <tr key={g.id}>
                          <th scope="row" className="what">
                            <a href={`https://www.fec.gov/data/committee/${g.id}/?cycle=${cycle}`}>{g.name}</a>
                            {g.sponsor && g.sponsor.toUpperCase() !== "NONE" && <span className="meta"> Sponsor: {g.sponsor}</span>}
                          </th>
                          <td data-label="Kind">{GIVER_KINDS[g.kind].label}</td>
                          <td className="figure" data-label="Given">
                            {dollars(g.total)}
                          </td>
                          <td className="figure" data-label="Contributions">
                            {number(g.gifts)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Lobbying on bills they sponsored</h2>
            <p className="lead">
              Organizations that told Congress they lobbied on a bill this member introduced. A report names the bill and who paid for
              the lobbying. It does not say which members were approached, or what was asked for.
            </p>
          </div>
          {!lobbyingLoaded ? (
            <p className="note">Lobbying reports have not been loaded yet.</p>
          ) : data.lobbied.length ? (
            <ul className="rows">
              {data.lobbied.map((l) => (
                <li key={l.bill.id}>
                  <span className="rows__title">
                    <Link href={`/bills/${l.bill.id}`}>{l.bill.title}</Link>
                    <span className="rows__gist">
                      {l.clients.join("; ")}
                      {l.clientCount > l.clients.length ? `; and ${number(l.clientCount - l.clients.length)} more` : ""}
                    </span>
                  </span>
                  <span className="rows__fact label">{billLabel(l.bill.type, l.bill.number)}</span>
                  <span className="rows__when meta">
                    {plural(l.reports, "report")} for {plural(l.clientCount, "client")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">No lobbying report loaded so far names a bill this member sponsored in the {ordinal(congress)} Congress.</p>
          )}
          {lobbyingLoaded && (
            <p className="source meta">
              {data.lobbiedCount > data.lobbied.length ? `The ${data.lobbied.length} bills named most often, of ${number(data.lobbiedCount)}. ` : ""}
              Quarterly reports filed at <a href="https://lda.gov/">lda.gov</a>, loaded from {QUARTERS[data.lobbyingQuarters[0].quarter - 1]}{" "}
              {data.lobbyingQuarters[0].year} to {QUARTERS[lastQuarter.quarter - 1]} {lastQuarter.year}. A report is counted when its text gives the
              bill&rsquo;s number.
            </p>
          )}
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>Stock trades</h2>
            <p className="lead">
              {house
                ? "Members must report a trade in stocks, bonds and similar assets within 45 days. They report a range of value, not the exact sum."
                : "Senators report their trades to the Senate, and those reports are not loaded here yet."}
            </p>
          </div>
          {house && data.trades.length > 0 && (
            <>
              <p className="note">
                The last column counts bills reported, within {TRADE_WINDOW_DAYS} days either side of the trade, by a committee this
                member sits on today
                {data.seats.length ? `: ${data.seats.map((s) => s.committeeName.replace(/^(House|Senate) /, "")).join("; ")}` : ""}. It
                does not say whether a bill had anything to do with the asset.
              </p>
              <div className="table-wrap">
                <table className="stack">
                  <thead>
                    <tr>
                      <th scope="col">Asset</th>
                      <th scope="col">Trade</th>
                      <th scope="col">Date</th>
                      <th scope="col">Value</th>
                      <th scope="col">Held by</th>
                      <th scope="col">Committee reports within {TRADE_WINDOW_DAYS} days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.trades.map((t) => (
                      <tr key={t.id}>
                        <th scope="row" className="what">
                          <a href={t.report.url}>{t.asset}</a>
                        </th>
                        <td data-label="Trade">{tradeKind(t.kind, t.partial)}</td>
                        <td data-label="Date">{formatDay(t.tradeDate)}</td>
                        <td className="figure" data-label="Value">
                          {amountRange(t.amountLow, t.amountHigh)}
                        </td>
                        <td data-label="Held by">{t.owner ? (TRADE_OWNERS[t.owner] ?? t.owner) : "The member"}</td>
                        <td className="figure" data-label={`Committee reports within ${TRADE_WINDOW_DAYS} days`}>
                          {number(t.near)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {house && data.trades.length === 0 && (
            <p className="note">
              {data.reportCount
                ? "This member filed trade reports, but none that could be read here."
                : `No trade reports from this member are on file with the Clerk of the House for the ${ordinal(congress)} Congress.`}
            </p>
          )}
          {house && (data.tradeCount > data.trades.length || data.paperReports.length > 0 || data.trades.length > 0) && (
            <p className="source meta">
              {data.tradeCount > data.trades.length ? `The ${data.trades.length} most recent of ${number(data.tradeCount)} trades. ` : ""}
              {data.trades.length > 0 ? "Read from reports filed electronically with the " : "Reports are filed with the "}
              <a href="https://disclosures-clerk.house.gov/FinancialDisclosure">Clerk of the House</a>
              {data.trades.length > 0 ? "; each asset links to the report it is in." : "."}
              {data.paperReports.length > 0 && (
                <>
                  {" "}
                  {plural(data.paperReports.length, "report was", "reports were")} filed on paper and could not be read:{" "}
                  {data.paperReports.map((r, i) => (
                    <span key={r.docId}>
                      {i > 0 ? ", " : ""}
                      <a href={r.url}>{formatDay(r.filedDate)}</a>
                    </span>
                  ))}
                  .
                </>
              )}
            </p>
          )}
          {data.reported.length > 0 && (
            <div>
              <h3 className="side-head">Latest bills reported by their committees</h3>
              <ul className="rows">
                {data.reported.map((r) => (
                  <li key={r.bill.id}>
                    <span className="rows__title">
                      <Link href={`/bills/${r.bill.id}`}>{r.bill.title}</Link>
                    </span>
                    <span className="rows__fact label">
                      {billLabel(r.bill.type, r.bill.number)}, {r.committee}
                    </span>
                    <time className="rows__when meta">{formatDay(r.date)}</time>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
