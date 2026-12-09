/**
 * Builds the outlines of the congressional districts for the spending map,
 * from the Census Bureau's cartographic boundary file.
 *
 *   pnpm tsx src/scripts/build-district-shapes.ts path/to/cb_2024_us_cd119_20m.shp
 *
 * The file is "cb_2024_us_cd119_20m.zip" under
 * https://www2.census.gov/geo/tiger/GENZ2024/shp/ (1:20,000,000, already
 * simplified). Run this again when districts are redrawn. The result,
 * src/data/district-shapes.json, is checked in: each district as an SVG path
 * on a 960 by 600 drawing, with Alaska and Hawaii moved below the mainland.
 * Puerto Rico and the island territories are not on that drawing.
 */
import { writeFileSync } from "node:fs";
import { geoAlbersUsa, geoPath } from "d3-geo";
import { read } from "shapefile";
import { FIPS_TO_STATE } from "../lib/states";

export const MAP_WIDTH = 960;
export const MAP_HEIGHT = 600;

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: pnpm tsx src/scripts/build-district-shapes.ts path/to/cb_2024_us_cd119_20m.shp");
    process.exit(2);
  }
  const collection = await read(file);
  const projection = geoAlbersUsa().scale(1280).translate([MAP_WIDTH / 2, MAP_HEIGHT / 2]);
  // One decimal place of a 960-wide drawing is finer than a screen shows.
  const path = geoPath(projection).digits(1);
  const shapes: Record<string, string> = {};
  let skipped = 0;
  for (const f of collection.features) {
    const p = f.properties as { STATEFP: string; CD119FP: string };
    const state = FIPS_TO_STATE[p.STATEFP];
    // "ZZ" marks water with no district; 00 and 98 are a single seat for the whole state or territory.
    const district = p.CD119FP === "98" ? 0 : Number(p.CD119FP);
    const d = state && Number.isInteger(district) ? path(f) : null;
    if (!state || !d) {
      skipped++;
      continue;
    }
    shapes[`${state}-${district}`] = d;
  }
  const out = new URL("../data/district-shapes.json", import.meta.url);
  writeFileSync(out, JSON.stringify({ width: MAP_WIDTH, height: MAP_HEIGHT, source: "U.S. Census Bureau, cb_2024_us_cd119_20m", shapes }));
  console.log(`${Object.keys(shapes).length} districts drawn, ${skipped} left out (off the drawing or without a district)`);
}

main();
