import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Link from "next/link";
import { Suspense } from "react";
import { StepBars } from "@/components/step-bars";
import { congressRange } from "@/lib/congress";
import { formatDay, ordinal } from "@/lib/format";
import { share, STAGES, stoppedAt, type Tally } from "@/lib/funnel";
import { getCongresses, getCurrentCongress, getFunnel } from "@/lib/queries";

/** Each Congress is its own count, so an earlier one keeps its own address. */
export async function generateMetadata({ searchParams }: PageProps<"/funnel">): Promise<Metadata> {
  const { congress } = await searchParams;
  const n = typeof congress === "string" && /^\d{1,3}$/.test(congress) ? Number(congress) : null;
  return {
    title: n ? `How far bills got in the ${ordinal(n)} Congress` : "How far bills get",
    description: "Of the bills introduced in Congress, how many get past committee, pass a chamber and become law, by subject and by committee.",
    ...addressed(n ? `/funnel?congress=${n}` : "/funnel"),
  };
}

export default function FunnelPage({ searchParams }: PageProps<"/funnel">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Funnel searchParams={searchParams} />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");

/** A count with its share of everything introduced, for a table cell. */
function Cell({ tally, stage, label }: { tally: Tally; stage: number; label: string }) {
  return (
    <td className="figure" data-label={label}>
      {number(tally.reached[stage])} <span className="meta">{share(tally.reached[stage], tally.reached[0])}</span>
    </td>
  );
}

function GroupTable({ first, groups }: { first: string; groups: { key: string; name: string; tally: Tally }[] }) {
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead>
          <tr>
            <th scope="col">{first}</th>
            <th scope="col">Introduced</th>
            <th scope="col">Got past committee</th>
            <th scope="col">Passed one chamber</th>
            <th scope="col">Became law</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key}>
              <th scope="row" className="what">
                {g.name}
              </th>
              <td className="figure" data-label="Introduced">
                {number(g.tally.reached[0])}
              </td>
              <Cell tally={g.tally} stage={1} label="Got past committee" />
              <Cell tally={g.tally} stage={2} label="Passed one chamber" />
              <Cell tally={g.tally} stage={5} label="Became law" />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Funnel({ searchParams }: Pick<PageProps<"/funnel">, "searchParams">) {
  const [query, congresses, now] = await Promise.all([searchParams, getCongresses(), getCurrentCongress()]);
  if (!congresses.length) {
    return (
      <section className="section section--first">
        <div className="container">
          <h1>How far bills get</h1>
          <p className="note">No bills have been loaded yet.</p>
        </div>
      </section>
    );
  }
  const asked = Number(query.congress);
  const congress = congresses.includes(asked) ? asked : congresses[0];
  const all = await Promise.all(congresses.map((c) => getFunnel(c)));
  const funnel = all.find((f) => f.congress === congress)!;
  const total = funnel.overall.reached[0];
  const sitting = congress >= now;
  const { start, end } = congressRange(congress);
  const chambers = ["House", "Senate"].map((chamber) => ({
    chamber,
    groups: funnel.committees.filter((c) => c.chamber === chamber),
  }));

  return (
    <>
      <section className="section section--first">
        <div className="container">
          <div className="head">
            <h1>How far bills get</h1>
            <div className="lead">
              <p>
                {ordinal(congress)} Congress, {start.getUTCFullYear()} to {end.getUTCFullYear()}
              </p>
              <p className="meta">
                {sitting
                  ? `This Congress sits until ${formatDay(end)}, so these numbers will keep rising until then.`
                  : "This Congress has ended, so these numbers are final."}
              </p>
            </div>
          </div>
          {congresses.length > 1 && (
            <nav className="pager" aria-label="Other Congresses">
              {congresses.map((c) =>
                c === congress ? (
                  <span key={c} className="btn btn--quiet" aria-current="page">
                    {ordinal(c)}
                  </span>
                ) : (
                  <Link key={c} className="btn btn--quiet" href={c === congresses[0] ? "/funnel" : `/funnel?congress=${c}`}>
                    {ordinal(c)}
                  </Link>
                ),
              )}
            </nav>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>Where bills stop</h2>
            <p className="lead">
              Of {number(total)} bills and joint resolutions introduced, {number(funnel.overall.reached[5])} became law. Most of
              the rest never left the committee they were sent to.
            </p>
          </div>
          <ol className="funnel">
            {STAGES.map((stage, i) => {
              const reached = funnel.overall.reached[i];
              const stopped = stoppedAt(funnel.overall, i);
              return (
                <li key={stage.key}>
                  <div className="funnel__step">
                    <h3>{stage.label}</h3>
                    <p className="meta">{stage.detail}</p>
                  </div>
                  <div className="funnel__bar" aria-hidden="true">
                    <span style={{ width: `${total ? (100 * reached) / total : 0}%` }} />
                  </div>
                  <p className="funnel__figure">
                    <strong>{number(reached)}</strong> <span className="label">{i === 0 ? "bills" : share(reached, total)}</span>
                    {i < STAGES.length - 1 && (
                      <span className="meta">
                        {number(stopped)} went no further{sitting ? " so far" : ""}
                      </span>
                    )}
                  </p>
                </li>
              );
            })}
          </ol>
          <p className="source meta">
            Counted from the actions recorded on each bill in <a href="https://www.govinfo.gov/bulkdata/BILLSTATUS">GovInfo&rsquo;s bill status data</a>.
            Resolutions that only express an opinion or set a chamber&rsquo;s own rules cannot become law and are left out.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container opens">
          <div className="head">
            <h2>By subject</h2>
            <p className="lead">
              Each bill is filed under one subject by the Congressional Research Service. Percentages are of the bills introduced
              on that subject.
            </p>
          </div>
          <StepBars first="Subject" groups={funnel.topics.map((t) => ({ ...t, name: t.key || "No subject assigned yet" }))} />
          <GroupTable
            first="Subject"
            groups={funnel.topics.map((t) => ({ ...t, name: t.key || "No subject assigned yet" }))}
          />
        </div>
      </section>

      <section className="section">
        <div className="container opens stack-gap">
          <div className="head">
            <h2>By committee</h2>
            <p className="lead">
              Bills sent to each committee. A bill sent to several committees is counted under each of them, and one that became
              law may have done so without that committee acting on it.
            </p>
          </div>
          {chambers.map(
            ({ chamber, groups }) =>
              groups.length > 0 && (
                <div key={chamber}>
                  <h3 className="side-head">{chamber} committees</h3>
                  <StepBars first="Committee" groups={groups} />
                  <GroupTable first="Committee" groups={groups} />
                </div>
              ),
          )}
        </div>
      </section>

      {all.length > 1 && (
        <section className="section section--wide">
          <div className="container opens">
            <div className="head">
              <h2>Congress by Congress</h2>
              <p className="lead">The same count for each Congress loaded here.</p>
            </div>
            <GroupTable
              first="Congress"
              groups={all.map((f) => ({
                key: String(f.congress),
                name: `${ordinal(f.congress)}${f.congress >= now ? ", still sitting" : ""}`,
                tally: f.overall,
              }))}
            />
          </div>
        </section>
      )}
    </>
  );
}
