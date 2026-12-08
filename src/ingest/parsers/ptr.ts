/**
 * Periodic transaction reports from the Clerk of the House: the yearly index
 * of filings, and the text of a report that was filed electronically.
 */
import { fecDate } from "./fec";

export interface FdIndexRow {
  docId: string;
  last: string;
  first: string;
  /** "P" for a periodic transaction report. */
  filingType: string;
  state: string | null;
  district: number | null;
  filedDate: Date | null;
}

const field = (block: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(block)?.[1].trim() ?? "";

/** The Clerk's yearly index (e.g. 2026FD.xml): one entry per document filed. */
export function parseFdIndex(xml: string): FdIndexRow[] {
  const out: FdIndexRow[] = [];
  for (const m of xml.matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
    const seat = /^([A-Z]{2})(\d{2})$/.exec(field(m[1], "StateDst"));
    const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(field(m[1], "FilingDate"));
    const docId = field(m[1], "DocID");
    if (!docId) continue;
    out.push({
      docId,
      last: field(m[1], "Last"),
      first: field(m[1], "First"),
      filingType: field(m[1], "FilingType"),
      state: seat ? seat[1] : null,
      district: seat ? Number(seat[2]) : null,
      filedDate: date ? fecDate(`${date[1].padStart(2, "0")}${date[2].padStart(2, "0")}${date[3]}`) : null,
    });
  }
  return out;
}

/** Electronic filings have eight-digit ids starting with 2; the rest are scans of paper. */
export const isElectronic = (docId: string) => /^2\d{7}$/.test(docId);

export interface Trade {
  owner: string | null;
  asset: string;
  ticker: string | null;
  assetType: string | null;
  kind: "P" | "S" | "E";
  partial: boolean;
  tradeDate: Date;
  notifiedDate: Date | null;
  amountLow: number;
  amountHigh: number | null;
}

const ROW = /^\s*(?:(SP|JT|DC)\s+)?(\S.*?)\s+(P|S|E)(\s\(partial\))?\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+(\S.*)$/;
/** The lines under a transaction: "Filing Status: New", "Description: …", printed in spaced small capitals. */
const DETAIL = /^\s*[A-Z](?:\s+[A-Z])*\s*:/;
const money = (s: string) => Number(s.replace(/,/g, ""));

/**
 * Reads the transactions out of a report's text, as produced by
 * `pdftotext -layout`. Each transaction starts on a line holding its two dates;
 * a long asset name or amount range runs on to the lines below.
 */
export function parsePtrText(text: string): Trade[] {
  const trades: Trade[] = [];
  /** `needs` says which end of the amount is still to come on a later line. */
  let open: (Trade & { needs: "low" | "high" | null }) | null = null;
  const close = () => {
    if (!open) return;
    const { needs, ...trade } = open;
    open = null;
    // An amount that never arrived means the row was not a transaction after all.
    if (needs === "low") return;
    trade.asset = trade.asset.replace(/\s+/g, " ").trim();
    trade.ticker = /\(([A-Z][A-Z0-9.$]{0,7})\)/.exec(trade.asset)?.[1] ?? null;
    trade.assetType = /\[([A-Z]{2})\]/.exec(trade.asset)?.[1] ?? null;
    trade.asset = trade.asset.replace(/\s*\[[A-Z]{2}\]/, "").trim();
    trades.push(trade);
  };

  for (const line of text.split("\n")) {
    const m = ROW.exec(line);
    if (m) {
      close();
      const tradeDate = fecDate(m[5]);
      if (!tradeDate) continue;
      // The amount is a range ("$1,001 - $15,000"), an open one ("Over $50,000,000") or one exact figure.
      const sums = (m[7].match(/\$[\d,]+/g) ?? []).map((v) => money(v.slice(1)));
      const over = /\bOver\b/i.test(m[7]);
      const dash = /\$[\d,.]+\s*-/.test(m[7]);
      open = {
        owner: m[1] ?? null,
        asset: m[2],
        ticker: null,
        assetType: null,
        kind: m[3] as Trade["kind"],
        partial: Boolean(m[4]),
        tradeDate,
        notifiedDate: fecDate(m[6]),
        amountLow: sums[0] ?? 0,
        amountHigh: sums.length > 1 ? sums[1] : over || dash || !sums.length ? null : sums[0],
        needs: !sums.length ? "low" : sums.length === 1 && dash ? "high" : null,
      };
      if (over && !sums.length) open.needs = "low";
      continue;
    }
    if (!open) continue;
    if (DETAIL.test(line) || /^\s*\*/.test(line) || /Filing ID #/.test(line)) {
      close();
      continue;
    }
    if (!line.trim()) continue;
    // A continuation: more of the asset's name on the left, the top of the amount range on the right.
    let rest = line;
    const sum = /\$([\d,]+)\s*$/.exec(rest);
    if (sum && open.needs) {
      if (open.needs === "low") open.amountLow = money(sum[1]);
      else open.amountHigh = money(sum[1]);
      open.needs = null;
      rest = rest.slice(0, sum.index);
    }
    // Column headings repeated at the top of a page are not part of any asset.
    if (/^\s*(ID\s+Owner|Type\s+Date|\$200\?)/.test(rest)) continue;
    rest = rest.replace(/^\s*(SP|JT|DC)\s{2,}/, "").trim();
    if (rest) open.asset += ` ${rest}`;
  }
  close();
  return trades;
}
