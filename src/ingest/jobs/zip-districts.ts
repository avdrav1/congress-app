import { districtFromCensus, FIPS_TO_STATE } from "../../lib/states";
import { fetchRaw } from "../raw";
import { chunk, type Job, type JobStats } from "./shared";

export interface ZipDistrictRow {
  zip: string;
  state: string;
  district: number;
  landArea: bigint;
}

/**
 * Parses the Census Bureau's congressional district to ZIP Code Tabulation
 * Area relationship file (pipe-delimited). Column names embed the Congress
 * number, so they are found by prefix.
 */
export function parseZipDistricts(textFile: string): ZipDistrictRow[] {
  const lines = textFile.replace(/^﻿/, "").split(/\r?\n/);
  const header = lines[0].split("|");
  const cdCol = header.findIndex((h) => h.startsWith("GEOID_CD"));
  const zipCol = header.findIndex((h) => h.startsWith("GEOID_ZCTA5"));
  const areaCol = header.indexOf("AREALAND_PART");
  if (cdCol < 0 || zipCol < 0 || areaCol < 0) throw new Error("Unexpected columns in district/ZIP relationship file");

  const merged = new Map<string, ZipDistrictRow>();
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const cols = line.split("|");
    const geoid = cols[cdCol];
    const zip = cols[zipCol];
    if (!geoid || !/^\d{5}$/.test(zip ?? "")) continue;
    const state = FIPS_TO_STATE[geoid.slice(0, 2)];
    const district = districtFromCensus(geoid.slice(2));
    if (!state || district == null) continue;
    const key = `${zip}|${state}|${district}`;
    const landArea = BigInt(cols[areaCol] || "0");
    const prior = merged.get(key);
    if (prior) prior.landArea += landArea;
    else merged.set(key, { zip, state, district, landArea });
  }
  return [...merged.values()];
}

/**
 * ZIP code to district table, for people who would rather not type an address.
 * The Census Bureau publishes one relationship file per Congress; if the one
 * for the requested Congress is not out yet the job reports that and stops.
 */
export const zipDistrictsJob: Job = async (db, opts): Promise<JobStats> => {
  const name = `tab20_cd${opts.congress}20_zcta520_natl.txt`;
  const raw = await fetchRaw(
    db,
    "census-zcta",
    name,
    `https://www2.census.gov/geo/docs/maps-data/data/rel2020/cd-sld/${name}`,
    { offline: opts.offline },
  );
  if (!raw) {
    opts.log(`zip-districts: no ZIP relationship file published for the ${opts.congress}th Congress`);
    return { rows: 0, available: false };
  }
  const existing = await db.zipDistrict.count({ where: { congressNumber: opts.congress } });
  if (!raw.changed && !opts.reparse && existing > 0) {
    opts.log("zip-districts: source unchanged");
    return { rows: existing, available: true, changed: false };
  }
  const rows = parseZipDistricts((await raw.read()).toString("utf8"));
  await db.$transaction(
    async (tx) => {
      await tx.zipDistrict.deleteMany({ where: { congressNumber: opts.congress } });
      for (const group of chunk(rows, 5000)) {
        await tx.zipDistrict.createMany({ data: group.map((r) => ({ congressNumber: opts.congress, ...r })) });
      }
    },
    { timeout: 120_000 },
  );
  opts.log(`zip-districts: ${rows.length} ZIP/district pairs`);
  return { rows: rows.length, available: true, changed: true };
};
