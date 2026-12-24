import { dollars, type Strip, type TimelineMonth } from "@/lib/money";

const number = (n: number) => n.toLocaleString("en-US");
const INITIALS = "JFMAMJJASOND";

/**
 * The month-by-month calendar drawn as strips of bars, one strip per kind of
 * record and every strip on the same months, so what happened when can be read
 * down the page. Each strip is scaled to its own tallest bar. The table under
 * it carries every figure; the drawing is hidden from screen readers for that reason.
 */
export function MoneyStrips({ timeline, strips }: { timeline: TimelineMonth[]; strips: Strip[] }) {
  if (timeline.length < 2 || !strips.some((s) => s.peak > 0)) return null;
  const columns = { gridTemplateColumns: `repeat(${timeline.length}, minmax(0, 1fr))` };
  const show = (s: Strip, value: number) => (s.key === "given" ? dollars(value) : number(value));
  const years: { year: number; span: number }[] = [];
  for (const t of timeline) {
    const last = years[years.length - 1];
    if (last?.year === t.year) last.span++;
    else years.push({ year: t.year, span: 1 });
  }
  return (
    <figure className="strips">
      <div aria-hidden="true">
        {strips.map((s) => {
          let at = 0;
          return (
            <div className="strips__row" key={s.key}>
              <p className="strips__label label">
                {s.label}
                <span className="meta">{s.peakWhen ? `most: ${show(s, s.peak)}, ${s.peakWhen}` : s.cells.every((c) => c.value === null) ? "not loaded" : "none"}</span>
              </p>
              <div className="strips__bars" style={columns}>
                {s.cells.map((c) => {
                  const opensYear = at > 0 && timeline[at].month === 1;
                  at += c.span;
                  return (
                    <span
                      key={c.when}
                      className={`strips__cell${c.value === null ? " strips__cell--none" : ""}${opensYear ? " strips__cell--year" : ""}`}
                      style={{ gridColumn: `span ${c.span}` }}
                      title={`${c.when}: ${c.value === null ? "not loaded" : show(s, c.value)}`}
                    >
                      {c.value !== null && c.value > 0 && <span style={{ height: `${Math.max(4, 100 * c.height)}%` }} />}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div className="strips__axis meta" style={columns}>
          {timeline.map((t, i) => (
            <span key={t.key} className={i > 0 && t.month === 1 ? "strips__cell--year" : undefined}>
              {INITIALS[t.month - 1]}
            </span>
          ))}
        </div>
        <div className="strips__axis strips__years label" style={columns}>
          {years.map((y) => (
            <span key={y.year} style={{ gridColumn: `span ${y.span}` }}>
              {y.span >= 3 ? y.year : ""}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="meta">
        Each strip has its own scale, set by its tallest bar, so heights can be compared along a strip but not between strips. The strips
        share only their dates.{strips.some((s) => s.cells.some((c) => c.value === null)) ? " Hatching marks months whose lobbying reports are not loaded." : ""} The
        table below gives every figure.
      </figcaption>
    </figure>
  );
}
