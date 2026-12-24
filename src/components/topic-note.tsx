import { formatDay } from "@/lib/format";
import { SORTED_ENOUGH, type Coverage } from "@/lib/state-topics";

const number = (n: number) => n.toLocaleString("en-US");

/** Says where the topics come from and how much of the record they cover. Shown wherever topic figures are. */
export function TopicNote({ coverage, asOf }: { coverage: Coverage; asOf?: Date | null }) {
  const waiting = coverage.waiting.length;
  return (
    <p className="source meta">
      <strong>The topics are not from the official record.</strong> An AI model sorted each bill into one topic from its title alone, so some
      are in the wrong place, and a bill that covers several subjects is counted under one.{" "}
      {`Covers ${number(coverage.sorted)} of the ${number(coverage.bills)} bills, proposed bills and constitutional amendments in sessions the legislatures list as current${asOf ? `, as of ${formatDay(asOf)}` : ""}; resolutions are left out. `}
      {waiting > 0 &&
        `${waiting} ${waiting === 1 ? "legislature is" : "legislatures are"} left out until at least ${Math.round(SORTED_ENOUGH * 100)}% of ${waiting === 1 ? "its" : "their"} bills are sorted. `}
      Bill records collected by <a href="https://open.pluralpolicy.com/">Open States</a>.
    </p>
  );
}
