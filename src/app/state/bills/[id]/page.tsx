import type { Metadata } from "next";
import { addressed, stateBillMeta } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StateVotesTable } from "@/components/state-votes-table";
import { Steps, type Step } from "@/components/steps";
import { formatDay, stateName } from "@/lib/format";
import { readStateDistricts } from "@/lib/location";
import { chamberName, furthestStep, legislatorPath } from "@/lib/state-facts";
import { stateOutlets } from "@/lib/state-news";
import { stateTopic } from "@/lib/state-topics";
import { getStateBill, getStateBillNews, getStateBillTopic, getStatePlainSummary, getStatePositionsOnBill, getYourStateLegislators } from "@/lib/state-queries";

const validId = (id: string) => /^[a-z]{2}-[a-z0-9_]{1,60}-[a-z0-9-]{1,60}$/.test(id);
const load = (id: string) => (validId(id) ? getStateBill(id) : null);

export async function generateMetadata({ params }: PageProps<"/state/bills/[id]">): Promise<Metadata> {
  const { id } = await params;
  const bill = await load(id);
  if (!bill) return { title: "Bill not found" };
  const plain = await getStatePlainSummary(bill.id);
  return { ...stateBillMeta(bill, plain?.headline), ...addressed(`/state/bills/${id}`) };
}

export default function StateBillPage({ params }: PageProps<"/state/bills/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Bill params={params} />
    </Suspense>
  );
}

async function Bill({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bill = await load(id);
  if (!bill) notFound();
  const [plain, topic] = await Promise.all([getStatePlainSummary(bill.id), getStateBillTopic(bill.id).then(stateTopic)]);
  const place = stateName(bill.state);
  const legislature = bill.session.legislature;
  // Where the stored document is an amendment, link to the full bill if the state lists one, and say so if it does not.
  const textLink = !bill.text?.amendment
    ? bill.text?.url && { url: bill.text.url, label: "Read the text" }
    : bill.text.fullUrl
      ? { url: bill.text.fullUrl, label: "Read the text" }
      : bill.text.url && { url: bill.text.url, label: "Read the latest amendment" };
  const names = { upper: legislature.upperName ?? "Senate", lower: legislature.lowerName ?? "House" };
  const leads = bill.sponsors.filter((s) => s.primary);
  const others = bill.sponsors.length - leads.length;
  const step = furthestStep(bill, legislature);
  // The chamber it started in comes first. A step is filled only when the state recorded it.
  const lower: Step = { label: `Passed the ${names.lower}`, done: !!bill.passedLowerDate, date: bill.passedLowerDate };
  const upper: Step = { label: `Passed the ${names.upper}`, done: !!bill.passedUpperDate, date: bill.passedUpperDate };
  const twoChambers = !!(legislature.upperName && legislature.lowerName);
  const governor: Step =
    bill.vetoedDate && !bill.signedDate
      ? { label: "Vetoed by the governor", done: true, date: bill.vetoedDate }
      : { label: "Signed by the governor", done: !!bill.signedDate, date: bill.signedDate };
  const steps: Step[] = [
    { label: "Introduced", done: true, date: bill.introducedDate },
    ...(twoChambers ? (bill.chamber === "upper" ? [upper, lower] : [lower, upper]) : []),
    // Resolutions seldom go to the governor, so that step is shown for them only when it happened.
    ...(bill.kind === "bill" || governor.done ? [governor] : []),
    ...(bill.becameLawDate ? [{ label: "Became law", done: true, date: bill.becameLawDate }] : []),
  ];

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <div className="head">
            <h1>{bill.title}</h1>
            <p className="lead">
              {bill.identifier}, {legislature.name}, {bill.session.name}
            </p>
          </div>
          <dl className="facts">
            <div>
              <dt>Where it stands</dt>
              <dd className="plain">
                {step ?? bill.latestActionText ?? "No action recorded yet"}
                {step && bill.latestActionText && (
                  <>
                    <br />
                    <span className="meta">Latest action: {bill.latestActionText}</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Introduced</dt>
              <dd className="plain">
                {formatDay(bill.introducedDate) || "Not recorded"}
                {bill.chamber && (
                  <>
                    <br />
                    <span className="meta">in the {chamberName(place, legislature, bill.chamber)}</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>{leads.length === 1 ? "Lead sponsor" : "Lead sponsors"}</dt>
              <dd className="plain">
                {leads.length
                  ? leads.slice(0, 4).map((s, i) => (
                      <span key={i}>
                        {i > 0 && <br />}
                        {s.legislator ? <Link href={legislatorPath(s.legislator.id)}>{s.legislator.name}</Link> : s.name}
                        {s.legislator?.party && <span className="meta"> {s.legislator.party}</span>}
                      </span>
                    ))
                  : "Not recorded"}
                {leads.length > 4 && (
                  <>
                    <br />
                    <span className="meta">and {leads.length - 4} more</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Other sponsors</dt>
              <dd>{others}</dd>
            </div>
          </dl>
          <Steps steps={steps} />
          <p className="source meta">Only steps the state recorded are filled in. A missing step may simply not be labeled in the record.</p>
          <p className="source label">
            {bill.sourceUrl && <a href={bill.sourceUrl}>Full record at the {legislature.name}</a>}
            {bill.sourceUrl && textLink && " · "}
            {textLink && <a href={textLink.url}>{textLink.label}</a>}
          </p>
          {topic && (
            <p className="source meta">
              Topic: <Link href={`/state/topics/${topic.slug}`}>{topic.label}</Link>, as sorted by an AI model from the title, not by the state.
            </p>
          )}
          {bill.kind !== "bill" && <p className="source meta">This is a {bill.kind}, not a bill. Many resolutions honor a person or mark an occasion and change no law.</p>}
        </div>
      </section>

      {plain && (
        <section className="section">
          <div className="container opens">
            <h2 className="side-head">What it does</h2>
            <p className="gist">{plain.headline}</p>
            <ul className="points">
              {plain.points.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
            <p className="meta">
              Written by an AI model from {plain.textUrl ? <a href={plain.textUrl}>the text of the bill</a> : "the text of the bill"} as the
              state published it. It can contain mistakes, and state files do not always show clearly what a bill adds and removes. The
              state&rsquo;s own record is the authority.
            </p>
          </div>
        </section>
      )}

      {bill.votes.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Votes on this {bill.kind === "bill" ? "bill" : "measure"}</h2>
              <p className="lead">Each floor roll call on record. Committee votes are not collected.</p>
            </div>
            <StateVotesTable votes={bill.votes} chamberNames={names} hideMeasure />
            <Suspense fallback={null}>
              <YourLegislators billId={bill.id} state={bill.state} names={names} />
            </Suspense>
          </div>
        </section>
      )}

      <Suspense fallback={null}>
        <InTheNews billId={bill.id} state={bill.state} />
      </Suspense>

      <section className="section section--wide">
        <div className="container opens split">
          <div className="split__main">
            <h2 className="side-head">What has happened so far</h2>
            {bill.actions.length ? (
              <ol className="timeline">
                {bill.actions.map((a, i) => (
                  <li key={i}>
                    <time dateTime={a.date.toISOString()}>{formatDay(a.date)}</time>
                    {a.text}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="note">No action is on record.</p>
            )}
            {bill._count.actions > bill.actions.length && (
              <p className="source meta">
                Showing the latest of {bill._count.actions} recorded actions.
                {bill.sourceUrl && (
                  <>
                    {" "}
                    <a href={bill.sourceUrl}>See all of them at the {legislature.name}</a>
                  </>
                )}
              </p>
            )}
            <p className="source meta">
              Collected by <a href="https://open.pluralpolicy.com/">Open States</a> from the legislature&rsquo;s own site
              {legislature.dataThrough ? `, as of ${formatDay(legislature.dataThrough)}` : ""}.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

/** How the visitor's own state legislators voted on this bill, when their districts are known and in this state. */
async function YourLegislators({ billId, state, names }: { billId: string; state: string; names: { upper: string; lower: string } }) {
  const where = await readStateDistricts();
  if (!where) {
    return (
      <p className="source note">
        <Link href="/">Look up your address</Link> to see how your own state legislators voted on this.
      </p>
    );
  }
  if (where.state !== state) return null;
  const yours = await getYourStateLegislators(where.state, where.upper, where.lower);
  if (!yours?.legislators.length) return null;
  const votes = await getStatePositionsOnBill(billId, yours.legislators.map((l) => l.id));
  if (!votes.length) return <p className="source note">None of your state legislators has a recorded vote on this.</p>;
  return (
    <>
      <h3 className="side-head">How your state legislators voted</h3>
      <StateVotesTable votes={votes} columns={yours.legislators.map((l) => ({ id: l.id, label: l.name }))} chamberNames={names} hideMeasure />
    </>
  );
}

/** Articles from the state's own press that name the bill. Nothing is shown when there are none. */
async function InTheNews({ billId, state }: { billId: string; state: string }) {
  const news = await getStateBillNews(billId);
  if (news.total === 0) return null;
  const outlets = stateOutlets(state);
  return (
    <section className="section">
      <div className="container opens">
        <div className="head">
          <h2>In the news</h2>
          <p className="lead">
            {news.total === 1 ? "One article names" : `${news.total.toLocaleString("en-US")} articles name`} this bill prominently, found by a program in
            the {outlets.length === 1 ? "feed" : "feeds"} of {outlets.join(" and ")}. Suffragia did not write them and has not checked them.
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
          An article is listed when its headline or summary gives this bill&rsquo;s number, or its text does so early or more than once (here:{" "}
          {[...new Set(news.articles.map((a) => a.matched))].slice(0, 4).join(", ")}). Bill numbers start again each session, and the bill meant
          is taken to be the one of that number moving when the article was published. No person reads the article to check, so one may be
          listed that is about another bill.
        </p>
      </div>
    </section>
  );
}
