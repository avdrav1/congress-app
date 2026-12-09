/**
 * Finding someone's members of Congress from an address or ZIP code.
 *
 * Addresses go to the Census Bureau geocoder, which returns the congressional
 * district and the state legislative districts directly. Only the state and
 * the districts are kept; the address itself is never stored.
 */
import type { Db } from "./db";
import { districtFromCensus, FIPS_TO_STATE } from "./states";

export interface District {
  state: string;
  /** 0 for at-large seats and delegates. */
  district: number;
}

export interface StateDistricts {
  state: string;
  /** The state senate district, as the Census Bureau names it; null where none was returned. */
  upper: string | null;
  /** The state house or assembly district. */
  lower: string | null;
}

export interface AddressMatch extends District {
  matchedAddress: string;
  stateDistricts: StateDistricts;
}

const GEOCODER = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";

/** Vintage that worked for each Congress, so the search below runs once per process. */
const vintageFor = new Map<number, string>();

/**
 * The geocoder's default vintage switches to the next Congress's districts
 * before that Congress is seated, so the vintage holding the wanted Congress's
 * boundaries has to be searched for: the current one first, then recent
 * American Community Survey vintages, newest first.
 */
function candidateVintages(congress: number, now: Date): string[] {
  const known = vintageFor.get(congress);
  if (known) return [known];
  const year = now.getUTCFullYear();
  return ["Current_Current", ...[0, 1, 2, 3].map((back) => `ACS${year - back}_Current`)];
}

interface GeocoderGeography {
  STATE?: string;
  GEOID?: string;
  BASENAME?: string;
}

/** Pulls the district for `congress` out of a geocoder response, or null if this vintage does not carry it. */
export function districtFromGeocoder(
  geographies: Record<string, GeocoderGeography[]>,
  congress: number,
): District | null {
  const wanted = new RegExp(`^${congress}(st|nd|rd|th) Congressional Districts$`);
  const layer = Object.entries(geographies).find(([name]) => wanted.test(name))?.[1]?.[0];
  if (!layer?.GEOID || layer.GEOID.length !== 4) return null;
  const state = FIPS_TO_STATE[layer.GEOID.slice(0, 2)];
  const district = districtFromCensus(layer.GEOID.slice(2));
  if (!state || district == null) return null;
  return { state, district };
}

/** The state legislative districts in a geocoder response. Nebraska has only an upper one; the District of Columbia has neither. */
export function stateDistrictsFromGeocoder(geographies: Record<string, GeocoderGeography[]>, state: string): StateDistricts {
  const named = (ending: string) =>
    Object.entries(geographies).find(([name]) => name.endsWith(`State Legislative Districts - ${ending}`))?.[1]?.[0]?.BASENAME?.trim() || null;
  return { state, upper: named("Upper"), lower: named("Lower") };
}

/**
 * Looks up the district for a street address. Returns null when the geocoder
 * cannot place the address. Throws when the service itself fails or no vintage
 * has boundaries for the requested Congress.
 */
export async function lookupAddress(address: string, congress: number, now = new Date()): Promise<AddressMatch | null> {
  let sawMatch = false;
  for (const vintage of candidateVintages(congress, now)) {
    const params = new URLSearchParams({
      address,
      benchmark: "Public_AR_Current",
      vintage,
      layers: "all",
      format: "json",
    });
    const res = await fetch(`${GEOCODER}?${params}`, {
      headers: { "User-Agent": process.env.INGEST_USER_AGENT || "congress-app/0.1" },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 400) continue; // vintage not offered
    if (!res.ok) throw new Error(`Census geocoder returned HTTP ${res.status}`);
    const body = (await res.json()) as {
      result?: { addressMatches?: { matchedAddress: string; geographies: Record<string, GeocoderGeography[]> }[] };
    };
    const match = body.result?.addressMatches?.[0];
    if (!match) return null;
    sawMatch = true;
    const district = districtFromGeocoder(match.geographies, congress);
    if (district) {
      vintageFor.set(congress, vintage);
      return { ...district, matchedAddress: match.matchedAddress, stateDistricts: stateDistrictsFromGeocoder(match.geographies, district.state) };
    }
  }
  if (sawMatch) throw new Error(`The Census geocoder has no district boundaries for Congress ${congress}`);
  return null;
}

export interface ZipCandidate extends District {
  /** Share of the ZIP's land area inside this district, 0 to 1. */
  share: number;
}

/**
 * Districts that overlap a ZIP code, largest overlap first. Most ZIPs sit in
 * one district; when several come back the caller should ask for an address.
 */
export async function lookupZip(db: Db, zip: string, congress: number): Promise<ZipCandidate[]> {
  const rows = await db.zipDistrict.findMany({ where: { congressNumber: congress, zip } });
  const total = rows.reduce((sum, r) => sum + Number(r.landArea), 0);
  return rows
    .map((r) => ({ state: r.state, district: r.district, share: total > 0 ? Number(r.landArea) / total : 1 / rows.length }))
    .sort((a, b) => b.share - a.share);
}

/** The people currently representing a district: one House member (if the seat is filled) and the state's senators. */
export async function membersForDistrict(db: Db, where: District) {
  const [representative, senators] = await Promise.all([
    db.member.findFirst({
      where: { inOffice: true, chamber: "HOUSE", state: where.state, district: where.district },
    }),
    db.member.findMany({
      where: { inOffice: true, chamber: "SENATE", state: where.state },
      orderBy: { lastName: "asc" },
    }),
  ]);
  return { representative, senators };
}
