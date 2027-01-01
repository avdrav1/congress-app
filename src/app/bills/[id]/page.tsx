import type { Metadata } from "next";
import { addressed, billMeta } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Steps } from "@/components/steps";
import { VotesTable } from "@/components/votes-table";
import { STAGES } from "@/lib/funnel";
import { billLabel, castLabel, formatDay, formatMoment, ordinal, roleLabel, sanitizeSummary } from "@/lib/format";
import { readDistrict } from "@/lib/location";
import { READ_OUTLETS } from "@/lib/state-news";
import { countBillSaid, getBill, getBillLobbying, getBillNews, getDistrictMembers, getLawsSharingWording, getPlainSummary, getPositionsOnBill } from "@/lib/queries";

const validId = (id: string) => /^\d{1,3}-[a-z]{1,7}-\d{1,5}$/.test(id);

export async function generateMetadata({ params }: PageProps<"/bills/[id]">): Promise<Metadata> {
  const { id } = await params;
  const bill = validId(id) ? await getBill(id) : null;
  return bill ? { ...billMeta(bill, ordinal), ...addressed(`/bills/${id}`) } : { title: "Bill not found" };
}

export default function BillPage({ params }: PageProps<"/bills/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Bill params={params} />
    </Suspense>
  );
}

/** Long summaries open with their first paragraphs; the rest sits behind a disclosure. */
function Summary({ html }: { html: string }) {
  const parts = html.split(/(?<=<\/p>)/);
  const opening = parts.slice(0, 3).join("");
  const rest = parts.slice(3).join("");
  if (rest.trim().length < 400) {
    return <div className="summary" dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return (
    <>
      <div className="summary" dangerouslySetInnerHTML={{ __html: opening }} />
      <details className="more">
        <summary className="label">Read the full summary</summary>
        <div className="summary" dangerouslySetInnerHTML={{ __html: rest }} />
      </details>
    </>
  );
}

function status(bill: { lawNumber: string | null; lawType: string | null; latestActionText: string | null }): string {
  if (bill.lawNumber) return `Became ${bill.lawType ?? "law"} ${bill.lawNumber}`;
  return bill.latestActionText ?? "No action recorded yet";
}

async function Bill({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) notFound();
  const bill = await getBill(id);
  if (!bill) notFound();
  const plain = await getPlainSummary(bill.id);
  const sharing = bill._count.provisions ? [] : await getLawsSharingWording(bill.id);
  const lobbying = await getBillLobbying(bill.id);
  const speakers = await countBillSaid(bill.id);
  const news = await getBillNews(bill.id);
  const crsNote = bill.summaryHtml && (
    <p className="meta">
      Summary by the Congressional Research Service, a nonpartisan office of the Library of Congress
      {bill.summaryStage ? `, describing the bill as ${bill.summaryStage.toLowerCase()}` : ""}
      {bill.summaryDate ? ` on ${formatDay(bill.summaryDate)}` : ""}.
    </p>
  );
  // The House, Senate and Library of Congress each log some events, so the same line can appear twice.
  const seen = new Set<string>();
  const actions = bill.actions.filter((a) => {
    const key = `${a.actionDate.toISOString()}|${a.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <div className="head">
            <h1>{bill.title}</h1>
            <p className="lead">
              {billLabel(bill.type, bill.number)}, {ordinal(bill.congressNumber)} Congress
            </p>
          </div>
          <dl className="facts">
            <div>
              <dt>Where it stands</dt>
              <dd className="plain">{status(bill)}</dd>
            </div>
            <div>
              <dt>Introduced</dt>
              <dd className="plain">{formatDay(bill.introducedDate) || "Not recorded"}</dd>
            </div>
            <div>
              <dt>Sponsor</dt>
              <dd className="plain">
                {bill.sponsor ? (
                  <>
                    <Link href={`/members/${bill.sponsor.bioguideId}`}>{bill.sponsor.fullName}</Link>
                    <br />
                    <span className="meta">
                      {roleLabel(bill.sponsor)}, {bill.sponsor.state}, {bill.sponsor.party}
                    </span>
                  </>
                ) : (
                  "Not recorded"
                )}
              </dd>
            </div>
            <div>
              <dt>Cosponsors</dt>
              <dd>{bill._count.cosponsors}</dd>
            </div>
          </dl>
          {bill.stage !== null && <Steps steps={STAGES.map((st, i) => ({ label: st.label, done: i <= bill.stage! }))} />}
          <p className="source label">
            <a href={bill.sourceUrl}>Full record on Congress.gov</a>
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens split">
          <div className="split__main">
            <h2 className="side-head">What it does</h2>
            {plain ? (
              <>
                <p className="gist">{plain.headline}</p>
                <ul className="points">
                  {plain.points.map((point, i) => (
                    <li key={i}>{point}</li>
                  ))}
                </ul>
                <p className="meta">
                  Written by an AI model from <a href={plain.textUrl}>the text of the bill</a>
                  {plain.versionType ? ` at the stage "${plain.versionType}"` : ""}
                  {plain.versionDate ? `, ${formatMoment(plain.versionDate)}` : ""}.
                  {plain.parts > 1 &&
                    ` The text is too long for the model to read at once, so it was read in ${plain.parts} parts, cut where a division or title begins. The summary was written from notes on each part and then checked against every part, so it may miss how provisions in different parts bear on each other.`}{" "}
                  It can contain mistakes. The text and the official summary are the record.
                </p>
                {bill.summaryHtml && (
                  <details className="more source">
                    <summary className="label">Read the official summary</summary>
                    <div className="summary" dangerouslySetInnerHTML={{ __html: sanitizeSummary(bill.summaryHtml) }} />
                    {crsNote}
                  </details>
                )}
              </>
            ) : bill.summaryHtml ? (
              <>
                <Summary html={sanitizeSummary(bill.summaryHtml)} />
                {crsNote}
              </>
            ) : (
              <p className="note">
                The Congressional Research Service has not published a summary of this bill yet. The full text is linked beside
                this note.
              </p>
            )}
          </div>
          <aside className="split__side">
            <h2 className="side-head">Read the text</h2>
            {bill.versions.length ? (
              <ul className="timeline">
                {bill.versions.map((v, i) => (
                  <li key={i}>
                    {v.url ? <a href={v.url}>{v.type}</a> : v.type}
                    {v.date && <time dateTime={v.date.toISOString()}>{formatMoment(v.date)}</time>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="note">No text has been published yet.</p>
            )}
            {bill._count.provisions > 0 && (
              <p className="source label">
                <Link href={`/omnibus/${bill.id}`}>Explore this law section by section</Link>
              </p>
            )}
            {sharing.length > 0 && (
              <div className="source">
                <h2 className="side-head">Wording also in a larger law</h2>
                <ul className="timeline">
                  {sharing.map((s) => (
                    <li key={s.billId}>
                      <Link href={`/omnibus/${s.billId}/${s.first}`}>{s.law.title}</Link>
                      <span className="meta">
                        {" "}
                        {s.provisions === 1 ? "One provision shares" : `${s.provisions} provisions share`} wording with this bill.
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {bill._count.texts >= 2 && (
              <p className="source label">
                <Link href={`/bills/${bill.id}/changes`}>See what changed between versions</Link>
              </p>
            )}
            {bill.lawNumber && (
              <p className="source label">
                <Link href={`/bills/${bill.id}/after`}>What happened after it became law</Link>
              </p>
            )}
            {speakers > 0 && (
              <p className="source label">
                <Link href={`/bills/${bill.id}/said`}>
                  What {speakers === 1 ? "one member" : `${speakers} members`} said about it on the floor
                </Link>
              </p>
            )}
          </aside>
        </div>
      </section>

      {bill.votes.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Votes on this bill</h2>
              <p className="lead">Each time the House or Senate held a roll call on it.</p>
            </div>
            <VotesTable votes={bill.votes} hideMeasure />
            <Suspense fallback={null}>
              <YourMembers billId={bill.id} />
            </Suspense>
          </div>
        </section>
      )}

      {lobbying.reports > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Lobbying on this bill</h2>
              <p className="lead">
                {lobbying.reports === 1 ? "One quarterly lobbying report names" : `${lobbying.reports.toLocaleString("en-US")} quarterly lobbying reports name`}{" "}
                this bill, for {lobbying.clientCount === 1 ? "one client" : `${lobbying.clientCount.toLocaleString("en-US")} clients`}. A report says who
                paid for the lobbying, not which side they took.
              </p>
            </div>
            <ul className="rows">
              {lobbying.clients.map((c) => (
                <li key={c.client}>
                  <span className="rows__title">
                    <a href={c.url}>{c.client}</a>
                  </span>
                  <span className="rows__fact label">{c.reports === 1 ? "1 report" : `${c.reports} reports`}</span>
                  <time className="rows__when meta">First filed {formatMoment(c.first)}</time>
                </li>
              ))}
            </ul>
            <p className="source meta">
              {lobbying.clientCount > lobbying.clients.length ? `The ${lobbying.clients.length} clients with the most reports. ` : ""}
              From reports filed at <a href="https://lda.gov/">lda.gov</a> whose text gives this bill&rsquo;s number.
            </p>
          </div>
        </section>
      )}

      {news.total > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>In the news</h2>
              <p className="lead">
                {news.total === 1 ? "One article names" : `${news.total.toLocaleString("en-US")} articles name`} this bill prominently, found by a program in
                the feeds of {READ_OUTLETS.length} outlets. Suffragia did not write them and has not checked them.
              </p>
            </div>
            <ul className="rows">
              {news.articles.map((a) => (
                <li key={a.url}>
                  <span className="rows__title">
                    <a href={a.url} rel="noopener">
                      {a.headline}
                    </a>
                  </span>
                  <span className="rows__fact label">{a.outlet}</span>
                  <time className="rows__when meta" dateTime={a.publishedAt.toISOString()}>
                    {formatDay(a.publishedAt)}
                  </time>
                </li>
              ))}
            </ul>
            <p className="source meta">
              {news.total > news.articles.length ? `The ${news.articles.length} that name it most prominently, the newest first. ` : ""}
              An article is listed when its headline or summary gives this bill&rsquo;s number or one of its names, or its text does so early or
              more than once
              {news.articles.length > 0 && <> (here: {[...new Set(news.articles.map((a) => a.matched))].slice(0, 4).join(", ")})</>}. The match is made
              without a person reading the article, so one may be listed that means something else by the same name.
            </p>
          </div>
        </section>
      )}

      <section className="section section--wide">
        <div className="container opens split">
          <div className="split__main">
            <h2 className="side-head">What has happened so far</h2>
            <ol className="timeline">
              {actions.map((a, i) => (
                <li key={i}>
                  <time dateTime={a.actionDate.toISOString()}>{formatDay(a.actionDate)}</time>
                  {a.text}
                </li>
              ))}
            </ol>
            {bill._count.actions > bill.actions.length && (
              <p className="source meta">
                Showing the latest of {bill._count.actions} recorded actions.{" "}
                <a href={`${bill.sourceUrl}/all-actions`}>See all of them on Congress.gov</a>
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

/** How the visitor's own members voted on this bill, when they have looked up a district. */
async function YourMembers({ billId }: { billId: string }) {
  const district = await readDistrict();
  if (!district) {
    return (
      <p className="source note">
        <Link href="/">Look up your district</Link> to see how your own members voted on this.
      </p>
    );
  }
  const { representative, senators } = await getDistrictMembers(district.state, district.district);
  const members = [representative, ...senators].filter((m) => m !== null);
  const positions = await getPositionsOnBill(billId, members.map((m) => m.bioguideId));
  if (!positions.length) {
    return <p className="source note">None of your members has a recorded vote on this bill.</p>;
  }
  // Each member's most recent recorded position is the one shown.
  return (
    <dl className="facts source">
      {members.map((m) => {
        const mine = positions.filter((p) => p.memberId === m.bioguideId);
        const last = mine[mine.length - 1];
        return (
          <div key={m.bioguideId}>
            <dt>
              <Link href={`/members/${m.bioguideId}`}>{m.fullName}</Link>
            </dt>
            <dd className="plain">{last ? castLabel(last.cast, last.rawCast) : "No recorded vote"}</dd>
          </div>
        );
      })}
    </dl>
  );
}
