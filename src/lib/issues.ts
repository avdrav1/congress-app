/**
 * The issues a visitor can follow. Each one groups the policy areas the
 * Congressional Research Service assigns to bills, under an everyday name.
 * The list is in alphabetical order so no issue is given more weight.
 */
export interface Issue {
  slug: string;
  label: string;
  areas: string[];
}

export const ISSUES: Issue[] = [
  { slug: "civil-rights", label: "Civil rights", areas: ["Civil Rights and Liberties, Minority Issues"] },
  { slug: "crime", label: "Crime and courts", areas: ["Crime and Law Enforcement", "Law"] },
  { slug: "disasters", label: "Disasters and emergencies", areas: ["Emergency Management"] },
  {
    slug: "economy",
    label: "Economy and business",
    areas: ["Economics and Public Finance", "Finance and Financial Sector", "Commerce"],
  },
  { slug: "education", label: "Education", areas: ["Education"] },
  {
    slug: "environment",
    label: "Environment and energy",
    areas: ["Environmental Protection", "Energy", "Public Lands and Natural Resources", "Water Resources Development"],
  },
  { slug: "families", label: "Families and social programs", areas: ["Families", "Social Welfare"] },
  { slug: "farming", label: "Farming and food", areas: ["Agriculture and Food"] },
  {
    slug: "foreign",
    label: "Foreign affairs and trade",
    areas: ["International Affairs", "Foreign Trade and International Finance"],
  },
  { slug: "government", label: "Government and elections", areas: ["Government Operations and Politics", "Congress"] },
  { slug: "health", label: "Health", areas: ["Health"] },
  { slug: "housing", label: "Housing", areas: ["Housing and Community Development"] },
  { slug: "immigration", label: "Immigration", areas: ["Immigration"] },
  { slug: "jobs", label: "Jobs and workers", areas: ["Labor and Employment"] },
  { slug: "military", label: "Military and veterans", areas: ["Armed Forces and National Security"] },
  { slug: "native", label: "Native American affairs", areas: ["Native Americans"] },
  { slug: "technology", label: "Science and technology", areas: ["Science, Technology, Communications"] },
  { slug: "taxes", label: "Taxes", areas: ["Taxation"] },
  { slug: "transportation", label: "Transportation", areas: ["Transportation and Public Works"] },
];

const BY_SLUG = new Map(ISSUES.map((i) => [i.slug, i]));

/** Keeps the slugs that name a real issue, once each, in list order. */
export function cleanIssues(slugs: Iterable<string>): string[] {
  const wanted = new Set(slugs);
  return ISSUES.filter((i) => wanted.has(i.slug)).map((i) => i.slug);
}

export function issueLabels(slugs: string[]): string[] {
  return cleanIssues(slugs).map((s) => BY_SLUG.get(s)!.label);
}

/** The policy areas covered by the given issues. */
export function areasFor(slugs: string[]): string[] {
  return cleanIssues(slugs).flatMap((s) => BY_SLUG.get(s)!.areas);
}

/** The issue a policy area belongs to, for labelling a bill. */
export function issueForArea(area: string | null | undefined): Issue | null {
  if (!area) return null;
  return ISSUES.find((i) => i.areas.includes(area)) ?? null;
}
