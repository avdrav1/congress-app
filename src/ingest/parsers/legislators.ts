import { dateOnly } from "../../lib/time";

export interface ParsedTerm {
  chamber: "HOUSE" | "SENATE";
  startDate: Date;
  endDate: Date;
  state: string;
  district: number | null;
  party: string | null;
  senateClass: number | null;
}

export interface ParsedMember {
  bioguideId: string;
  lisId: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  birthday: Date | null;
  fecIds: string[];
  govtrackId: number | null;
  icpsrId: number | null;
  /** From the most recent term. */
  party: string | null;
  state: string | null;
  district: number | null;
  chamber: "HOUSE" | "SENATE" | null;
  senateClass: number | null;
  officialUrl: string | null;
  phone: string | null;
  contactForm: string | null;
  terms: ParsedTerm[];
}

interface RawTerm {
  type: "rep" | "sen";
  start: string;
  end: string;
  state: string;
  district?: number;
  class?: number;
  party?: string;
  url?: string;
  phone?: string;
  contact_form?: string;
}

interface RawLegislator {
  id: { bioguide: string; lis?: string; fec?: string[]; govtrack?: number; icpsr?: number };
  name: { first: string; last: string; official_full?: string; nickname?: string };
  bio?: { birthday?: string };
  terms: RawTerm[];
}

/**
 * Parses a file from the unitedstates/congress-legislators project
 * (legislators-current.json or legislators-historical.json). When `servedSince`
 * is given, people whose last term ended before it are left out.
 */
export function parseLegislators(json: string, servedSince?: Date): ParsedMember[] {
  const raw = JSON.parse(json) as RawLegislator[];
  const out: ParsedMember[] = [];
  for (const r of raw) {
    if (!r.id?.bioguide || !r.terms?.length) continue;
    const seen = new Set<string>();
    const terms: ParsedTerm[] = [];
    for (const t of r.terms) {
      const startDate = dateOnly(t.start);
      const endDate = dateOnly(t.end);
      if (!startDate || !endDate) continue;
      const chamber = t.type === "sen" ? "SENATE" : "HOUSE";
      const key = `${chamber}|${t.start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      terms.push({
        chamber,
        startDate,
        endDate,
        state: t.state,
        district: chamber === "HOUSE" ? (t.district ?? 0) : null,
        party: t.party ?? null,
        senateClass: chamber === "SENATE" ? (t.class ?? null) : null,
      });
    }
    if (!terms.length) continue;
    const lastRaw = r.terms[r.terms.length - 1];
    const last = terms[terms.length - 1];
    if (servedSince && last.endDate.getTime() < servedSince.getTime()) continue;
    out.push({
      bioguideId: r.id.bioguide,
      lisId: r.id.lis ?? null,
      firstName: r.name.nickname || r.name.first,
      lastName: r.name.last,
      fullName: r.name.official_full || `${r.name.first} ${r.name.last}`,
      birthday: dateOnly(r.bio?.birthday),
      fecIds: r.id.fec ?? [],
      govtrackId: r.id.govtrack ?? null,
      icpsrId: r.id.icpsr ?? null,
      party: last.party,
      state: last.state,
      district: last.district,
      chamber: last.chamber,
      senateClass: last.senateClass,
      officialUrl: lastRaw.url ?? null,
      phone: lastRaw.phone ?? null,
      contactForm: lastRaw.contact_form ?? null,
      terms,
    });
  }
  return out;
}
