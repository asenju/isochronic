// Routing facade: caches one graph per (mode, rush), runs Dijkstra from the
// destination, and reconstructs human-readable trip breakdowns.

import { CFG } from "./config.js";
import { buildGraph, nearestLandCell } from "./graph.js";
import { dijkstra } from "./dijkstra.js";

export class Router {
  constructor(data) {
    this.data = data;
    this.cache = new Map();
  }

  graph(mode, rush) {
    const key = `${mode}|${rush ? 1 : 0}`;
    let g = this.cache.get(key);
    if (!g) {
      g = buildGraph(this.data, mode, rush);
      this.cache.set(key, g);
    }
    return g;
  }

  run(dest, mode, rush, maxMinutes = CFG.maxMinutes) {
    const g = this.graph(mode, rush);
    const cell = nearestLandCell(this.data.grid, dest.lon, dest.lat);
    if (cell < 0) return null;
    const start =
      mode === "drive" ? CFG.driveStartMin : mode === "bike" ? CFG.bikeStartMin : 0;
    const { dist, par, plab } = dijkstra(g, [[cell, start]], maxMinutes);
    return { g, dist, par, plab, originCell: cell, mode, rush };
  }

  timeAt(res, lon, lat) {
    const cell = nearestLandCell(this.data.grid, lon, lat, 3);
    if (cell < 0) return Infinity;
    return res.dist[cell];
  }

  // Trip legs from a hovered cell to the destination, in travel order.
  breakdown(res, fromCell) {
    if (!res || !isFinite(res.dist[fromCell])) return null;
    const { g, par, plab, dist } = res;
    const steps = [];
    let n = fromCell;
    let guard = 0;
    while (par[n] >= 0 && guard++ < 100000) {
      const p = par[n];
      steps.push({
        lab: g.labels[plab[n]],
        min: dist[n] - dist[p],
        from: n,
        to: p,
      });
      n = p;
    }
    // steps already run hovered-origin -> destination
    const legs = [];
    for (const s of steps) {
      const kind = s.lab.kind;
      const last = legs[legs.length - 1];
      const mergeable =
        last &&
        ((kind === last.kind && s.lab.name === last.name) ||
          // fold boarding/alighting into the ride leg
          (kind === "ride" && (last.kind === "board") && last.name === s.lab.name));
      if (mergeable) {
        last.min += s.min;
        last.to = s.to;
        if (kind === "ride") last.kind = "ride";
      } else {
        legs.push({
          kind,
          name: s.lab.name,
          color: s.lab.color,
          min: s.min,
          from: s.from,
          to: s.to,
        });
      }
    }
    // attach station names for ride legs, drop zero-ish housekeeping legs
    const out = [];
    for (const leg of legs) {
      if ((leg.kind === "board" || leg.kind === "alight") && out.length) {
        out[out.length - 1].min += leg.min;
        continue;
      }
      leg.fromName = g.nameOf(leg.from);
      leg.toName = g.nameOf(leg.to);
      out.push(leg);
    }
    return { mode: res.mode, legs: out, total: dist[fromCell], path: this.pathPoints(res, fromCell) };
  }

  pathPoints(res, fromCell) {
    const { g, par } = res;
    const pts = [];
    let n = fromCell;
    let guard = 0;
    while (n >= 0 && guard++ < 100000) {
      pts.push(g.posOf(n));
      n = par[n];
    }
    return pts;
  }
}
