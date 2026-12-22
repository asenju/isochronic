// Compares the map's midday driving and cycling times with times from road-routing
// engines for the same trips. Run: node scripts/check-accuracy.mjs
import { readFileSync } from "node:fs";
import { CFG } from "../src/config.js";
import { nearestLandCell } from "../src/graph.js";
import { Router } from "../src/router.js";

const read = (path) => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  return (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
}

export function checkAccuracy() {
  const results = [];
  for (const region of read("data/regions.json").regions) {
    const layer = (file) => read(`${region.dir}/${file}.json`);
    const grid = layer("grid");
    grid.cells = Uint8Array.from(Buffer.from(grid.cells, "base64"));
    Object.assign(CFG, region.cfg);
    const router = new Router({ grid, drivenet: layer("drivenet"), crossings: layer("crossings") });
    for (const [mode, { source, pairs }] of Object.entries(layer("reference_times"))) {
      const trips = pairs.map(({ name, from, to, minutes }) => {
        const field = router.run({ lon: to[0], lat: to[1] }, mode, false);
        const model = field.dist[nearestLandCell(grid, ...from)];
        return { name, model, reference: minutes, error: (model / minutes - 1) * 100 };
      });
      results.push({ region: region.name, mode, source, trips, medianError: median(trips.map((t) => Math.abs(t.error))) });
    }
  }
  return results;
}

if (process.argv[1]?.endsWith("check-accuracy.mjs")) {
  for (const { region, mode, source, trips, medianError } of checkAccuracy()) {
    console.log(`\n${region}, ${mode}: minutes on the map and from ${source}`);
    for (const { name, model, reference, error } of trips) {
      const percent = Math.round(error);
      console.log(`  ${name.padEnd(46)}${model.toFixed(0).padStart(4)}${reference.toFixed(0).padStart(5)}  ${percent > 0 ? "+" : ""}${percent}%`);
    }
    console.log(`  Median error: ${medianError.toFixed(1)}% over ${trips.length} trips`);
  }
}
