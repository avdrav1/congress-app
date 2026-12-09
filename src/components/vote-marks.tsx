/** Small coloured marks for votes. Colour never stands alone: a word always sits beside it. */

export type Tone = "yes" | "no" | "other";

/** A federal position as a tone: yes, no, or anything else (present, not voting). */
export function toneOfCast(cast: string): Tone {
  if (cast === "YEA" || cast === "yes") return "yes";
  if (cast === "NAY" || cast === "no") return "no";
  return "other";
}

/** A square beside a vote's word, so a column of votes can be read at a glance. */
export function CastMark({ tone }: { tone: Tone }) {
  return <span className={`mark mark--${tone}`} aria-hidden="true" />;
}

/**
 * One roll call's split as a thin bar: yes, then no, then everyone else. It
 * sits beside the figures, which carry the numbers; hovering names each part.
 */
export function SplitBar({ yes, no, other }: { yes: number; no: number; other: number }) {
  const total = yes + no + other;
  if (!total) return null;
  const words = `${yes} yes, ${no} no${other ? `, ${other} neither` : ""}`;
  const parts = [
    { tone: "yes", n: yes },
    { tone: "no", n: no },
    { tone: "other", n: other },
  ].filter((p) => p.n > 0);
  return (
    <span className="votebar" role="img" aria-label={words} title={words}>
      {parts.map((p) => (
        <span key={p.tone} className={`votebar__part mark--${p.tone}`} style={{ flexGrow: p.n }} />
      ))}
    </span>
  );
}

/** Names the three colours once for a whole table. */
export function SplitLegend({ other = "Neither" }: { other?: string }) {
  return (
    <p className="legend label">
      <span>
        <CastMark tone="yes" /> Yes
      </span>
      <span>
        <CastMark tone="no" /> No
      </span>
      <span>
        <CastMark tone="other" /> {other}
      </span>
    </p>
  );
}
