import Link from "next/link";
import type { ReactNode } from "react";
import { billLabel, castLabel, formatMoment, votePage } from "@/lib/format";
import { CastMark, SplitBar, SplitLegend, toneOfCast } from "./vote-marks";

export interface VoteRow {
  id: string;
  chamber: string;
  rollNumber: number;
  votedAt: Date;
  question: string;
  description: string | null;
  result: string;
  measureRef: string | null;
  yeas: number;
  nays: number;
  present?: number;
  notVoting?: number;
  sourceUrl: string;
  bill: { id: string; type: string; number: number; title: string } | null;
  positions?: { memberId: string; cast: string; rawCast: string }[];
}

const clip = (text: string, max = 56) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function About({ v }: { v: VoteRow }) {
  if (v.bill) {
    return (
      <span className="about">
        <Link href={`/bills/${v.bill.id}`}>
          {billLabel(v.bill.type, v.bill.number)}, {clip(v.bill.title)}
        </Link>
      </span>
    );
  }
  const text = v.description ?? v.measureRef;
  return text ? <span className="about">{clip(text)}</span> : null;
}

/**
 * Roll calls as a table. With `columns`, each named member gets a column with
 * their position; without, the table shows the result and the tally.
 */
export function VotesTable({
  votes,
  columns,
  hideMeasure,
  action,
}: {
  votes: VoteRow[];
  columns?: { id: string; label: string }[];
  /** Leave out the measure line, for a page that is already about that measure. */
  hideMeasure?: boolean;
  /** A last column with something to do about each roll call. */
  action?: { label: string; render: (v: VoteRow) => ReactNode };
}) {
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
            {action && <th scope="col">{action.label}</th>}
          </tr>
        </thead>
        <tbody>
          {votes.map((v) => (
            <tr key={v.id}>
              <td className="when">
                <time dateTime={v.votedAt.toISOString()}>{formatMoment(v.votedAt)}</time>
                <br />
                <a className="meta" href={votePage(v)}>
                  {v.chamber === "HOUSE" ? "House" : "Senate"} {v.rollNumber}
                </a>
              </td>
              <td className="what">
                <Link className="question" href={`/votes/${v.id}`}>
                  {v.question}
                </Link>
                {!hideMeasure && <About v={v} />}
              </td>
              {columns ? (
                columns.map((c) => {
                  const p = v.positions?.find((x) => x.memberId === c.id);
                  return (
                    <td className="cast" key={c.id} data-label={c.label}>
                      {p ? (
                        <>
                          <CastMark tone={toneOfCast(p.cast)} />
                          {castLabel(p.cast, p.rawCast)}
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
                    {v.result}
                  </td>
                  <td className="cast num" data-label="Yes and no">
                    {v.yeas} to {v.nays}
                    <SplitBar yes={v.yeas} no={v.nays} other={(v.present ?? 0) + (v.notVoting ?? 0)} />
                  </td>
                </>
              )}
              {action && <td className="act">{action.render(v)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!columns && votes.length > 0 && <SplitLegend other="Present or did not vote" />}
    </div>
  );
}
