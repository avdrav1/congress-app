import map from "@/data/district-shapes.json";
import { districtLabel } from "@/lib/format";
import { roughDollars, shadeBreaks, shadeOf } from "@/lib/law-facts";

const shapes = map.shapes as Record<string, string>;

/**
 * Money awarded under a law, drawn by congressional district: the more a
 * district received, the darker it is. One hue, pale to dark. Hovering a
 * district names it and gives its figure; the table beside the map carries
 * the exact amounts, so nothing depends on colour alone.
 */
export function DistrictMap({ amounts, highlight }: { amounts: Record<string, number>; highlight?: string | null }) {
  const breaks = shadeBreaks(Object.values(amounts));
  const drawn = Object.keys(shapes);
  const label = (key: string) => {
    const [state, district] = key.split("-");
    return districtLabel(state, Number(district));
  };
  const tip = (key: string) => {
    const n = amounts[key];
    return `${label(key)}: ${n == null ? "nothing on record" : n <= 0 ? `${roughDollars(n)} (money taken back, or none)` : `${roughDollars(n)} awarded`}`;
  };
  // The reader's own district is drawn last so its outline sits on top.
  const order = highlight && shapes[highlight] ? [...drawn.filter((k) => k !== highlight), highlight] : drawn;
  const shaded = drawn.filter((k) => shadeOf(amounts[k], breaks) !== null).length;
  const ranges = [
    `under ${roughDollars(breaks[0] ?? 0)}`,
    ...breaks.slice(0, -1).map((b, i) => `${roughDollars(b)} to ${roughDollars(breaks[i + 1])}`),
    `${roughDollars(breaks[breaks.length - 1] ?? 0)} or more`,
  ];

  return (
    <figure className="map">
      <svg
        viewBox={`0 0 ${map.width} ${map.height}`}
        role="img"
        aria-label={`Map of the United States by congressional district, shaded by the money awarded under this law. ${shaded} of ${drawn.length} districts have awards. The table on this page lists the amounts.`}
      >
        {order.map((key) => {
          const shade = shadeOf(amounts[key], breaks);
          return (
            <path key={key} d={shapes[key]} className={`${shade === null ? "map__none" : `map__s${shade}`}${key === highlight ? " map__yours" : ""}`}>
              <title>{tip(key)}</title>
            </path>
          );
        })}
      </svg>
      <figcaption className="label">
        {breaks.length > 0 ? (
          <ul className="map__key">
            {ranges.map((r, i) => (
              <li key={r}>
                <span className={`map__swatch map__s${i}`} aria-hidden="true" />
                {r}
              </li>
            ))}
            <li>
              <span className="map__swatch map__none" aria-hidden="true" />
              nothing awarded
            </li>
            {highlight && shapes[highlight] && (
              <li>
                <span className="map__swatch map__yours" aria-hidden="true" />
                your district
              </li>
            )}
          </ul>
        ) : (
          <span>Every district with an award received the same amount, or none did.</span>
        )}
      </figcaption>
    </figure>
  );
}
