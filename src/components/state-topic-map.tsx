import map from "@/data/state-shapes.json";
import { stateName } from "@/lib/format";
import { shadeBreaks, shadeOf } from "@/lib/law-facts";
import { percentWords, statePath, type StateRow } from "@/lib/state-topics";

const shapes = map.shapes as Record<string, string>;
/** Too small to see on the drawing, or not on it at all: shown as squares beside it. */
const BESIDE = ["DC", "PR", "GU", "VI", "AS", "MP"];
const number = (n: number) => n.toLocaleString("en-US");

/**
 * A topic's share of each legislature's bills, drawn by state: the larger the
 * share, the darker the state. One hue, pale to dark, with about the same
 * number of states in each shade. Hovering a state names it and gives its
 * figures, and choosing a counted state opens its page. The table under the
 * map carries the same figures and links, so nothing depends on colour alone
 * and the keyboard goes through the table, not the map.
 */
export function StateTopicMap({ rows, label, highlight }: { rows: StateRow[]; label: string; highlight?: string | null }) {
  const by = new Map(rows.map((r) => [r.state, r]));
  const share = (state: string) => by.get(state)?.share ?? null;
  const breaks = shadeBreaks(rows.map((r) => r.share ?? 0));
  const tone = (state: string) => {
    const shade = shadeOf(share(state), breaks);
    return `${shade === null ? "map__none" : `map__s${shade}`}${state === highlight ? " map__yours" : ""}`;
  };
  const tip = (state: string) => {
    const r = by.get(state);
    if (!r) return `${stateName(state)}: not counted yet`;
    if (r.share === null) return `${stateName(state)}: ${number(r.filed)} of ${number(r.all)} bills, too few to work out a share`;
    return `${stateName(state)}: ${number(r.filed)} of ${number(r.all)} bills, ${percentWords(r.share)}`;
  };
  const drawn = Object.keys(shapes);
  // The reader's own state is drawn last so its outline sits on top.
  const order = highlight && shapes[highlight] ? [...drawn.filter((s) => s !== highlight), highlight] : drawn;
  const beside = BESIDE.filter((s) => by.has(s));
  const shaded = rows.filter((r) => shadeOf(r.share, breaks) !== null).length;
  const ranges = breaks.length
    ? [`under ${percentWords(breaks[0])}`, ...breaks.slice(0, -1).map((b, i) => `${percentWords(b)} to ${percentWords(breaks[i + 1])}`), `${percentWords(breaks[breaks.length - 1])} or more`]
    : [];

  return (
    <figure className="map map--states">
      <svg
        viewBox={`0 0 ${map.width} ${map.height}`}
        role="img"
        aria-label={`Map of the United States by state, shaded by the share of each legislature's bills that are on ${label}. ${shaded} legislatures are shaded. The table on this page lists the figures.`}
      >
        {order.map((state) => {
          const shape = (
            <path key={state} d={shapes[state]} className={tone(state)}>
              <title>{tip(state)}</title>
            </path>
          );
          return by.has(state) ? (
            <a key={state} href={statePath(state)} tabIndex={-1} aria-hidden="true">
              {shape}
            </a>
          ) : (
            shape
          );
        })}
      </svg>
      {beside.length > 0 && (
        <ul className="map__beside label">
          {beside.map((state) => (
            <li key={state} title={tip(state)}>
              <span className={`map__swatch ${tone(state)}`} aria-hidden="true" />
              <a href={statePath(state)}>{stateName(state)}</a>
              <span className="meta">{share(state) !== null ? percentWords(share(state)!) : "too few bills"}</span>
            </li>
          ))}
        </ul>
      )}
      <figcaption className="label">
        {ranges.length > 0 ? (
          <ul className="map__key">
            {ranges.map((r, i) => (
              <li key={r}>
                <span className={`map__swatch map__s${i}`} aria-hidden="true" />
                {r}
              </li>
            ))}
            <li>
              <span className="map__swatch map__none" aria-hidden="true" />
              none, too few bills to say, or not counted yet
            </li>
            {highlight && by.has(highlight) && (
              <li>
                <span className="map__swatch map__yours" aria-hidden="true" />
                your state
              </li>
            )}
          </ul>
        ) : (
          <span>Every legislature has the same share, or none has any.</span>
        )}
      </figcaption>
    </figure>
  );
}
