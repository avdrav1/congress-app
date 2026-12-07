import Link from "next/link";
import { billLabel, formatDay } from "@/lib/format";

export interface BillRow {
  id: string;
  type: string;
  number: number;
  title: string;
  /** A short fact shown after the bill number, such as "Passed the House". */
  fact?: string | null;
  when?: Date | null;
}

/** Bills as rows: title on the left, number and one fact beside it, a date at the right. */
export function BillRows({ bills, headlines = {} }: { bills: BillRow[]; headlines?: Record<string, string> }) {
  return (
    <ul className="rows">
      {bills.map((b) => (
        <li key={b.id}>
          <span className="rows__title">
            <Link href={`/bills/${b.id}`}>{b.title}</Link>
            {headlines[b.id] && <span className="rows__gist">{headlines[b.id]}</span>}
          </span>
          <span className="rows__fact label">
            {billLabel(b.type, b.number)}
            {b.fact ? `, ${b.fact}` : ""}
          </span>
          <time className="rows__when meta">{formatDay(b.when)}</time>
        </li>
      ))}
    </ul>
  );
}
