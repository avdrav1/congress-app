import type { ReactNode } from "react";
import { castLabel, formatDay, formatMoment, votePage } from "@/lib/format";

export interface SaidRemark {
  id: string;
  date: Date;
  section: string;
  citation: string | null;
  url: string;
  excerpt: string;
  words: number;
}

export interface SaidVote {
  cast: string;
  rawCast: string;
  vote: { id: string; chamber: string; rollNumber: number; votedAt: Date; question: string; sourceUrl: string };
}

const WHERE: Record<string, string> = {
  HOUSE: "on the House floor",
  SENATE: "on the Senate floor",
  EXTENSIONS: "in a statement printed in the Record",
};
const SHOWN_REMARKS = 2;
const SHOWN_VOTES = 6;

/**
 * One member's words on one bill, with their votes on that bill beside them.
 * The two are set next to each other and nothing more: the page does not say
 * whether they agree.
 */
export function Said({ heading, remarks, votes, noVotes }: { heading: ReactNode; remarks: SaidRemark[]; votes: SaidVote[]; noVotes: string }) {
  return (
    <li className="said">
      <div className="said__words">
        <h3>{heading}</h3>
        {remarks.slice(0, SHOWN_REMARKS).map((r) => (
          <figure key={r.id}>
            <blockquote>{r.excerpt}</blockquote>
            <figcaption className="meta">
              {formatDay(r.date)}, {WHERE[r.section] ?? "in the Congressional Record"}. From remarks of {r.words.toLocaleString("en-US")} words.{" "}
              <a href={r.url}>Read them in full in the Congressional Record</a>
              {r.citation ? ` (${r.citation})` : ""}.
            </figcaption>
          </figure>
        ))}
        {remarks.length > SHOWN_REMARKS && (
          <p className="meta">
            They spoke on this bill {remarks.length - SHOWN_REMARKS === 1 ? "one more time" : `${remarks.length - SHOWN_REMARKS} more times`}:{" "}
            {remarks.slice(SHOWN_REMARKS, SHOWN_REMARKS + 6).map((r, i) => (
              <span key={r.id}>
                {i > 0 && ", "}
                <a href={r.url}>{formatDay(r.date)}</a>
              </span>
            ))}
            {remarks.length > SHOWN_REMARKS + 6 ? ", and earlier." : "."}
          </p>
        )}
      </div>
      <div className="said__votes">
        <h4 className="label">How they voted on this bill</h4>
        {votes.length ? (
          <ul>
            {votes.slice(0, SHOWN_VOTES).map((v) => (
              <li key={v.vote.id}>
                <strong>{castLabel(v.cast, v.rawCast)}</strong>
                <span>{v.vote.question}</span>
                <span className="meta">
                  {formatMoment(v.vote.votedAt)},{" "}
                  <a href={votePage(v.vote)}>
                    {v.vote.chamber === "HOUSE" ? "House" : "Senate"} roll call {v.vote.rollNumber}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="meta">{noVotes}</p>
        )}
        {votes.length > SHOWN_VOTES && <p className="meta">And {votes.length - SHOWN_VOTES} earlier roll calls on this bill.</p>}
      </div>
    </li>
  );
}
