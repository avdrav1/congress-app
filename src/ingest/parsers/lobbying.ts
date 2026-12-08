/**
 * Quarterly lobbying reports from lda.gov, the disclosure site run by the
 * Senate and the House under the Lobbying Disclosure Act.
 */

export interface BillRef {
  type: string;
  number: number;
}

const RES = "(?:Res|RES)\\.?";
const CON = "(?:Con|CON)\\.?";
const BILL_REF = new RegExp(
  `(?<![A-Za-z.])(H\\.?\\s?J\\.?\\s?${RES}|S\\.?\\s?J\\.?\\s?${RES}|H\\.?\\s?${CON}\\s?${RES}|S\\.?\\s?${CON}\\s?${RES}|H\\.?\\s?${RES}|S\\.?\\s?${RES}|H\\.?\\s?R\\.?|S\\.?)\\s?(\\d{1,5})(?!\\d|,\\d{3})`,
  "g",
);

/**
 * Bill numbers written in a report's description of what was lobbied on:
 * "H.R. 1234", "HR1234", "S. 12", "H.J.Res. 5". Each bill is listed once.
 */
export function billMentions(text: string | null | undefined): BillRef[] {
  const seen = new Map<string, BillRef>();
  for (const m of (text ?? "").matchAll(BILL_REF)) {
    const type = m[1].replace(/[^A-Za-z]/g, "").toLowerCase();
    const number = Number(m[2]);
    if (number > 0) seen.set(`${type}-${number}`, { type, number });
  }
  return [...seen.values()];
}

export interface LobbyingReport {
  id: string;
  year: number;
  quarter: number;
  client: string;
  registrant: string;
  amount: number | null;
  postedAt: Date;
  url: string;
  mentions: BillRef[];
}

const QUARTERS: Record<string, number> = { first_quarter: 1, second_quarter: 2, third_quarter: 3, fourth_quarter: 4 };

interface RawFiling {
  filing_uuid?: string;
  filing_year?: number;
  filing_period?: string;
  filing_document_url?: string;
  income?: string | null;
  expenses?: string | null;
  dt_posted?: string;
  registrant?: { name?: string } | null;
  client?: { name?: string } | null;
  lobbying_activities?: { description?: string | null }[] | null;
}

/** One page of the filings list: the reports on it, and whether another page follows. */
export function parseLobbyingPage(json: string): { reports: LobbyingReport[]; more: boolean } {
  const page = JSON.parse(json) as { next?: string | null; results?: RawFiling[] };
  const reports: LobbyingReport[] = [];
  for (const f of page.results ?? []) {
    const quarter = QUARTERS[f.filing_period ?? ""];
    const postedAt = new Date(f.dt_posted ?? "");
    if (!f.filing_uuid || !f.filing_year || !quarter || Number.isNaN(postedAt.getTime())) continue;
    const amount = Number(f.income ?? f.expenses);
    reports.push({
      id: f.filing_uuid,
      year: f.filing_year,
      quarter,
      client: f.client?.name?.trim() || "Not named",
      registrant: f.registrant?.name?.trim() || "Not named",
      amount: (f.income ?? f.expenses) != null && Number.isFinite(amount) ? Math.round(amount) : null,
      postedAt,
      url: f.filing_document_url || `https://lda.gov/filings/public/filing/${f.filing_uuid}/print/`,
      mentions: billMentions((f.lobbying_activities ?? []).map((a) => a.description ?? "").join("\n")),
    });
  }
  return { reports, more: Boolean(page.next) };
}
