import { CFG } from "./config.js";
import { Router } from "./router.js";
import { Scene } from "./render.js";
import { UI, Tooltip, legHTML, MODE_LABEL } from "./ui.js";
import { toWorld } from "./proj.js";
import { nearestLandCell, cellOf, rowGroundKm } from "./graph.js";

const escHTML = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

async function fetchJSON(url, optional = false) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch {
    if (optional) return null;
    throw new Error(`Failed to load ${url}`);
  }
}

function decodeCells(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const veilMsg = (m) => {
  const el = document.getElementById("veilMsg");
  if (el) el.textContent = m;
};

async function boot() {
  veilMsg("Loading schedules and map data…");
  const regionsReg = await fetchJSON("data/regions.json");
  const h = new URLSearchParams(location.hash.slice(1));
  const region = regionsReg.regions.find((r) => r.id === h.get("reg")) ||
    regionsReg.regions.find((r) => r.id === regionsReg.default);
  const regionId = region.id;
  Object.assign(CFG, region.cfg);
  document.title = "Isochronic | " + region.name + " in minutes";

  for (const el of document.querySelectorAll("#about [data-region]")) {
    el.hidden = el.dataset.region !== regionId;
  }

  const D = region.dir;
  const [gridRaw, transit, drivenet, places, crossings, counties, freeways, transitGeometry, rushFactors] =
    await Promise.all([
      fetchJSON(`${D}/grid.json`),
      fetchJSON(`${D}/transit.json`),
      fetchJSON(`${D}/drivenet.json`),
      fetchJSON(`${D}/places.json`),
      fetchJSON(`${D}/crossings.json`),
      fetchJSON(`${D}/counties.json`),
      fetchJSON(`${D}/freeways_render.json`, true),
      fetchJSON(`${D}/transit_geometry.json`, true),
      fetchJSON(D + "/rush.json"),
    ]);
  const grid = { ...gridRaw, cells: decodeCells(gridRaw.cells) };
  const data = { grid, transit, drivenet, places, crossings, counties, freeways, transitGeometry, rushFactors };

  veilMsg("Building the street, rail & ferry networks…");
  await new Promise((r) => setTimeout(r, 30)); // let the veil paint

  const router = new Router(data);
  const canvas = document.getElementById("scene");
  const overlay = document.getElementById("overlay");
  const scene = new Scene(canvas, overlay, data);
  const tooltip = new Tooltip(document.getElementById("tooltip"));

  // precompute place cells + screen-independent info
  const placeCells = new Map();
  for (const p of places.places) {
    placeCells.set(p.name, nearestLandCell(grid, p.lon, p.lat, 8));
  }
  const S = rowGroundKm(grid);

  const state = {
    region: regionId,
    regionName: region.name,
    tagline: region.tagline,
    modeNotes: region.modeNotes || {},
    mode: "drive",
    rush: true,
    T: 45,
    dir: "to", // "to": minutes from everywhere to the pin; "from": minutes from the pin to everywhere
    anchorIdx: 0,
    customDest: null,
    dest: { lon: places.anchors[0].lon, lat: places.anchors[0].lat },
    destName: places.anchors[0].name,
  };

  if (Object.hasOwn(MODE_LABEL, h.get("m"))) state.mode = h.get("m");
  if (h.has("r")) state.rush = h.get("r") === "1";
  if (h.get("dir") === "from") state.dir = "from";
  if (h.has("t")) state.T = Math.max(10, Math.min(90, 5 * Math.round((+h.get("t") || 45) / 5)));

  const anchor = Number(h.get("a"));
  if (Number.isInteger(anchor) && places.anchors[anchor]) {
    state.anchorIdx = anchor;
    const { lon, lat, name } = places.anchors[anchor];
    state.dest = { lon, lat };
    state.destName = name;
  }
  if (h.has("lon") && h.has("lat")) pin(+h.get("lon"), +h.get("lat"));

  function pin(lon, lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) >= 90 || Math.abs(lon) > 180) return false;
    if (nearestLandCell(grid, lon, lat, 4) < 0) return false;
    state.customDest = state.dest = { lon, lat };
    const near = nearestPlaceName(lon, lat);
    state.destName = near ? "Pin near " + near : "Custom pin";
    return true;
  }

  function params(region = regionId) {
    return new URLSearchParams({
      reg: region, m: state.mode, r: state.rush ? "1" : "0", dir: state.dir, t: String(state.T),
    });
  }

  function updateHash() {
    const p = params();
    if (state.customDest) {
      p.set("lon", state.dest.lon.toFixed(5));
      p.set("lat", state.dest.lat.toFixed(5));
    } else {
      p.set("a", String(state.anchorIdx));
    }
    history.replaceState(null, "", "#" + p);
  }

  let res = null;

  function nearestPlaceName(lon, lat, maxKm = 2.4) {
    let best = null;
    let bd = maxKm;
    const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
    for (const p of places.places) {
      const d = Math.hypot((p.lon - lon) * kx, (p.lat - lat) * 110.6);
      if (d < bd) {
        bd = d;
        best = p.name;
      }
    }
    return best;
  }

  function placeTimeMap() {
    const times = new Map();
    for (const p of places.places) {
      const c = placeCells.get(p.name);
      times.set(p.name, c >= 0 ? res.dist[c] : Infinity);
    }
    return times;
  }

  function recompute(animate = true) {
    clearHover();
    res = router.run(state.dest, state.mode, state.rush);
    if (!res) return;
    scene.setDest(state.dest, state.destName);
    scene.dialT = state.T;
    scene.setField(res.dist.subarray(0, grid.cells.length), animate && !scene.motionReduced);

    const times = placeTimeMap();
    scene.setPlaceTimes(times);

    const rows = places.places
      .map((p) => ({ name: p.name, t: times.get(p.name) }))
      .sort((a, b) => {
        const fa = isFinite(a.t) ? a.t : 1e9;
        const fb = isFinite(b.t) ? b.t : 1e9;
        return fa - fb || a.name.localeCompare(b.name);
      });
    ui.setPlaces(rows);
    updateStats(times);
    ui.syncControls();
    updateHash();
  }

  function updateStats(times) {
    const g = grid;
    let area = 0;
    for (let r = 0; r < g.rows; r++) {
      const a = S[r] * S[r];
      const base = r * g.cols;
      for (let c = 0; c < g.cols; c++) {
        const i = base + c;
        if (g.cells[i] > 0 && res.dist[i] <= state.T) area += a;
      }
    }
    let n = 0;
    let total = 0;
    for (const t of times.values()) {
      total++;
      if (t <= state.T) n++;
    }
    const rel = state.dir === "from" ? "from" : "to";
    ui.setStats(
      `<b>${n}</b> of ${total} places within <b>${state.T} min</b> ${rel} <b>${escHTML(state.destName)}</b> · <b>${Math.round(area).toLocaleString()}</b> km² of land`
    );
  }

  const cb = {
    anchors: () => places.anchors,
    regions: () => regionsReg.regions.map((r) => ({ id: r.id, name: r.name })),
    setRegion(id) {
      if (id === state.region) return;
      history.replaceState(null, "", "#" + params(id));
      location.reload();
    },
    setDir(dir) {
      state.dir = dir;
      if (tapped) clearHover();
      updateStats(placeTimeMap());
      ui.syncControls();
      updateHash();
    },
    setAnchor(i) {
      state.anchorIdx = i;
      state.customDest = null;
      const a = places.anchors[i];
      state.dest = { lon: a.lon, lat: a.lat };
      state.destName = a.name;
      recompute();
    },
    setMode(m) {
      if (m === state.mode) return;
      state.mode = m;
      veilCompute(() => recompute());
    },
    setRush(r) {
      if (r === state.rush) return;
      state.rush = r;
      veilCompute(() => recompute());
    },
    setT(t) {
      state.T = t;
      scene.setDial(t);
      if (res) updateStats(placeTimeMap());
      ui.syncControls();
      updateHash();
    },
    focusPlace(name) {
      const p = places.places.find((x) => x.name === name);
      if (!p) return;
      const [wx, wy] = toWorld(p.lon, p.lat);
      scene.view.cx = wx;
      scene.view.cy = wy;
      scene.view.scale = Math.max(scene.view.scale, scene.minScale * 3.2);
      if (ui.phone.matches) {
        // center it in the strip of map above the open sheet
        const covered = window.innerHeight - ui.root.getBoundingClientRect().top;
        scene.view.cy += (covered * scene.dpr) / 2 / scene.view.scale;
      }
      scene.invalidate();
    },
    openAbout,
    closeAbout,
  };

  const ui = new UI(document.getElementById("panel"), state, cb);
  document.getElementById("panelCollapse").addEventListener("click", () => tapped && clearHover());

  // keep the map and scale bar clear of the phone bar
  function fitPhoneBar() {
    ui.arrange();
    const bar = ui.barHeight();
    scene.bottomInset = bar && bar + overlay.clientHeight - window.innerHeight;
  }
  fitPhoneBar();
  if (scene.bottomInset) scene.fit();

  // a quick veil for mode/rush switches (graph builds can take ~200ms first time)
  function veilCompute(fn) {
    document.body.classList.add("busy");
    requestAnimationFrame(() => {
      setTimeout(() => {
        fn();
        document.body.classList.remove("busy");
      }, 10);
    });
  }

  // ---------- pointer interactions ----------
  const pointers = new Map();
  let panState = null;
  let moved = 0;
  let pinch0 = null;

  overlay.addEventListener("pointerdown", (e) => {
    overlay.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    clearHover();
    if (pointers.size === 1) {
      panState = { x: e.clientX, y: e.clientY, cx: scene.view.cx, cy: scene.view.cy };
      moved = 0;
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinch0 = {
        d: Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]),
        scale: scene.view.scale,
        mid: [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2],
      };
      panState = null;
    }
  });

  overlay.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch0 && pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      const k = d / Math.max(pinch0.d, 1);
      const ns = Math.min(Math.max(pinch0.scale * k, scene.minScale), scene.maxScale);
      zoomAt(pinch0.mid[0], pinch0.mid[1], ns);
      return;
    }
    if (panState && pointers.size === 1) {
      const dx = e.clientX - panState.x;
      const dy = e.clientY - panState.y;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      scene.view.cx = panState.cx - (dx * scene.dpr) / scene.view.scale;
      scene.view.cy = panState.cy - (dy * scene.dpr) / scene.view.scale;
      scene.invalidate();
      tooltip.hide();
      return;
    }
    if (e.pointerType !== "touch") hover(e.clientX, e.clientY);
  });

  const endPointer = (e) => {
    const known = pointers.has(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch0 = null;
    if (pointers.size === 0) {
      if (known && panState && moved < 6 && e.type === "pointerup") {
        if (e.pointerType === "touch") {
          hover(e.clientX, e.clientY, true);
        } else {
          const [lon, lat] = scene.screenToLonLat(e.clientX, e.clientY);
          if (pin(lon, lat)) recompute();
        }
      }
      panState = null;
    }
  };
  overlay.addEventListener("pointerup", endPointer);
  overlay.addEventListener("pointercancel", endPointer);
  // no mouse events after a tap: they would take focus from the trip card
  overlay.addEventListener("touchend", (e) => e.preventDefault());

  function zoomAt(px, py, newScale) {
    const [wx, wy] = scene.screenToWorld(px, py);
    scene.view.scale = newScale;
    const [nx, ny] = scene.screenToWorld(px, py);
    scene.view.cx += wx - nx;
    scene.view.cy += wy - ny;
    scene.invalidate();
  }

  overlay.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * 0.0016);
      const ns = Math.min(Math.max(scene.view.scale * k, scene.minScale), scene.maxScale);
      zoomAt(e.clientX, e.clientY, ns);
      clearHover();
    },
    { passive: false }
  );

  overlay.addEventListener("keydown", (e) => {
    const panKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
    if (panKeys.has(e.key)) {
      e.preventDefault();
      const step = (64 * scene.dpr) / scene.view.scale;
      if (e.key === "ArrowLeft") scene.view.cx -= step;
      if (e.key === "ArrowRight") scene.view.cx += step;
      if (e.key === "ArrowUp") scene.view.cy -= step;
      if (e.key === "ArrowDown") scene.view.cy += step;
      scene.invalidate();
      tooltip.hide();
      return;
    }
    if (["+", "=", "-", "_"].includes(e.key)) {
      e.preventDefault();
      const factor = e.key === "+" || e.key === "=" ? 1.18 : 1 / 1.18;
      const scale = Math.min(Math.max(scene.view.scale * factor, scene.minScale), scene.maxScale);
      zoomAt(window.innerWidth / 2, window.innerHeight / 2, scale);
      tooltip.hide();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const [lon, lat] = scene.screenToLonLat(window.innerWidth / 2, window.innerHeight / 2);
      if (pin(lon, lat)) recompute();
    }
  });

  function clearHover() {
    hoverPending = null;
    tapped = null;
    tooltip.hide();
    scene.setHoverPath(null);
  }
  // With a mouse resting on the map, touching the card's button counts as the mouse leaving.
  overlay.addEventListener("mouseleave", () => tapped || clearHover());

  let hoverPending = null;
  function hover(px, py, tap = false) {
    hoverPending = [px, py, tap];
    requestFrame();
  }

  // On touch, a tap opens a trip card and the pin moves from the card's button.
  let tapped = null; // [lon, lat] of the open card
  tooltip.el.addEventListener("click", (e) => {
    if (!tapped || !e.target.closest(".tt-pin")) return;
    if (pin(...tapped)) recompute();
    overlay.focus();
  });

  function showTrip(px, py, html, tap) {
    if (!tap) return tooltip.show(px, py, html);
    const phone = ui.phone.matches;
    if (phone) ui.setCollapsed(true);
    const bar = getComputedStyle(document.getElementById("panelBar"));
    tooltip.showCard(px, py, `${html}<button type="button" class="tt-pin">Set pin here</button>`, {
      left: phone ? parseFloat(bar.paddingLeft) : 8,
      right: window.innerWidth - (phone ? parseFloat(bar.paddingRight) : 8),
      top: phone ? document.querySelector(".credits").getBoundingClientRect().bottom + 8 : 8,
      bottom: window.innerHeight - ui.barHeight() - 8,
    });
    tooltip.el.focus({ preventScroll: true });
  }

  function processHover() {
    if (!hoverPending || !res) return;
    const [px, py, tap] = hoverPending;
    hoverPending = null;
    const [lon, lat] = scene.screenToLonLat(px, py);
    const cell = tap ? nearestLandCell(grid, lon, lat, 4) : cellOf(grid, lon, lat);
    tapped = tap && cell >= 0 ? [lon, lat] : null;
    if (cell < 0 || grid.cells[cell] === 0) {
      tooltip.hide();
      scene.setHoverPath(null);
      return;
    }
    const t = res.dist[cell];
    const near = nearestPlaceName(lon, lat);
    const fromMode = state.dir === "from";
    const hereTxt = near
      ? `${fromMode ? "to" : "from"} near <b>${near}</b>`
      : fromMode ? "to here" : "from here";
    if (!isFinite(t)) {
      showTrip(px, py, `<div class="tt-head" id="ttHead"><span class="tt-time">No route</span> ${hereTxt}</div><div class="tt-sub">beyond the ${CFG.maxMinutes}-minute horizon by ${MODE_LABEL[state.mode].toLowerCase()}</div>`, tap);
      scene.setHoverPath(null);
      return;
    }
    let bd = router.breakdown(res, cell);
    scene.setHoverPath(bd ? bd.path : null);
    if (bd && fromMode) {
      // legs come back hovered-cell -> pin; flip them into travel order
      bd = {
        ...bd,
        legs: bd.legs
          .slice()
          .reverse()
          .map((l) => ({ ...l, fromName: l.toName, toName: l.fromName })),
      };
    }
    showTrip(
      px,
      py,
      `<div class="tt-head" id="ttHead"><span class="tt-time">${Math.round(t)} min</span> ${hereTxt}</div>
       <div class="tt-sub">${fromMode ? "from" : "to"} ${escHTML(state.destName)} · ${MODE_LABEL[state.mode].toLowerCase()}${state.rush && ["drive", "transit"].includes(state.mode) ? " · rush" : ""}</div>
       <div class="tt-legs">${legHTML(bd)}</div>`,
      tap
    );
  }

  // keyboard
  window.addEventListener("keydown", (e) => {
    if (!aboutEl.hidden || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    const modes = Object.keys(MODE_LABEL);
    if (e.key >= "1" && e.key <= "4") cb.setMode(modes[+e.key - 1]);
    if (["drive", "transit"].includes(state.mode) && e.key.toLowerCase() === "r") cb.setRush(!state.rush);
  });

  let lastW = window.innerWidth;
  let lastH = window.innerHeight;
  ui.phone.addEventListener("change", fitPhoneBar);
  window.addEventListener("resize", () => {
    if (tapped) clearHover();
    fitPhoneBar();
    scene.resize();
    // big viewport jumps (window moved between monitors, dev-tools emulation)
    // deserve a re-fit; small nudges keep the user's pan/zoom
    if (Math.abs(window.innerWidth - lastW) > 200 || Math.abs(window.innerHeight - lastH) > 200) {
      scene.fit();
    }
    lastW = window.innerWidth;
    lastH = window.innerHeight;
  });

  // about modal
  const aboutEl = document.getElementById("about");
  function openAbout() {
    ui.openDialogLayer(aboutEl, document.getElementById("aboutClose"));
  }
  function closeAbout() {
    return ui.closeDialogLayer(aboutEl);
  }
  document.getElementById("aboutClose").addEventListener("click", closeAbout);
  aboutEl.addEventListener("click", (e) => {
    if (e.target === aboutEl) closeAbout();
  });

  // ---------- render loop ----------
  veilMsg(region.veil || "Routing…");
  recompute(false);
  let frameQueued = false;
  function requestFrame() {
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(frame);
  }
  function frame(now) {
    frameQueued = false;
    processHover();
    if (scene.draw(now)) requestFrame();
  }
  scene.onInvalidate = requestFrame;
  requestFrame();

  document.getElementById("veil").classList.add("gone");
  setTimeout(() => document.getElementById("veil").remove(), 900);
}

boot().catch((e) => {
  console.error(e);
  veilMsg("Unable to load the atlas. Please serve this directory over HTTP and reload.");
});
