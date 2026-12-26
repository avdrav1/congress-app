import { TopicBars } from "@/components/topic-bars";
import { formatDay } from "@/lib/format";
import { CHANGE_WORDS, percentWords, pointsWords, roundEnd, topicInWords, type ChangeRow, type SessionSide, type StateChange } from "@/lib/state-topics";

const number = (n: number) => n.toLocaleString("en-US");

/** "2026 Regular Session (began Jan 14, 2026; 714 bills)" */
function described(s: SessionSide): string {
  return `${s.name} (began ${formatDay(s.start)}; ${number(s.sorted)} bills counted)`;
}

function listed(rows: ChangeRow[]): string {
  const parts = rows.map((r) => `${topicInWords(r.topic)} (${percentWords(r.beforeShare)} then, ${percentWords(r.nowShare)} now)`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
}

/**
 * One legislature's latest regular session beside the one before: the share
 * of its bills on each topic then and now. Bars are this session's shares with
 * a tick at the earlier share, the largest rise first; the table under them
 * has every figure.
 */
export function SessionChange({ place, change }: { place: string; change: StateChange }) {
  const { now, before, rows } = change;
  if (!change.ready) {
    const left = now.bills - now.sorted + (before.bills - before.sorted);
    return (
      <p className="note">
        {place}&rsquo;s {now.name} cannot be set beside its {before.name} yet: {number(left)} of their bills are still to be sorted into
        topics.
      </p>
    );
  }
  const up = rows.filter((r) => r.level > 0).slice(0, 3);
  const down = rows.filter((r) => r.level < 0).slice(-3).reverse();
  const end = roundEnd(Math.max(...rows.map((r) => Math.max(r.nowShare, r.beforeShare)), 0));
  return (
    <>
      <p className="gist">
        {up.length === 0 && down.length === 0
          ? `No topic takes a much larger or smaller share of ${place}’s bills than it did last session.`
          : [up.length ? `A larger share of ${place}’s bills is about ${listed(up)}` : "", down.length ? `${up.length ? "a" : "A"} smaller share is about ${listed(down)}` : ""]
              .filter(Boolean)
              .join("; ") + "."}
      </p>
      <TopicBars
        rows={rows.map((r) => ({
          key: r.topic.slug,
          name: r.topic.label,
          href: `/state/topics/${r.topic.slug}`,
          filed: r.nowShare,
          passed: 0,
          law: 0,
          mark: r.beforeShare,
          fig: `${percentWords(r.nowShare)}, ${pointsWords(r.points)}`,
          says: `${percentWords(r.nowShare)} of bills this session, ${percentWords(r.beforeShare)} last session: ${pointsWords(r.points)}`,
        }))}
        end={end}
        axis="Share of the session’s bills"
        ticks={["0%", percentWords(end / 2), percentWords(end)]}
        only="this session"
        mark="last session"
        label={`${place}'s bills by topic, this session beside the last`}
      />
      <div className="table-wrap">
        <table className="stack">
          <thead>
            <tr>
              <th scope="col">Topic</th>
              <th scope="col">Last session</th>
              <th scope="col">This session</th>
              <th scope="col">Change in share</th>
              <th scope="col">In words</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.topic.slug}>
                <th scope="row" className="what">
                  {r.topic.label}
                </th>
                <td className="figure" data-label="Last session">
                  {percentWords(r.beforeShare)} <span className="meta">({number(r.before)})</span>
                </td>
                <td className="figure" data-label="This session">
                  {percentWords(r.nowShare)} <span className="meta">({number(r.now)})</span>
                </td>
                <td className="figure" data-label="Change in share">
                  {pointsWords(r.points)}
                </td>
                <td data-label="In words">{CHANGE_WORDS[r.level]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="source meta">
        This session is the {described(now)}; last session is the {described(before)}. Special sessions are left out. Shares are compared,
        not counts, because sessions differ in length. A change counts as a larger or smaller share only when it comes to at least five bills and a quarter of the earlier share.
        {now.active ? " This session is still open, so its mix can change as more bills are filed." : ""} A short budget session set beside a
        full one will differ for that reason alone.
      </p>
    </>
  );
}
