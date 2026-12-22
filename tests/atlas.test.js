import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Router } from "../src/router.js";
import { nearestLandCell } from "../src/graph.js";
import { dijkstra } from "../src/dijkstra.js";
import { contourSegments } from "../src/contour.js";

function read(path) {
  return JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
}

// A point on the same side of the water as the station.
const stationBanks = {
  bayarea: [
    ["Alameda Main Street", -122.2945, 37.7885],
    ["Mare Island (Vallejo)", -122.273, 38.103],
    ["Angel Island Ferry Landing", -122.432, 37.867],
  ],
  nyc: [
    ["Highbridge Yard", -73.9285, 40.836],
    ["Roosevelt Island", -73.951, 40.76],
    ["Gov. Island/Yankee Pier", -74.017, 40.6895],
  ],
};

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

  // Each station with its walking links as [minutes, cell], nearest cell first.
  function stationLinks() {
    const g = router.graph("transit", false);
    const stations = [];
    for (let n = g.N0; n < g.N; n++) {
      if (g.kindOf(n) !== "station") continue;
      const links = [];
      for (let e = g.off[n]; e < g.off[n + 1]; e++) {
        if (g.to[e] < g.N0) links.push([g.w[e], g.to[e]]);
      }
      links.sort((a, b) => a[0] - b[0]);
      stations.push({ name: g.nameOf(n), pos: g.posOf(n), links });
    }
    return stations;
  }

  test(name + " station walks are no faster than the walking grid", () => {
    const walk = router.graph("walk", false);
    const shortcuts = new Set();
    for (const { name, pos, links } of stationLinks()) {
      assert.equal(links.length > 0, nearestLandCell(grid, ...pos, 6) >= 0, name);
      if (!links.length) continue; // off the map
      const { dist } = dijkstra(walk, [[links[0][1], 0]], 31);
      if (links.some(([minutes, cell]) => dist[cell] > minutes + 3)) shortcuts.add(name);
    }
    assert.deepEqual([...shortcuts], []);
  });

  test(name + " stations connect to their own side of the water", () => {
    const stations = stationLinks();
    for (const [station, lon, lat] of stationBanks[id]) {
      const matches = stations.filter((s) => s.name === station);
      assert.ok(matches.length, station);
      for (const { links } of matches) {
        assert.equal(links[0][1], nearestLandCell(grid, lon, lat), station);
      }
    }
  });

  if (id === "bayarea") {
    test("Transit from the Outer Sunset to the Embarcadero rides Muni Metro", () => {
      for (const rush of [false, true]) {
        const result = router.run(destination, "transit", rush);
        const trip = router.breakdown(result, nearestLandCell(grid, -122.4944, 37.7554));
        assert.ok(trip.total > 40 && trip.total < 65, String(trip.total));
        assert.ok(trip.legs.some((leg) => leg.kind === "ride" && leg.name.startsWith("Muni N")));
      }
    });
  }

  if (id !== "nyc") continue;
  for (const [place, lon, lat] of [["Gantry Plaza", -73.9585, 40.7455], ["Hunters Point South", -73.9612, 40.7396]]) {
    test("Transit from " + place + " to the UN rides across the East River", () => {
      for (const rush of [false, true]) {
        const result = router.run({ lon: -73.969, lat: 40.749 }, "transit", rush);
        const trip = router.breakdown(result, nearestLandCell(grid, lon, lat));
        assert.ok(trip.legs.some((leg) => leg.kind === "ride"));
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
