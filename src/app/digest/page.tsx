import type { Metadata } from "next";
import { addressed, anySet } from "@/lib/site";
import Link from "next/link";
import { Suspense } from "react";
import { BillRows } from "@/components/bill-rows";
import { IssuePicker } from "@/components/issue-picker";
import { StateVotesTable } from "@/components/state-votes-table";
import { SubscribeForm } from "@/components/subscribe-form";
import { VotesTable } from "@/components/votes-table";
import { addDays, parseWeek, weekKey } from "@/lib/digest";
import { districtLabel, formatDay } from "@/lib/format";
import { issueLabels } from "@/lib/issues";
import { readDistrict, readIssues, readStateDistricts } from "@/lib/location";
import { getDigest, getHeadlines, getLatestWeek } from "@/lib/queries";
import { getStateDigest } from "@/lib/state-queries";

export async function generateMetadata({ searchParams }: PageProps<"/digest">): Promise<Metadata> {
  return {
    title: "Weekly digest",
    description: "What Congress did this week: how your members voted, what became law, and the bills that moved on the issues you follow.",
    ...addressed("/digest", anySet(await searchParams, ["week"])),
  };
}

export default function DigestPage({ searchParams }: PageProps<"/digest">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Digest searchParams={searchParams} />
    </Suspense>
  );
}

async function Digest({ searchParams }: Pick<PageProps<"/digest">, "searchParams">) {
  const [{ week }, latest, district, issues] = await Promise.all([searchParams, getLatestWeek(), readDistrict(), readIssues()]);
  // Anything that is not a past or current Monday falls back to the latest week.
  const key = typeof week === "string" && parseWeek(week) && week <= latest ? week : latest;
  const digest = await getDigest(key, district?.state ?? null, district?.district ?? null, issues);
  if (!digest) return null;
  const stateDistricts = await readStateDistricts();
  const stateDigest = stateDistricts ? await getStateDigest(key, stateDistricts.state, stateDistricts.upper, stateDistricts.lower) : null;
  const headlines = await getHeadlines([...digest.laws, ...digest.moved, ...digest.sponsored].map((b) => b.id));
  const { members, votes } = digest;
  const earlier = weekKey(addDays(digest.weekStart, -7));
  const later = key < latest ? weekKey(addDays(digest.weekStart, 7)) : null;
  const labels = issueLabels(issues);

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>The week in Congress</h1>
            <div className="lead">
              <p>
                {formatDay(digest.weekStart)} to {formatDay(digest.weekEnd)}
              </p>
              <p className="meta">
                {district ? (
                  <>For {districtLabel(district.state, district.district)}</>
                ) : (
                  <>
                    <Link href="/">Look up your district</Link> to see how your own members voted.
                  </>
                )}
              </p>
            </div>
          </div>
          <nav className="pager" aria-label="Other weeks">
            <Link className="btn btn--quiet" href={`/digest?week=${earlier}`}>
              Earlier week
            </Link>
            {later && (
              <Link className="btn btn--quiet" href={later === latest ? "/digest" : `/digest?week=${later}`}>
                Later week
              </Link>
            )}
          </nav>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>{members.length ? "How your members voted" : "Votes this week"}</h2>
            <p className="lead">
              {digest.voteCount === 0
                ? "Neither chamber held a roll call this week."
                : `The House and Senate held ${digest.voteCount} roll ${digest.voteCount === 1 ? "call" : "calls"} between them.`}
            </p>
          </div>
          {votes.length > 0 ? (
            <>
              <VotesTable
                votes={votes}
                columns={members.length ? members.map((m) => ({ id: m.bioguideId, label: m.fullName })) : undefined}
              />
              {digest.voteCount > votes.length && (
                <p className="source meta">
                  {members.length
                    ? `Showing the ${votes.length} most recent that your members took part in.`
                    : `Showing the ${votes.length} most recent.`}
                </p>
              )}
            </>
          ) : (
            digest.voteCount > 0 && <p className="note">None of them was in a chamber where your members sit.</p>
          )}
        </div>
      </section>

      {stateDigest && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>How your state legislators voted</h2>
              <p className="lead">
                {stateDigest.voteCount === 0
                  ? `The ${stateDigest.legislature.name} held no floor roll call this week.`
                  : `The ${stateDigest.legislature.name} held ${stateDigest.voteCount.toLocaleString("en-US")} floor roll ${stateDigest.voteCount === 1 ? "call" : "calls"} this week.`}
              </p>
            </div>
            {stateDigest.votes.length > 0 ? (
              <>
                <StateVotesTable
                  votes={stateDigest.votes}
                  columns={stateDigest.legislators.map((l) => ({ id: l.id, label: l.name }))}
                  chamberNames={{ upper: stateDigest.legislature.upperName ?? "Senate", lower: stateDigest.legislature.lowerName ?? "House" }}
                />
                {stateDigest.tookPart > stateDigest.votes.length && (
                  <p className="source meta">
                    Showing the {stateDigest.votes.length} most recent of {stateDigest.tookPart.toLocaleString("en-US")} that your state legislators took part in.
                  </p>
                )}
              </>
            ) : (
              stateDigest.voteCount > 0 && <p className="note">Your state legislators are not recorded on any of them.</p>
            )}
          </div>
        </section>
      )}

      {digest.laws.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Became law</h2>
            </div>
            <BillRows
              headlines={headlines}
              bills={digest.laws.map((b) => ({ ...b, fact: `${b.lawType ?? "Public Law"} ${b.lawNumber ?? ""}`.trim() }))}
            />
          </div>
        </section>
      )}

      <section className="section">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>{labels.length ? "On your issues" : "Bills that moved"}</h2>
            <p className="lead">
              {labels.length
                ? `${labels.join(", ")}. Bills that went furthest are listed first.`
                : "Across every subject, the bills that went furthest this week. Pick issues to narrow the list."}
            </p>
          </div>
          {digest.moved.length ? (
            <BillRows headlines={headlines} bills={digest.moved.map((b) => ({ ...b, fact: b.step }))} />
          ) : (
            <p className="note">No bill on these issues was introduced or moved forward this week.</p>
          )}
          <details className="more">
            <summary className="label">{labels.length ? "Change your issues" : "Pick your issues"}</summary>
            <IssuePicker chosen={issues} back="digest" />
          </details>
        </div>
      </section>

      {digest.sponsored.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Introduced by your members</h2>
            </div>
            <BillRows
              headlines={headlines}
              bills={digest.sponsored.map((b) => ({
                ...b,
                fact: members.find((m) => m.bioguideId === b.sponsorId)?.fullName,
                when: b.introducedDate,
              }))}
            />
          </div>
        </section>
      )}

      <section className="section section--wide">
        <div className="container opens">
          <div className="head">
            <h2>Get this by email</h2>
            <p className="lead">
              The same page, sent each Monday for the week before, for your district and your issues
              {stateDistricts ? ", with your state legislators\u2019 votes." : ". Look up a street address first to have your state legislators\u2019 votes included."}
            </p>
          </div>
          {district ? (
            <SubscribeForm />
          ) : (
            <p className="note">
              <Link href="/">Look up your district</Link> first, so the digest can cover your own members.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
