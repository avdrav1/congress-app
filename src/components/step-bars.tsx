import { scaleEnd, share, stepShares, MIN_BILLS_TO_CHART, type Tally } from "@/lib/funnel";

const number = (n: number) => n.toLocaleString("en-US");
const percent = (p: number) => `${Math.round(p * 100)}%`;

/**
 * How far each group's bills got, drawn as three bars laid over one another on
 * a shared scale: the share that got past committee, the share that passed a
 * chamber, and the share that became law. One hue, pale to dark. The table
 * under the chart carries the counts, and each row says its figures in words.
 */
export function StepBars({ groups, first }: { groups: { key: string; name: string; tally: Tally }[]; first: string }) {
  const shares = groups.map((g) => stepShares(g.tally));
  const end = scaleEnd(shares);
  const width = (p: number) => `${Math.min(100, (100 * p) / end)}%`;
  if (!shares.some(Boolean)) return null;
  return (
    <figure className="stepbars">
      <figcaption className="label">
        <ul className="map__key">
          <li>
            <span className="map__swatch stepbars__s--committee" aria-hidden="true" />
            got past committee
          </li>
          <li>
            <span className="map__swatch stepbars__s--chamber" aria-hidden="true" />
            passed one chamber
          </li>
          <li>
            <span className="map__swatch stepbars__s--law" aria-hidden="true" />
            became law
          </li>
        </ul>
      </figcaption>
      <ol className="stepbars__rows" aria-label={`Share of bills that got past each step, by ${first.toLowerCase()}`}>
        <li className="stepbars__axis meta" aria-hidden="true">
          <span className="stepbars__name">Share of the bills introduced</span>
          <span className="stepbars__scale">
            <span>0%</span>
            <span>{percent(end / 2)}</span>
            <span>{percent(end)}</span>
          </span>
        </li>
        {groups.map((g, i) => {
          const s = shares[i];
          const total = g.tally.reached[0];
          return (
            <li key={g.key}>
              <span className="stepbars__name">{g.name}</span>
              {s ? (
                <span
                  className="stepbars__track"
                  role="img"
                  aria-label={`${share(g.tally.reached[1], total)} got past committee, ${share(g.tally.reached[2], total)} passed one chamber, ${share(g.tally.reached[5], total)} became law`}
                >
                  <span className="stepbars__s stepbars__s--committee" style={{ width: width(s.committee) }} />
                  <span className="stepbars__s stepbars__s--chamber" style={{ width: width(s.chamber) }} />
                  <span className="stepbars__s stepbars__s--law" style={{ width: width(s.law) }} />
                </span>
              ) : (
                <span className="stepbars__few meta">Fewer than {MIN_BILLS_TO_CHART} bills, too few to chart</span>
              )}
              <span className="stepbars__fig meta">
                {number(total)} introduced{s ? `, ${share(g.tally.reached[5], total)} became law` : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
