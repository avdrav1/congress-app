export interface ParsedOffice {
  id: string;
  memberId: string;
  city: string;
  state: string;
  phone: string;
}

interface RawOffices {
  id?: { bioguide?: string };
  offices?: { id?: string; city?: string; state?: string; phone?: string }[];
}

/**
 * Parses legislators-district-offices.json from the unitedstates/congress-legislators
 * project. Offices without a phone number are left out: the list exists to be called.
 */
export function parseDistrictOffices(json: string): ParsedOffice[] {
  const raw = JSON.parse(json) as RawOffices[];
  const out: ParsedOffice[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const memberId = r.id?.bioguide;
    if (!memberId) continue;
    for (const o of r.offices ?? []) {
      const phone = o.phone?.trim();
      if (!o.id || !o.city || !o.state || !phone || !/\d{3}\D*\d{3}\D*\d{4}/.test(phone) || seen.has(o.id)) continue;
      seen.add(o.id);
      out.push({ id: o.id, memberId, city: o.city.trim(), state: o.state.trim(), phone });
    }
  }
  return out;
}
