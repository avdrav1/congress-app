import { formatDay } from "@/lib/format";

export interface Step {
  label: string;
  done: boolean;
  date?: Date | null;
}

/** How far a bill got, as a row of steps: reached ones filled, the rest outlined. */
export function Steps({ steps }: { steps: Step[] }) {
  const last = steps.reduce((at, s, i) => (s.done ? i : at), -1);
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={s.label} className={s.done ? (i === last ? "is-done is-latest" : "is-done") : undefined}>
          <span className="steps__dot" aria-hidden="true" />
          <span className="steps__label">
            {s.label}
            <span className="visually-hidden">{s.done ? " (reached)" : " (not reached)"}</span>
          </span>
          {s.done && s.date && <time className="meta">{formatDay(s.date)}</time>}
        </li>
      ))}
    </ol>
  );
}
