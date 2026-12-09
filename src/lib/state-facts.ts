/** Wording and small rules for state legislatures, shared by the pages. Pure functions. */

const ORDINAL_WORDS: Record<string, string> = {
  first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th",
  eleventh: "11th", twelfth: "12th", thirteenth: "13th", fourteenth: "14th", fifteenth: "15th", sixteenth: "16th", seventeenth: "17th",
  eighteenth: "18th", nineteenth: "19th", twentieth: "20th",
};

/**
 * A district's name reduced to what two sources agree on, so the Census
 * Bureau's "036" or "First Suffolk" meets Open States' "36" or "1st Suffolk".
 */
export function districtKey(name: string | null | undefined): string {
  const words = (name ?? "")
    .toLowerCase()
    // Vermont: "Chittenden Southeast" in one source, "Chittenden South East" in the other.
    .replace(/\b(north|south)(east|west)\b/g, "$1 $2")
    .replace(/\b(state|senate|house|assembly|legislative|district|subdistrict|county|counties|ward|and)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => ORDINAL_WORDS[w] ?? w)
    .map((w) => (/^\d+[a-z]?$/.test(w) ? w.replace(/^0+(?=\d)/, "") : w))
    // Massachusetts lists the counties of a district in an order that differs between sources.
    .sort();
  return words.join(" ");
}

export interface Chambers {
  name: string;
  upperName: string | null;
  lowerName: string | null;
}

/** "Georgia Senate", "California Assembly", "Nebraska Legislature". */
export function chamberName(place: string, chambers: Chambers | null, chamber: string | null): string {
  if (chamber === "upper") return `${place} ${chambers?.upperName ?? "Senate"}`;
  if (chamber === "lower") return `${place} ${chambers?.lowerName ?? "House"}`;
  if (chamber === "executive") return "Governor";
  return chambers?.name ?? `${place} legislature`;
}

/** A state vote in everyday words. "Other" covers absent, excused and abstaining; the source does not say which. */
export function stateCastLabel(cast: string): string {
  if (cast === "yes") return "Yes";
  if (cast === "no") return "No";
  return "Neither yes nor no";
}

/** Open States' person ids begin "ocd-person/"; pages use the part after it. */
export function legislatorSlug(id: string): string {
  return id.replace(/^ocd-person\//, "");
}

export function legislatorPath(id: string): string {
  return `/state/legislators/${legislatorSlug(id)}`;
}

/** "District 36", or the district's own name where it has one. */
export function stateDistrictLabel(district: string | null): string {
  if (!district) return "";
  return /^\d/.test(district) ? `district ${district}` : district;
}

export interface Milestones {
  passedLowerDate: Date | null;
  passedUpperDate: Date | null;
  signedDate: Date | null;
  vetoedDate: Date | null;
  becameLawDate: Date | null;
}

/** The furthest step on record, in a few words; null when the bill has passed neither chamber. */
export function furthestStep(b: Milestones, chambers: Chambers | null): string | null {
  if (b.becameLawDate) return "Became law";
  if (b.signedDate) return "Signed by the governor";
  if (b.vetoedDate) return "Vetoed by the governor";
  const upper = chambers?.upperName ?? "Senate";
  const lower = chambers?.lowerName ?? "House";
  if (b.passedLowerDate && b.passedUpperDate) return `Passed the ${lower} and the ${upper}`;
  if (b.passedLowerDate) return `Passed the ${lower}`;
  if (b.passedUpperDate) return `Passed the ${upper}`;
  return null;
}

/**
 * Whether a legislator's district is the one an address falls in. Idaho seats
 * two representatives, "A" and "B", in each numbered district, and members
 * elected at large (Puerto Rico, the District of Columbia) represent every address.
 */
export function seatCovers(seatDistrict: string | null, addressDistrict: string | null): boolean {
  const seat = districtKey(seatDistrict);
  // The chairman of the District of Columbia's council is elected by the whole city too.
  if (seat === "at large" || seat === "chairman") return true;
  if (!addressDistrict) return false;
  const address = districtKey(addressDistrict);
  return seat === address || (/^\d+$/.test(address) && /^\d+[a-z]$/.test(seat) && seat.slice(0, -1) === address);
}
