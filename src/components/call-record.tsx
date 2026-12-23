import type { ReactNode } from "react";
import { MIN_SAMPLE, type CallSummary, type Share } from "@/lib/calls";
import { formatMoment } from "@/lib/format";

function Figure({ label, share, unit }: { label: string; share: Share; unit: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {share.percent === null ? <span className="reported__wait">Not enough reports yet</span> : `${share.percent}%`}
        <span className="reported__count label">
          {share.n} of {share.of} {unit}
        </span>
      </dd>
    </div>
  );
}

export interface ReportedReason {
  id: string;
  reason: string | null;
  reportedAt: Date | null;
  /** Who or what the account is about: the member on a vote's page, the vote on a member's page. */
  about: ReactNode;
}

/**
 * What visitors say happened when they called. It is set apart from the rest
 * of the page, which comes from the official record, and says so. Every
 * percentage has its count beside it and is held back until enough reports
 * stand behind it.
 */
export function CallRecord({ summary, reasons, whose, empty }: { summary: CallSummary; reasons: ReportedReason[]; whose: string; empty: string }) {
  return (
    <aside className="reported" aria-labelledby="reported-title">
      <p className="reported__tag label">Reported by visitors · not from the official record</p>
      <h2 id="reported-title">When people called {whose}</h2>
      <p className="reported__lead">
        These figures come from people who used this site to call and then said what happened. Nobody checks their accounts against
        the call, and the callers are not a sample of anyone. A percentage appears once {MIN_SAMPLE} reports stand behind it.
      </p>
      {summary.attempted === 0 ? (
        <p className="note">{empty}</p>
      ) : (
        <dl className="facts reported__facts">
          <div>
            <dt>Calls reported</dt>
            <dd>{summary.attempted}</dd>
          </div>
          <Figure label="A person answered" share={summary.answered} unit={summary.answered.of === 1 ? "call" : "calls"} />
          <Figure label="The office gave a position or reason" share={summary.gavePosition} unit={summary.gavePosition.of === 1 ? "answered call" : "answered calls"} />
          <div>
            <dt>The rest</dt>
            <dd className="plain">
              {summary.voicemail} voicemail, {summary.noAnswer} busy or no answer
              {summary.followUp > 0 && `, ${summary.followUp} told someone would follow up`}
            </dd>
          </div>
        </dl>
      )}
      {reasons.length > 0 && (
        <>
          <h3 className="reported__sub">What callers say they were told</h3>
          <ul className="reported__reasons">
            {reasons.map((r) => (
              <li key={r.id}>
                <blockquote>{r.reason}</blockquote>
                <p className="meta">
                  A caller’s account, {r.about}
                  {r.reportedAt && <>, reported {formatMoment(r.reportedAt)}</>}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
