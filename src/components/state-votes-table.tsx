import Link from "next/link";
import { formatDay } from "@/lib/format";
import { stateCastLabel } from "@/lib/state-facts";
import { CastMark, SplitBar, SplitLegend, toneOfCast } from "./vote-marks";

export interface StateVoteRow {
  id: string;
  chamber: string | null;
  votedAt: Date;
  motion: string;
  passed: boolean;
  yes: number;
  no: number;
  other: number;
  bill: { id: string; identifier: string; title: string } | null;
  positions?: { legislatorId: string | null; cast: string }[];
}

const clip = (text: string, max = 56) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * State roll calls as a table. With `columns`, each named legislator gets a
 * column with their vote; without, the table shows the result and the tally.
 */
export function StateVotesTable({
  votes,
  columns,
  chamberNames,
  hideMeasure,
}: {
  votes: StateVoteRow[];
  columns?: { id: string; label: string }[];
  /** What to call each chamber here, e.g. { upper: "Senate", lower: "House" }. */
  chamberNames: { upper: string; lower: string };
  hideMeasure?: boolean;
}) {
  const where = (chamber: string | null) => (chamber === "upper" ? chamberNames.upper : chamber === "lower" ? chamberNames.lower : "");
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Vote</th>
            {columns ? (
              columns.map((c) => (
                <th scope="col" key={c.id}>
                  {c.label}
                </th>
              ))
            ) : (
              <>
                <th scope="col">Result</th>
                <th scope="col">Yes and no</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {votes.map((v) => (
            <tr key={v.id}>
              <td className="when">
                <time dateTime={v.votedAt.toISOString()}>{formatDay(v.votedAt)}</time>
                <br />
                <span className="meta">{where(v.chamber)}</span>
              </td>
              <td className="what">
                <span className="question">{clip(v.motion, 120)}</span>
                {!hideMeasure && v.bill && (
                  <span className="about">
                    <Link href={`/state/bills/${v.bill.id}`}>
                      {v.bill.identifier}, {clip(v.bill.title)}
                    </Link>
                  </span>
                )}
              </td>
              {columns ? (
                columns.map((c) => {
                  const p = v.positions?.find((x) => x.legislatorId === c.id);
                  return (
                    <td className="cast" key={c.id} data-label={c.label}>
                      {p ? (
                        <>
                          <CastMark tone={toneOfCast(p.cast)} />
                          {stateCastLabel(p.cast)}
                        </>
                      ) : (
                        <span className="meta">Not in this chamber</span>
                      )}
                    </td>
                  );
                })
              ) : (
                <>
                  <td className="result" data-label="Result">
                    {v.passed ? "Passed" : "Failed"}
                  </td>
                  <td className="cast num" data-label="Yes and no">
                    {v.yes} to {v.no}
                    <SplitBar yes={v.yes} no={v.no} other={v.other} />
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!columns && votes.length > 0 && <SplitLegend other="Neither: absent, excused or abstained" />}
    </div>
  );
}
