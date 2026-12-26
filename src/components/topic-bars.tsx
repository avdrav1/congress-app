import Link from "next/link";

export interface TopicBar {
  key: string;
  name: string;
  href?: string;
  /** All on the scale's own measure (counts, or shares of one total). Each is at most the one before. */
  filed: number;
  passed: number;
  law: number;
  /** A point on the same scale to compare the bar with, such as the middle state's share. */
  mark?: number | null;
  /** The figures beside the bar, and the whole row said in words. */
  fig: string;
  says: string;
}

/**
 * Bills by topic as bars on one scale: how many were filed, and inside that
 * bar how many passed a chamber and how many became law. One hue, pale to
 * dark. A row can carry a tick to compare its bar with. The table under the
 * chart has the figures, and each bar says its own in words.
 */
export function TopicBars({ rows, end, axis, ticks, mark, only, label }: { rows: TopicBar[]; end: number; axis: string; ticks: [string, string, string]; mark?: string; /** The one thing the bars measure, when they are not split into filed, passed and law. */ only?: string; label: string }) {
  if (!rows.some((r) => r.filed > 0)) return null;
  const at = (v: number) => `${Math.min(100, (100 * v) / end)}%`;
  return (
    <figure className="stepbars">
      <figcaption className="label">
        <ul className="map__key">
          <li>
            <span className="map__swatch stepbars__s--committee" aria-hidden="true" />
            {only ?? "filed"}
          </li>
          {!only && (
            <>
              <li>
                <span className="map__swatch stepbars__s--chamber" aria-hidden="true" />
                passed a chamber
              </li>
              <li>
                <span className="map__swatch stepbars__s--law" aria-hidden="true" />
                became law
              </li>
            </>
          )}
          {mark && (
            <li>
              <span className="stepbars__markkey" aria-hidden="true" />
              {mark}
            </li>
          )}
        </ul>
      </figcaption>
      <ol className="stepbars__rows" aria-label={label}>
        <li className="stepbars__axis meta" aria-hidden="true">
          <span className="stepbars__name">{axis}</span>
          <span className="stepbars__scale">
            {ticks.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </span>
        </li>
        {rows.map((r) => (
          <li key={r.key}>
            <span className="stepbars__name">{r.href ? <Link href={r.href}>{r.name}</Link> : r.name}</span>
            <span className="stepbars__track" role="img" aria-label={r.says}>
              <span className="stepbars__s stepbars__s--committee" style={{ width: at(r.filed) }} />
              {r.passed > 0 && <span className="stepbars__s stepbars__s--chamber" style={{ width: at(r.passed) }} />}
              {r.law > 0 && <span className="stepbars__s stepbars__s--law" style={{ width: at(r.law) }} />}
              {r.mark != null && <span className="stepbars__mark" style={{ left: at(r.mark) }} />}
            </span>
            <span className="stepbars__fig meta">{r.fig}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
