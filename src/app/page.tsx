import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BillRows } from "@/components/bill-rows";
import { IssuePicker } from "@/components/issue-picker";
import { LookupForm } from "@/components/lookup-form";
import { StateVotesTable } from "@/components/state-votes-table";
import { VotesTable } from "@/components/votes-table";
import { billLabel, districtLabel, formatDay, roleLabel, seatLabel, stateName } from "@/lib/format";
import { issueLabels } from "@/lib/issues";
import { readDistrict, readIssues, readStateDistricts } from "@/lib/location";
import { getDistrictMembers, getHeadlines, getIssueBills, getLatestLaws, getLatestVotes, getLatestVotesFor } from "@/lib/queries";
import { chamberName, legislatorPath, stateDistrictLabel } from "@/lib/state-facts";
import { getStateLatestVotesFor, getYourStateLegislators } from "@/lib/state-queries";
import { clearDistrict } from "./actions";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <>
      <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
        <Opening />
      </Suspense>
      <Laws />
    </>
  );
}

/** The top of the page: the lookup for a new visitor, their members for a returning one. */
async function Opening() {
  const district = await readDistrict();
  if (!district) {
    return (
      <>
        <section className="hero">
          <div className="container hero__grid">
            <div>
              <h1>How did your Congress vote?</h1>
              <p className="lead">
                Find your representative and senators, and your state legislators, and read their record in plain English.
              </p>
            </div>
            <div className="hero__counter">
              <LookupForm />
            </div>
          </div>
        </section>
        <LatestVotes />
      </>
    );
  }

  const { representative, senators } = await getDistrictMembers(district.state, district.district);
  const members = [representative, ...senators].filter((m) => m !== null);
  const votes = members.length ? await getLatestVotesFor(members.map((m) => m.bioguideId)) : [];

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>Your members of Congress</h1>
            <div className="head__aside">
              <form action={clearDistrict}>
                <span className="meta">{districtLabel(district.state, district.district)} </span>
                <button type="submit" className="btn btn--quiet">
                  Change location
                </button>
              </form>
            </div>
          </div>
          <ul className="members">
            {!representative && (
              <li>
                <span className="members__name vacant">House seat vacant</span>
                <span className="members__seat">{districtLabel(district.state, district.district)}</span>
              </li>
            )}
            {members.map((m) => (
              <li key={m.bioguideId}>
                <span className="members__name">
                  <Link href={`/members/${m.bioguideId}`}>{m.fullName}</Link>
                </span>
                <span className="members__seat">
                  {roleLabel(m)}, {seatLabel(m)}
                  <br />
                  <span className="meta">{m.party}</span>
                </span>
                <span className="members__contact label">{m.phone && <a href={`tel:${m.phone}`}>{m.phone}</a>}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
      {votes.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>How they voted lately</h2>
              <p className="lead">The latest roll calls in either chamber, newest first.</p>
            </div>
            <VotesTable
              votes={votes}
              columns={members.map((m) => ({ id: m.bioguideId, label: m.fullName }))}
            />
            <p className="source label">
              <Link href="/digest">See the whole week in the weekly digest</Link>
            </p>
          </div>
        </section>
      )}
      <YourStateLegislators state={district.state} />
      <YourIssues />
    </>
  );
}

/** The visitor's state senator and representative, with how they voted lately. Needs an address: a ZIP code cannot place state districts. */
async function YourStateLegislators({ state }: { state: string }) {
  const where = await readStateDistricts();
  const place = stateName(state);
  if (!where) {
    return (
      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Your state legislators</h2>
          </div>
          <p className="note">
            A ZIP code is enough to find your members of Congress, but not your state legislators. Choose &ldquo;Change location&rdquo; above and
            enter your street address to see who represents you in the {place} legislature.
          </p>
        </div>
      </section>
    );
  }
  const yours = await getYourStateLegislators(where.state, where.upper, where.lower);
  if (!yours) return null;
  const { legislature, legislators } = yours;
  const votes = legislators.length ? await getStateLatestVotesFor(legislators.map((l) => l.id)) : [];
  return (
    <>
      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Your state legislators</h2>
            <p className="lead">Who represents your address in the {legislature.name}.</p>
          </div>
          {legislators.length ? (
            <ul className="members">
              {legislators.map((l) => (
                <li key={l.id}>
                  <span className="members__name">
                    <Link href={legislatorPath(l.id)}>{l.name}</Link>
                  </span>
                  <span className="members__seat">
                    {l.title ?? "Legislator"}, {chamberName(place, legislature, l.chamber)}, {stateDistrictLabel(l.district)}
                    <br />
                    <span className="meta">{l.party}</span>
                  </span>
                  <span className="members__contact label">{l.email && <a href={`mailto:${l.email}`}>{l.email}</a>}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">
              No sitting legislator is on record for your districts. A seat may be vacant, or the district&rsquo;s name may be written differently in
              the two sources this site matches.
            </p>
          )}
        </div>
      </section>
      {votes.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>How they voted lately</h2>
              <p className="lead">The latest floor roll calls in the {legislature.name}, newest first.</p>
            </div>
            <StateVotesTable
              votes={votes}
              columns={legislators.map((l) => ({ id: l.id, label: l.name }))}
              chamberNames={{ upper: legislature.upperName ?? "Senate", lower: legislature.lowerName ?? "House" }}
            />
            <p className="source label">
              <Link href={`/state/bills?state=${state}`}>Browse and search {place} bills</Link>
            </p>
          </div>
        </section>
      )}
    </>
  );
}

/** The issue picker for a visitor who has not chosen any; the latest bills on them for one who has. */
async function YourIssues() {
  const issues = await readIssues();
  if (!issues.length) {
    return (
      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Pick the issues you follow</h2>
            <p className="lead">Bills on these subjects are listed here and in your weekly digest.</p>
          </div>
          <IssuePicker chosen={issues} />
        </div>
      </section>
    );
  }
  const bills = await getIssueBills(issues);
  const headlines = await getHeadlines(bills.map((b) => b.id));
  return (
    <section className="section">
      <div className="container opens stack-gap">
        <div className="head">
          <h2>On your issues</h2>
          <p className="lead">{issueLabels(issues).join(", ")}. Bills that moved in the past four weeks, furthest along first.</p>
        </div>
        {bills.length ? (
          <BillRows headlines={headlines} bills={bills.map((b) => ({ ...b, fact: b.step }))} />
        ) : (
          <p className="note">No bill on these issues was introduced or moved forward in the past four weeks.</p>
        )}
        <details className="more">
          <summary className="label">Change your issues</summary>
          <IssuePicker chosen={issues} />
        </details>
      </div>
    </section>
  );
}

async function LatestVotes() {
  const votes = await getLatestVotes();
  return (
    <section className="section section--flush">
      <div className="container opens">
        <div className="head">
          <h2>The latest votes in Congress</h2>
        </div>
        <VotesTable votes={votes} />
      </div>
    </section>
  );
}

async function Laws() {
  const laws = await getLatestLaws();
  if (!laws.length) return null;
  return (
    <section className="section section--wide">
      <div className="container opens">
        <div className="head">
          <h2>Newest laws</h2>
        </div>
        <ul className="rows">
          {laws.map((b) => (
            <li key={b.id}>
              <span className="rows__title">
                <Link href={`/bills/${b.id}`}>{b.title}</Link>
              </span>
              <span className="rows__fact label">
                {billLabel(b.type, b.number)}, {b.lawType ?? "Public Law"} {b.lawNumber}
              </span>
              <time className="rows__when meta">{formatDay(b.latestActionDate)}</time>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
