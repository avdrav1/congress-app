import Link from "next/link";
import type { ProvisionHit } from "@/lib/queries";

/** Search results: each provision with the passage that matched, the words searched for marked. */
export function ProvisionHits({ hits, lawTitles }: { hits: ProvisionHit[]; lawTitles?: Record<string, string> }) {
  return (
    <ul className="rows">
      {hits.map((h) => (
        <li key={`${h.billId}-${h.seq}`}>
          <span className="rows__title">
            <Link href={`/omnibus/${h.billId}/${h.seq}`}>{h.heading}</Link>
            <span className="rows__gist">
              {h.snippet.split(/«|»/).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
            </span>
          </span>
          <span className="rows__fact label">
            {/* The law, when searching several, then the nearest grouping the provision sits under. */}
            {[lawTitles?.[h.billId], h.path[h.path.length - 1]].filter(Boolean).join(", ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
