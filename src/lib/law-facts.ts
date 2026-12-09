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

/** How many shades the spending map uses. */
export const MAP_SHADES = 5;

/**
 * The amounts that separate the shades of the spending map, chosen so each
 * shade holds about the same number of districts. Spending is lopsided (a few
 * districts hold most of it), so equal steps of dollars would leave nearly
 * every district the palest shade. Only amounts above zero are shaded.
 */
export function shadeBreaks(amounts: number[], shades = MAP_SHADES): number[] {
  const sorted = amounts.filter((n) => n > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const breaks: number[] = [];
  for (let i = 1; i < shades; i++) {
    const at = sorted[Math.min(sorted.length - 1, Math.floor((i * sorted.length) / shades))];
    if (at > (breaks[breaks.length - 1] ?? sorted[0] - 1) && at > sorted[0]) breaks.push(at);
  }
  // Nearly every district alike and a few far above: keep those few apart.
  const top = sorted[sorted.length - 1];
  if (breaks.length === 0 && top > sorted[0]) breaks.push(top);
  return breaks;
}

/** Which shade an amount falls in, counted from 0 (the palest); null for nothing awarded or money taken back. */
export function shadeOf(amount: number | null | undefined, breaks: number[]): number | null {
  if (amount == null || amount <= 0) return null;
  let shade = 0;
  while (shade < breaks.length && amount >= breaks[shade]) shade++;
  return shade;
}
