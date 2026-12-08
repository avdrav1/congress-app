/**
 * The Federal Election Commission's bulk files: one record per line, fields
 * separated by "|", no header row. Column positions are from the FEC's file
 * descriptions at https://www.fec.gov/data/browse-data/?tab=bulk-data.
 */

export interface FecCommitteeRow {
  id: string;
  name: string;
  type: string | null;
  designation: string | null;
  orgType: string | null;
  connectedOrg: string | null;
}

export interface FecContributionRow {
  id: bigint;
  committeeId: string;
  candidateId: string;
  date: Date;
  amount: number;
  inKind: boolean;
}

export interface FecTotalsRow {
  candidateId: string;
  receipts: number;
  fromIndividuals: number;
  fromCommittees: number;
  fromParty: number;
  fromCandidate: number;
  coverageEnd: Date | null;
}

const rows = (text: string) => text.split("\n").filter((l) => l.trim()).map((l) => l.replace(/\r$/, "").split("|"));
const orNull = (v: string | undefined) => v?.trim() || null;
const dollars = (v: string | undefined) => Math.round(Number(v) || 0);

/** "06232025" (month, day, year) as a date-only value. */
export function fecDate(value: string | undefined): Date | null {
  const m = /^(\d{2})\/?(\d{2})\/?(\d{4})$/.exec(value?.trim() ?? "");
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2])));
  return d.getUTCMonth() === Number(m[1]) - 1 ? d : null;
}

/** The committee master file (cm.txt). */
export function parseFecCommittees(text: string): FecCommitteeRow[] {
  return rows(text)
    .filter((r) => /^C\d{8}$/.test(r[0]))
    .map((r) => ({
      id: r[0],
      name: r[1]?.trim() || r[0],
      designation: orNull(r[8]),
      type: orNull(r[9]),
      orgType: orNull(r[12]),
      connectedOrg: orNull(r[13]),
    }));
}

/**
 * Contributions from committees to candidates (itpas2.txt). Only direct
 * contributions are kept, in money (24K) or in kind (24Z). Spending a group
 * did on its own for or against a candidate never reached the campaign, and
 * memo lines repeat money counted elsewhere.
 */
export function parseFecContributions(text: string): FecContributionRow[] {
  const out: FecContributionRow[] = [];
  for (const r of rows(text)) {
    if (r[5] !== "24K" && r[5] !== "24Z") continue;
    if (r[19]?.trim().toUpperCase() === "X") continue;
    const date = fecDate(r[13]);
    if (!date || !r[16]?.trim() || !/^\d+$/.test(r[21]?.trim() ?? "")) continue;
    out.push({
      id: BigInt(r[21].trim()),
      committeeId: r[0],
      candidateId: r[16].trim(),
      date,
      amount: dollars(r[14]),
      inKind: r[5] === "24Z",
    });
  }
  return out;
}

/** The all-candidates summary (weball). */
export function parseFecTotals(text: string): FecTotalsRow[] {
  return rows(text)
    .filter((r) => r.length >= 28)
    .map((r) => ({
      candidateId: r[0],
      receipts: dollars(r[5]),
      fromCandidate: dollars(r[11]),
      fromIndividuals: dollars(r[17]),
      fromCommittees: dollars(r[25]),
      fromParty: dollars(r[26]),
      coverageEnd: fecDate(r[27]),
    }));
}
