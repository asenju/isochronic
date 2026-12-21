import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Router } from "../src/router.js";
import { nearestLandCell } from "../src/graph.js";
import { contourSegments } from "../src/contour.js";

function read(path) {
  return JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
}

for (const { id, name, dir } of read("data/regions.json").regions) {
  const layer = (file) => read(dir + "/" + file + ".json");
  const grid = layer("grid");
  grid.cells = Uint8Array.from(Buffer.from(grid.cells, "base64"));
  const router = new Router({
    grid,
    transit: layer("transit"),
    drivenet: layer("drivenet"),
    crossings: layer("crossings"),
    rushFactors: layer("rush"),
  });
  const { anchors } = layer("places");
  const [destination, , , acrossWater] = anchors;

  test(name + " has a routable grid and landmarks", () => {
    assert.equal(grid.cells.length, grid.rows * grid.cols);
    assert.ok(layer("counties").features.length);
    assert.ok(layer("freeways_render").features.length);
    assert.ok(Object.keys(layer("transit_geometry")).length);
    for (const p of anchors) {
      assert.ok(nearestLandCell(grid, p.lon, p.lat) >= 0, p.name);
    }
    assert.equal(router.run({ lon: 0, lat: 0 }, "drive", true), null);
  });

  for (const mode of ["walk", "bike", "drive", "transit"]) {
    test(name + " routes by " + mode + " and produces a time contour", () => {
      const local = mode === "walk" || mode === "bike";
      // Union Square in San Francisco or Times Square in Manhattan.
      const near = id === "bayarea" ? [-122.4075, 37.7879] : [-73.9851, 40.7580];
      const [lon, lat] = local ? near : [acrossWater.lon, acrossWater.lat];
      let midday;
      for (const rush of local ? [false] : [false, true]) {
        const result = router.run(destination, mode, rush);
        const minutes = router.timeAt(result, lon, lat);
        assert.ok(minutes > 0 && minutes < 90);
        if (!rush) midday = minutes;
        if (rush && mode === "drive") assert.ok(minutes > midday);
        const trip = router.breakdown(result, nearestLandCell(grid, lon, lat));
        assert.ok(trip.path.length >= 2);
        const kind = { transit: "ride", drive: "freeway" }[mode] || mode;
        assert.ok(trip.legs.some((leg) => leg.kind === kind));
        const contour = contourSegments(result.dist, grid.cols, grid.rows, 30);
        assert.ok(contour.length && contour.length % 4 === 0);
        assert.ok(contour.every(Number.isFinite));
      }
    });
  }
}

test("diagonal contours use the center value to decide which corners to isolate", () => {
  const topLeftAndBottomRight = [0.5, 0.75, 0.75, 0.5, 1.5, 1.25, 1.25, 1.5];
  const topRightAndBottomLeft = [1.25, 0.5, 1.5, 0.75, 0.5, 1.25, 0.75, 1.5];
  assert.deepEqual(contourSegments([1, 5, 5, 1], 2, 2, 2), topLeftAndBottomRight);
  assert.deepEqual(contourSegments([1, 5, 5, 1], 2, 2, 4), topRightAndBottomLeft);
  assert.deepEqual(contourSegments([5, 1, 1, 5], 2, 2, 2), topRightAndBottomLeft);
  assert.deepEqual(contourSegments([5, 1, 1, 5], 2, 2, 4), topLeftAndBottomRight);
});
