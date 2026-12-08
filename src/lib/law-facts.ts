import { districtLabel } from "./format";

/** A district as readers know it; territories and DC have one delegate and no number. */
export function placeLabel(state: string, district: number): string {
  return districtLabel(state, district);
}

/** A sum of money rounded for reading: "$4.2 billion", "$310 million", "$12,400". */
export function roughDollars(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 1e10 ? 0 : 1)} billion`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 1e7 ? 0 : 1)} million`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}
