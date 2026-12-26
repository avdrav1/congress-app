import Link from "next/link";
import { pointsWords, type TopicShift } from "@/lib/state-topics";

/**
 * Each topic across the legislatures: in how many it takes a larger share of
 * the bills than last session, and in how many a smaller one. Bars run from a
 * centre line, smaller to the left and larger to the right, in the two hues
 * the grid uses for below and above. The longest bar fills its side, so the
 * lengths compare topics with each other; each row gives its counts in words.
 */
export function TopicShifts({ rows, compared }: { rows: TopicShift[]; compared: number }) {
  const most = Math.max(1, ...rows.map((r) => Math.max(r.up, r.down)));
  const at = (n: number) => `${(50 * n) / most}%`;
  return (
    <figure className="shifts">
      <figcaption className="label">
        <ul className="map__key">
          <li>
            <span className="map__swatch grid__l0" aria-hidden="true" />
            legislatures where its share fell
          </li>
          <li>
            <span className="map__swatch grid__l4" aria-hidden="true" />
            where it rose
          </li>
        </ul>
      </figcaption>
      <ol className="stepbars__rows" aria-label="Topics by the number of legislatures where their share of bills rose or fell since last session">
        {rows.map((r) => (
          <li key={r.topic.slug}>
            <span className="stepbars__name">
              <Link href={`/state/topics/${r.topic.slug}`}>{r.topic.label}</Link>
            </span>
            <span
              className="stepbars__track shifts__track"
              role="img"
              aria-label={`Rose in ${r.up} of ${compared} legislatures, fell in ${r.down}${r.middle !== null ? `; ${pointsWords(r.middle)} in the middle legislature` : ""}`}
            >
              {r.down > 0 && <span className="shifts__s grid__l0" style={{ right: "50%", width: at(r.down) }} />}
              {r.up > 0 && <span className="shifts__s grid__l4" style={{ left: "50%", width: at(r.up) }} />}
            </span>
            <span className="stepbars__fig meta">
              fell in {r.down}, rose in {r.up}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
