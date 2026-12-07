import { describe, expect, it } from "vitest";
import { parseZipDistricts } from "../src/ingest/jobs/zip-districts";
import { districtFromGeocoder } from "../src/lib/district";

describe("districtFromGeocoder", () => {
  const texas = { "119th Congressional Districts": [{ GEOID: "4837", STATE: "48", BASENAME: "37" }] };
  const dcNext = { "120th Congressional Districts": [{ GEOID: "1198", STATE: "11" }] };

  it("reads the district for the requested Congress", () => {
    expect(districtFromGeocoder(texas, 119)).toEqual({ state: "TX", district: 37 });
    expect(districtFromGeocoder(dcNext, 120)).toEqual({ state: "DC", district: 0 });
  });

  it("ignores boundaries drawn for a different Congress", () => {
    expect(districtFromGeocoder(dcNext, 119)).toBeNull();
    expect(districtFromGeocoder(texas, 120)).toBeNull();
    expect(districtFromGeocoder({}, 119)).toBeNull();
  });

  it("handles at-large states", () => {
    expect(districtFromGeocoder({ "119th Congressional Districts": [{ GEOID: "5600" }] }, 119)).toEqual({
      state: "WY",
      district: 0,
    });
  });
});

describe("parseZipDistricts", () => {
  const file = [
    "﻿OID_CD119_20|GEOID_CD119_20|NAMELSAD_CD119_20|AREALAND_CD119_20|AREAWATER_CD119_20|MTFCC_CD119_20|FUNCSTAT_CD119_20|OID_ZCTA5_20|GEOID_ZCTA5_20|NAMELSAD_ZCTA5_20|AREALAND_ZCTA5_20|AREAWATER_ZCTA5_20|MTFCC_ZCTA5_20|CLASSFP_ZCTA5_20|FUNCSTAT_ZCTA5_20|AREALAND_PART|AREAWATER_PART",
    "1|0101|Congressional District 1|1|1|G5200|N|||||||||558858619|1794806659",
    "1|0101|Congressional District 1|1|1|G5200|N|2|36009|ZCTA5 36009|417245447|1545060|G6350|B5|S|4938464|0",
    "1|0102|Congressional District 2|1|1|G5200|N|2|36009|ZCTA5 36009|417245447|1545060|G6350|B5|S|412306983|0",
    "1|5600|Congressional District (at Large)|1|1|G5200|N|3|82001|ZCTA5 82001|1|1|G6350|B5|S|100|0",
    "1|1198|Delegate District (at Large)|1|1|G5200|N|4|20001|ZCTA5 20001|1|1|G6350|B5|S|50|0",
    "1|01ZZ|Congressional Districts not defined|1|1|G5200|N|5|36999|ZCTA5 36999|1|1|G6350|B5|S|7|0",
    "",
  ].join("\n");

  it("keeps ZIP rows, maps codes and skips undefined areas", () => {
    const rows = parseZipDistricts(file);
    expect(rows).toEqual([
      { zip: "36009", state: "AL", district: 1, landArea: BigInt(4938464) },
      { zip: "36009", state: "AL", district: 2, landArea: BigInt(412306983) },
      { zip: "82001", state: "WY", district: 0, landArea: BigInt(100) },
      { zip: "20001", state: "DC", district: 0, landArea: BigInt(50) },
    ]);
  });

  it("rejects files with unexpected columns", () => {
    expect(() => parseZipDistricts("A|B|C\n1|2|3")).toThrow();
  });
});
