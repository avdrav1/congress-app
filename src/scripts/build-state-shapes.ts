/**
 * Builds the outlines of the states for the state topic map, from the Census
 * Bureau's cartographic boundary file.
 *
 *   pnpm tsx src/scripts/build-state-shapes.ts path/to/cb_2024_us_state_20m.shp
 *
 * The file is "cb_2024_us_state_20m.zip" under
 * https://www2.census.gov/geo/tiger/GENZ2024/shp/ (1:20,000,000, already
 * simplified). The result, src/data/state-shapes.json, is checked in: each
 * state as an SVG path on the same 960 by 600 drawing as the district map,
 * with Alaska and Hawaii moved below the mainland. Puerto Rico and the island
 * territories are not on that drawing; the map lists them beside it.
 */
import { writeFileSync } from "node:fs";
import { geoAlbersUsa, geoPath } from "d3-geo";
import { read } from "shapefile";

const MAP_WIDTH = 960;
const MAP_HEIGHT = 600;

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: pnpm tsx src/scripts/build-state-shapes.ts path/to/cb_2024_us_state_20m.shp");
    process.exit(2);
  }
  const collection = await read(file);
  const projection = geoAlbersUsa().scale(1280).translate([MAP_WIDTH / 2, MAP_HEIGHT / 2]);
  const path = geoPath(projection).digits(1);
  const shapes: Record<string, string> = {};
  const skipped: string[] = [];
  for (const f of collection.features) {
    const state = (f.properties as { STUSPS: string }).STUSPS;
    const d = path(f);
    if (d) shapes[state] = d;
    else skipped.push(state);
  }
  const sorted = Object.fromEntries(Object.entries(shapes).sort(([a], [b]) => a.localeCompare(b)));
  const out = new URL("../data/state-shapes.json", import.meta.url);
  writeFileSync(out, JSON.stringify({ width: MAP_WIDTH, height: MAP_HEIGHT, source: "U.S. Census Bureau, cb_2024_us_state_20m", shapes: sorted }));
  console.log(`${Object.keys(shapes).length} states drawn; off the drawing: ${skipped.join(", ") || "none"}`);
}

main();
