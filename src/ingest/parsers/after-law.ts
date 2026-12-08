/**
 * What happens after a bill becomes law: rules in the Federal Register that
 * cite it, and spending the Treasury tracks under it. Pure functions.
 */
import { FIPS_TO_STATE } from "../../lib/states";

export interface RuleDoc {
  id: string;
  /** "Rule" or "Proposed Rule". */
  type: string;
  title: string;
  abstract: string | null;
  agencies: string[];
  publishedAt: Date;
  url: string;
}

/** The search words that find a law cited by number, in the three ways agencies write it. */
export function lawCitationQuery(lawNumber: string): string {
  return `"Public Law ${lawNumber}" | "Pub. L. ${lawNumber}" | "P.L. ${lawNumber}"`;
}

/** One page of a Federal Register search. */
export function parseRulesPage(json: string): { rules: RuleDoc[]; nextUrl: string | null } {
  const page = JSON.parse(json) as {
    next_page_url?: string | null;
    results?: {
      document_number?: string; type?: string; title?: string; abstract?: string | null; publication_date?: string; html_url?: string;
      agencies?: { name?: string; raw_name?: string }[];
    }[];
  };
  const rules: RuleDoc[] = [];
  for (const r of page.results ?? []) {
    if (!r.document_number || !r.title || !r.html_url || !/^\d{4}-\d{2}-\d{2}$/.test(r.publication_date ?? "")) continue;
    if (r.type !== "Rule" && r.type !== "Proposed Rule") continue;
    rules.push({
      id: r.document_number,
      type: r.type,
      title: r.title.replace(/\s+/g, " ").trim(),
      abstract: r.abstract?.replace(/\s+/g, " ").trim() || null,
      agencies: [...new Set((r.agencies ?? []).map((a) => (a.name ?? a.raw_name ?? "").trim()).filter(Boolean))],
      publishedAt: new Date(`${r.publication_date}T00:00:00Z`),
      url: r.html_url,
    });
  }
  return { rules, nextUrl: page.next_page_url ?? null };
}

/**
 * The Treasury's tracking codes by law: "119-75" to ["AAN", "AAO"]. A code
 * that covers several laws at once cannot say which law the money came under,
 * so it is left out.
 */
export function parseTrackingCodes(json: string): Map<string, string[]> {
  const body = JSON.parse(json) as { codes?: { code?: string; public_law?: string | null }[] };
  const byLaw = new Map<string, string[]>();
  for (const c of body.codes ?? []) {
    const laws = [...new Set([...(c.public_law ?? "").matchAll(/P\.L\. (\d+-\d+)/g)].map((m) => m[1]))];
    if (!c.code || laws.length !== 1) continue;
    byLaw.set(laws[0], [...(byLaw.get(laws[0]) ?? []), c.code]);
  }
  return byLaw;
}

export interface DistrictSpending {
  state: string | null;
  district: number | null;
  obligated: bigint;
  outlays: bigint;
}

/**
 * Spending by congressional district from USAspending. A district comes as
 * the state's census code and a number: "5401" is West Virginia's 1st, "00" is
 * an at-large seat, "98" a delegate's, and "90" money spread over several
 * districts in a state.
 */
export function parseDistrictSpending(json: string): DistrictSpending[] {
  const body = JSON.parse(json) as { results?: { shape_code?: string | null; aggregated_amount?: number | null; total_outlays?: number | null }[] };
  const rows = new Map<string, DistrictSpending>();
  for (const r of body.results ?? []) {
    const code = r.shape_code ?? "";
    const state = /^\d{4}$/.test(code) ? (FIPS_TO_STATE[code.slice(0, 2)] ?? null) : null;
    const number = state ? Number(code.slice(2)) : NaN;
    const district = !state || number === 90 ? null : number === 98 ? 0 : number;
    const key = `${state}-${district}`;
    const row = rows.get(key) ?? { state, district, obligated: BigInt(0), outlays: BigInt(0) };
    row.obligated += BigInt(Math.round(r.aggregated_amount ?? 0));
    row.outlays += BigInt(Math.round(r.total_outlays ?? 0));
    rows.set(key, row);
  }
  return [...rows.values()];
}
