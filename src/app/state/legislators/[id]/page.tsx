import type { Metadata } from "next";
import { addressed, legislatorMeta } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StateVotesTable } from "@/components/state-votes-table";
import { formatDay, stateName } from "@/lib/format";
import { chamberName, stateDistrictLabel } from "@/lib/state-facts";
import { getStateLegislator } from "@/lib/state-queries";

const validId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const load = (id: string) => (validId(id) ? getStateLegislator(`ocd-person/${id}`) : null);

export async function generateMetadata({ params }: PageProps<"/state/legislators/[id]">): Promise<Metadata> {
  const { id } = await params;
  const data = await load(id);
  return data ? { ...legislatorMeta(data.legislator, data.legislator.legislature), ...addressed(`/state/legislators/${id}`) } : { title: "Legislator not found" };
}

export default function StateLegislatorPage({ params }: PageProps<"/state/legislators/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Legislator params={params} />
    </Suspense>
  );
}

async function Legislator({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await load(id);
  if (!data) notFound();
  const { legislator: l, positions, voteCount, sponsored, sponsoredCount } = data;
  const place = stateName(l.state);
  const votes = positions.map((p) => ({ ...p.vote, positions: [{ legislatorId: l.id, cast: p.cast }] }));
  const names = { upper: l.legislature.upperName ?? "Senate", lower: l.legislature.lowerName ?? "House" };

  return (
    <>
      <section className="section section--first record-head">
        <div className="container">
          <div className="head">
            <h1>{l.name}</h1>
            <p className="lead">
              {l.inOffice
                ? `${l.title ?? "Legislator"}, ${chamberName(place, l.legislature, l.chamber)}, ${stateDistrictLabel(l.district)}`
                : `Former member of the ${l.legislature.name}`}
            </p>
          </div>
          <dl className="facts">
            <div>
              <dt>Party</dt>
              <dd className="plain">{l.party ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt>Bills and resolutions led</dt>
              <dd>{sponsoredCount.toLocaleString("en-US")}</dd>
            </div>
            <div>
              <dt>Recorded votes</dt>
              <dd>{voteCount.toLocaleString("en-US")}</dd>
            </div>
            <div>
              <dt>Contact</dt>
              <dd className="plain">{l.email ? <a href={`mailto:${l.email}`}>{l.email}</a> : "No email listed"}</dd>
            </div>
          </dl>
          <p className="source label">
            Collected by <a href="https://open.pluralpolicy.com/">Open States</a> from the {l.legislature.url ? <a href={l.legislature.url}>{l.legislature.name}</a> : l.legislature.name}
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Latest votes</h2>
            <p className="lead">The fifteen most recent floor roll calls, newest first.</p>
          </div>
          {votes.length ? (
            <StateVotesTable votes={votes} columns={[{ id: l.id, label: "Vote" }]} chamberNames={names} />
          ) : (
            <p className="note">No roll call is on record under this legislator&rsquo;s name since 2021.</p>
          )}
          <p className="source meta">
            Floor votes only; committee votes are not collected. &ldquo;Neither yes nor no&rdquo; covers absent, excused and abstaining: the
            source does not say which. Some older roll calls print only a surname and are not counted here.
          </p>
        </div>
      </section>

      <section className="section section--wide">
        <div className="container opens">
          <div className="head">
            <h2>Bills and resolutions led</h2>
            <p className="lead">
              The ten most recent of {sponsoredCount.toLocaleString("en-US")} since 2021 on which this legislator is a lead sponsor.
            </p>
          </div>
          {sponsored.length ? (
            <ul className="rows">
              {sponsored.map((b) => (
                <li key={b.id}>
                  <span className="rows__title">
                    <Link href={`/state/bills/${b.id}`}>{b.title}</Link>
                  </span>
                  <span className="rows__fact label">{b.identifier}</span>
                  <time className="rows__when meta">{formatDay(b.introducedDate)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">No bill or resolution since 2021 names this legislator as a lead sponsor.</p>
          )}
        </div>
      </section>
    </>
  );
}
