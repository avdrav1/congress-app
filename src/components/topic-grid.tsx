import Link from "next/link";
import { stateName } from "@/lib/format";
import { LEVEL_WORDS, MIN_GAP_BILLS, MIN_STATE_BILLS, percentWords, statePath, timesWords, type Level, type TopicGrid as Grid } from "@/lib/state-topics";

const LEVELS: Level[] = [-2, -1, 0, 1, 2];
const tone = (level: Level | null) => (level === null ? "grid__none" : `grid__l${level + 2}`);
/** The strongest cells carry a sign as well as a colour. */
const sign = (level: Level | null) => (level === 2 ? "+" : level === -2 ? "\u2212" : "");
const number = (n: number) => n.toLocaleString("en-US");

/**
 * Every legislature against every topic: each cell says how the topic's share
 * of that state's bills sits beside the middle state's. Two hues either side
 * of a neutral middle, purple for less and green for more; neither is a party
 * colour. It is a real table: every cell holds its level in words for a screen
 * reader and its figures on hover, and each state's own page has the numbers.
 */
export function TopicGrid({ grid, highlight }: { grid: Grid; highlight?: string | null }) {
  if (!grid.states.length) return null;
  // By name, as a reader looks a state up: Alabama before Alaska, which their codes would turn round.
  const states = [...grid.states].sort((a, b) => stateName(a.state).localeCompare(stateName(b.state)));
  return (
    <figure className="grid">
      <figcaption className="label">
        <ul className="map__key">
          {LEVELS.map((l) => (
            <li key={l}>
              <span className={`map__swatch grid__swatch ${tone(l)}`} aria-hidden="true">
                {sign(l)}
              </span>
              {LEVEL_WORDS[l]}
            </li>
          ))}
          <li>
            <span className="map__swatch grid__none" aria-hidden="true" />
            too few bills to say
          </li>
        </ul>
      </figcaption>
      {/* No scrolling wrapper: the table always fits its column, and a wrapper would stop the headings from sticking to the top of the window. */}
      <div className="grid__wrap">
        <table className="grid__table">
          <caption className="grid__caption">Each legislature&rsquo;s share of bills on each topic, beside the middle state&rsquo;s share</caption>
          <thead>
            <tr>
              <th scope="col" className="grid__corner">
                Legislature
              </th>
              {grid.topics.map((t) => (
                <th key={t.slug} scope="col" className="grid__topic">
                  <Link href={`/state/topics/${t.slug}`}>{t.label}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {states.map((s) => (
              <tr key={s.state} className={s.state === highlight ? "grid__yours" : undefined}>
                <th scope="row">
                  <Link href={statePath(s.state)} title={`${stateName(s.state)}: ${number(s.all)} bills counted`}>
                    <span className="grid__name">{stateName(s.state)}</span>
                    <abbr className="grid__code" title={stateName(s.state)}>
                      {s.state}
                    </abbr>
                  </Link>
                </th>
                {s.cells.map((c, i) => {
                  const topic = grid.topics[i].label;
                  const words = c.level === null ? "too few bills to say" : c.level === 0 ? LEVEL_WORDS[0] : timesWords(c.times!);
                  const tip = `${stateName(s.state)}, ${topic}: ${number(c.filed)} of ${number(s.all)} bills${c.share !== null ? `, ${percentWords(c.share)}` : ""}; ${words}`;
                  return (
                    <td key={grid.topics[i].slug} className={tone(c.level)} title={tip}>
                      <span aria-hidden="true">{sign(c.level)}</span>
                      <span className="grid__words">{words}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="source meta">
        Each square sets the topic&rsquo;s share of that legislature&rsquo;s bills beside the share in the middle state. A difference of fewer than{" "}
        {MIN_GAP_BILLS} bills is shown as the usual share, and a legislature with fewer than {MIN_STATE_BILLS} bills counted gets no squares. A short
        or special session can put a legislature far from the usual on every topic.
      </p>
    </figure>
  );
}
