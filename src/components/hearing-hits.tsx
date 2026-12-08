import Link from "next/link";
import { formatDay } from "@/lib/format";
import type { HearingHit } from "@/lib/queries";

/** Search results from hearing transcripts: who spoke, the passage that matched, and the hearing it is from. */
export function HearingHits({ hits, withinHearing }: { hits: HearingHit[]; withinHearing?: boolean }) {
  return (
    <ul className="rows">
      {hits.map((h) => (
        <li key={`${h.hearingId}-${h.seq}`}>
          <span className="rows__title">
            <Link href={`/hearings/${h.hearingId}?at=${h.seq}`}>{h.memberName ?? h.speaker}</Link>
            <span className="rows__gist">
              {h.snippet.split(/«|»/).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
            </span>
          </span>
          <span className="rows__fact label">
            {withinHearing ? (h.memberName ? `Printed as ${h.speaker}` : "Not a member of Congress, or not identified") : h.title}
          </span>
          <span className="rows__when meta">
            {withinHearing ? "" : [formatDay(h.heldDate), h.committeeName?.replace(/^Committee on /, "")].filter(Boolean).join(", ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
