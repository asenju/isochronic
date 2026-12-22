// Multimodal graph construction. One graph per (mode, rush) combination:
//
//   walk    grid (walk speed, terrain-scaled) + bridge/tube paths
//   bike    grid (bike speed) + bridge paths that allow bikes
//   drive   grid (local-street speed) + freeway network with ramp links;
//           rush hour scales freeway corridors by researched factors
//   transit grid at walk speed + station/platform nodes for every rail and
//           ferry line, with real segment times and headway-based waits
//
// Node layout: [0, N0) grid cells, then mode-specific extra nodes.

import { CFG } from "./config.js";
import { invMercY } from "./proj.js";

const KM_PER_RAD = 6371.0;

export function rowGroundKm(grid) {
  // Cells are square (equal angular steps in lon and mercY), so one size per row.
  const s = new Float32Array(grid.rows);
  for (let r = 0; r < grid.rows; r++) {
    const lat = invMercY(grid.mTop - (r + 0.5) * grid.dM);
    s[r] = KM_PER_RAD * grid.dM * Math.cos((lat * Math.PI) / 180);
  }
  return s;
}

export function cellLonLat(grid, i) {
  const r = Math.floor(i / grid.cols);
  const c = i % grid.cols;
  return [
    grid.lonMin + (c + 0.5) * grid.dLon,
    invMercY(grid.mTop - (r + 0.5) * grid.dM),
  ];
}

export function cellOf(grid, lon, lat) {
  const c = Math.floor((lon - grid.lonMin) / grid.dLon);
  const mercy = Math.asinh(Math.tan((lat * Math.PI) / 180));
  const r = Math.floor((grid.mTop - mercy) / grid.dM);
  if (r < 0 || r >= grid.rows || c < 0 || c >= grid.cols) return -1;
  return r * grid.cols + c;
}

export function nearestLandCell(grid, lon, lat, maxRing = 14) {
  const i = cellOf(grid, lon, lat);
  if (i < 0) return -1;
  if (grid.cells[i] > 0) return i;
  const r0 = Math.floor(i / grid.cols);
  const c0 = i % grid.cols;
  for (let ring = 1; ring <= maxRing; ring++) {
    let best = -1;
    let bestD = Infinity;
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= grid.rows || c < 0 || c >= grid.cols) continue;
        const j = r * grid.cols + c;
        if (grid.cells[j] > 0) {
          const d = dr * dr + dc * dc;
          if (d < bestD) {
            bestD = d;
            best = j;
          }
        }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

// True if the straight walk from cell (r0, c0) to the cell dr, dc away crosses only
// ordinary land (cell value 1), with no water, hills or marsh in the way.
function openGround(grid, r0, c0, dr, dc) {
  const steps = Math.max(Math.abs(dr), Math.abs(dc));
  for (let k = 0; k <= steps; k++) {
    const r = r0 + Math.round((dr * k) / steps);
    const c = c0 + Math.round((dc * k) / steps);
    if (grid.cells[r * grid.cols + c] !== 1) return false;
  }
  return true;
}

export function buildGraph(data, mode, rush) {
  const { grid, transit, drivenet, crossings, rushFactors } = data;
  const cols = grid.cols;
  const rows = grid.rows;
  const N0 = cols * rows;
  const S = rowGroundKm(grid);

  const ea = [];
  const eb = [];
  const ew = [];
  const el = [];

  const labels = [];
  const labelIdx = new Map();
  const labId = (kind, name, color) => {
    const k = `${kind}|${name}`;
    let v = labelIdx.get(k);
    if (v === undefined) {
      v = labels.length;
      labels.push({ kind, name, color: color || null });
      labelIdx.set(k, v);
    }
    return v;
  };

  const arc = (a, b, t, l) => {
    ea.push(a); eb.push(b); ew.push(t); el.push(l);
  };
  const edge = (a, b, t, l) => {
    arc(a, b, t, l);
    arc(b, a, t, l);
  };

  // ---- terrain factors per cell value ----
  const modeKey = mode === "transit" ? "walk" : mode;
  const zf = new Float32Array(2 + grid.zones.length).fill(1);
  for (let k = 0; k < grid.zones.length; k++) {
    zf[2 + k] = grid.zones[k].factor[modeKey] ?? 1;
  }
  const cells = grid.cells;
  const factor = (i) => zf[cells[i]];

  // ---- base speed for grid edges ----
  let vBase;
  let gridLabel;
  if (mode === "walk" || mode === "transit") {
    vBase = CFG.speeds.walk;
    gridLabel = labId("walk", "walk");
  } else if (mode === "bike") {
    vBase = CFG.speeds.bike;
    gridLabel = labId("bike", "ride");
  } else {
    vBase = rush ? CFG.speeds.driveLocalRush : CFG.speeds.driveLocal;
    gridLabel = labId("street", "local streets");
  }

  // ---- grid lattice (4 of 8 neighbors; edge() adds both directions) ----
  for (let r = 0; r < rows; r++) {
    const km = S[r];
    const diag = km * Math.SQRT2;
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (cells[i] === 0) continue;
      const fi = factor(i);
      // east
      if (c + 1 < cols && cells[i + 1] > 0) {
        const v = vBase * Math.min(fi, factor(i + 1));
        edge(i, i + 1, (km / v) * 60, gridLabel);
      }
      if (r + 1 < rows) {
        const j = i + cols;
        // south
        if (cells[j] > 0) {
          const v = vBase * Math.min(fi, factor(j));
          edge(i, j, (km / v) * 60, gridLabel);
        }
        // south-east
        if (c + 1 < cols && cells[j + 1] > 0) {
          const v = vBase * Math.min(fi, factor(j + 1));
          edge(i, j + 1, (diag / v) * 60, gridLabel);
        }
        // south-west
        if (c - 1 >= 0 && cells[j - 1] > 0) {
          const v = vBase * Math.min(fi, factor(j - 1));
          edge(i, j - 1, (diag / v) * 60, gridLabel);
        }
      }
    }
  }

  // ---- extra nodes ----
  const xPos = []; // [lon, lat] per extra node
  const xName = [];
  const xKind = [];
  const extraNode = (lon, lat, kind, name) => {
    xPos.push([lon, lat]);
    xKind.push(kind);
    xName.push(name);
    return N0 + xPos.length - 1;
  };

  // ---- bridge/tube paths for walk, bike, transit ----
  if (mode !== "drive") {
    const v = mode === "bike" ? CFG.speeds.bike * 1.15 : CFG.speeds.walk * 1.1; // paths are direct
    for (const cr of crossings.crossings) {
      const allowed = mode === "bike" ? cr.bike : cr.walk;
      if (!allowed) continue;
      const a = nearestLandCell(grid, cr.a[0], cr.a[1]);
      const b = nearestLandCell(grid, cr.b[0], cr.b[1]);
      if (a < 0 || b < 0) continue;
      edge(a, b, (cr.km / v) * 60, labId("crossing", cr.name));
    }
  }

  // ---- freeway network for drive ----
  if (mode === "drive") {
    const base = N0;
    const fn = drivenet.nodes;
    for (let i = 0; i < fn.length; i++) {
      extraNode(fn[i][0], fn[i][1], "fwy", "");
    }
    const rampLab = labId("ramp", "ramp");
    for (const [a, b, km, kph, corr] of drivenet.edges) {
      const cname = drivenet.corridors[corr];
      let t = (km / (kph * CFG.fwyEff)) * 60;
      if (rush) {
        const f = rushFactors[cname] ?? CFG.rushFactorDefaults[cname] ?? CFG.rushFactorDefaults.other;
        t *= f;
      }
      const lab = labId(cname === "link" ? "link" : "freeway", cname === "link" ? "connector ramp" : cname);
      edge(base + a, base + b, t, lab);
    }
    // ramp links: every other node, where the node's cell is land
    for (let i = 0; i < fn.length; i += 2) {
      const ci = nearestLandCell(grid, fn[i][0], fn[i][1], 2);
      if (ci >= 0) {
        edge(base + i, ci, CFG.rampMin, rampLab);
      }
    }
  }

  // ---- transit systems ----
  const stationStreet = new Map(); // station id -> node
  if (mode === "transit") {
    const wait = (line) => {
      const h = rush ? line.headway_peak_min : line.headway_off_min;
      const cap = rush ? CFG.transit.waitCapPeak : CFG.transit.waitCapOff;
      return Math.min((h || 15) / 2, cap);
    };
    const runs = (line) => (rush ? line.runs_peak !== false : line.runs_off !== false);

    for (const sys of transit.systems) {
      const stById = new Map(sys.stations.map((s) => [s.id, s]));
      // street nodes + walk access: straight links over open ground only; the grid
      // handles walks around water and over slower terrain
      for (const st of sys.stations) {
        const node = extraNode(st.lon, st.lat, "station", st.name);
        stationStreet.set(st.id, node);
        const [lon, lat] = CFG.transit.walkFrom[st.id] || [st.lon, st.lat];
        const ci = nearestLandCell(grid, lon, lat, 6);
        if (ci < 0) continue;
        const r0 = Math.floor(ci / cols);
        const c0 = ci % cols;
        const km = S[r0];
        const R = Math.ceil(CFG.transit.accessKm / km);
        const walkLab = labId("walk", "walk");
        for (let dr = -R; dr <= R; dr++) {
          for (let dc = -R; dc <= R; dc++) {
            const r = r0 + dr;
            const c = c0 + dc;
            if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
            const j = r * cols + c;
            const d = Math.hypot(dr, dc) * km;
            if (d > CFG.transit.accessKm) continue;
            if (j !== ci && !openGround(grid, r0, c0, dr, dc)) continue;
            const t = Math.max((d / CFG.speeds.walk) * 60, 0.5);
            edge(node, j, t, walkLab);
          }
        }
      }
      // platform nodes per line
      for (const line of sys.lines) {
        if (!runs(line)) continue;
        const w = wait(line);
        const rideLab = labId("ride", line.name, line.color);
        const boardLab = labId("board", line.name, line.color);
        const alightLab = labId("alight", line.name, line.color);
        let prevPlat = -1;
        for (let k = 0; k < line.stations.length; k++) {
          const st = stById.get(line.stations[k]);
          if (!st) { prevPlat = -1; continue; }
          const street = stationStreet.get(st.id);
          const plat = extraNode(st.lon, st.lat, "platform", st.name);
          arc(street, plat, CFG.transit.boardMin + w, boardLab);
          arc(plat, street, CFG.transit.boardMin, alightLab);
          if (prevPlat >= 0) {
            const t = line.seg_min[k - 1];
            if (isFinite(t) && t > 0) edge(prevPlat, plat, t, rideLab);
          }
          prevPlat = plat;
        }
      }
    }
    // inter-system connectors
    const connLab = labId("walk", "transfer walk");
    for (const cn of transit.connectors || []) {
      const a = stationStreet.get(cn.a);
      const b = stationStreet.get(cn.b);
      if (a !== undefined && b !== undefined) edge(a, b, cn.walk_min, connLab);
    }
  }

  // ---- CSR ----
  const N = N0 + xPos.length;
  const E = ea.length;
  const off = new Int32Array(N + 1);
  for (let i = 0; i < E; i++) off[ea[i] + 1]++;
  for (let i = 0; i < N; i++) off[i + 1] += off[i];
  const to = new Int32Array(E);
  const w = new Float32Array(E);
  const lab = new Int32Array(E);
  const cur = off.slice(0, N);
  for (let i = 0; i < E; i++) {
    const p = cur[ea[i]]++;
    to[p] = eb[i];
    w[p] = ew[i];
    lab[p] = el[i];
  }

  const posOf = (n) => (n < N0 ? cellLonLat(grid, n) : xPos[n - N0]);
  const nameOf = (n) => (n < N0 ? null : xName[n - N0]);
  const kindOf = (n) => (n < N0 ? "cell" : xKind[n - N0]);

  return { N, N0, off, to, w, lab, labels, posOf, nameOf, kindOf, mode, rush };
}
