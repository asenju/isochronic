// Hand-rolled canvas map: dark night-atlas basemap, luminous travel-time
// raster, marching-squares contours, transit linework, labels. No tiles,
// no map library; everything is drawn from project data.

import { toWorld, worldToLonLat, D2R } from "./proj.js";
import { buildLUT } from "./colormap.js";
import { contourSegments, smoothField } from "./contour.js";
import { CFG } from "./config.js";

const PALETTE = {
  water: "#060A18",
  waterDeep: "#040710",
  land: "#1A2138",
  landEdge: "rgba(130,168,255,0.22)",
  shoreGlow: "rgba(95,145,255,0.07)",
  fwy: "rgba(130,146,188,0.26)",
  fwyMajor: "rgba(142,158,200,0.36)",
  contour: "rgba(255,232,190,0.36)",
  frontier: "rgba(255,240,210,0.95)",
  label: "#EDE7D8",
  labelDim: "#847E6D",
  halo: "rgba(6,6,8,0.92)",
  station: "rgba(205,216,255,0.85)",
  gold: "#E5C98C",
};

const FONT_UI = "Jost, 'Avenir Next', system-ui, sans-serif";

export class Scene {
  constructor(canvas, overlay, data) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.ctx = canvas.getContext("2d");
    this.octx = overlay.getContext("2d");
    this.data = data;
    this.lut = buildLUT(90);

    const g = data.grid;
    this.worldRect = {
      x0: g.lonMin,
      y0: -g.mTop / D2R,
      w: g.cols * g.dLon,
      h: (g.rows * g.dM) / D2R,
    };

    this.raster = document.createElement("canvas");
    this.raster.width = g.cols;
    this.raster.height = g.rows;
    this.rctx = this.raster.getContext("2d");
    this.rimg = this.rctx.createImageData(g.cols, g.rows);
    this.prevRaster = document.createElement("canvas");
    this.prevRaster.width = g.cols;
    this.prevRaster.height = g.rows;
    this.fadeT = 1;

    this.field = null;
    this.smooth = null;
    this.dialT = 45;
    this.heatmapVisible = true;
    this.cityLabelsVisible = true;
    this.placeTimes = null;
    this.dest = null;
    this.destName = "";
    this.markerPhase = 0;
    this.markerAnimationEnd = 0;
    this.motionReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches || false;

    this.bottomInset = 0; // CSS pixels at the bottom covered by the phone bar

    this.dirty = true;
    this.overlayDirty = true;
    this.onInvalidate = null;
    this._viewSnap = "";

    this.buildStaticPaths();
    this.resize();

    this.view = { cx: 0, cy: 0, scale: 1 };
    this.fit();
  }

  invalidate() {
    this.dirty = true;
    this.overlayDirty = true;
    this.onInvalidate?.();
  }

  invalidateOverlay() {
    this.overlayDirty = true;
    this.onInvalidate?.();
  }

  setHeatmapVisible(visible) {
    this.heatmapVisible = Boolean(visible);
    if (!this.heatmapVisible) this.fadeT = 1;
    this.invalidate();
  }

  setCityLabelsVisible(visible) {
    this.cityLabelsVisible = Boolean(visible);
    this.invalidate();
  }

  // ---------- static geometry ----------
  buildStaticPaths() {
    const land = new Path2D();
    for (const f of this.data.counties.features) {
      const geom = f.geometry;
      const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
      for (const poly of polys) {
        for (const ring of poly) {
          ring.forEach(([lon, lat], i) => {
            const [x, y] = toWorld(lon, lat);
            if (i === 0) land.moveTo(x, y);
            else land.lineTo(x, y);
          });
          land.closePath();
        }
      }
    }
    this.landPath = land;

    this.fwyPath = new Path2D();
    if (this.data.freeways) {
      for (const f of this.data.freeways.features) {
        const c = f.geometry.coordinates;
        for (let i = 0; i < c.length; i++) {
          const [x, y] = toWorld(c[i][0], c[i][1]);
          if (i === 0) this.fwyPath.moveTo(x, y);
          else this.fwyPath.lineTo(x, y);
        }
      }
    }

    // transit linework grouped by color
    this.transitPaths = [];
    const geo = this.data.transitGeometry || {};
    for (const sys of this.data.transit.systems) {
      for (const line of sys.lines) {
        const pts = geo[line.id] ||
          line.stations
            .map((id) => sys.stations.find((s) => s.id === id))
            .filter(Boolean)
            .map((s) => [s.lon, s.lat]);
        if (!pts || pts.length < 2) continue;
        const p = new Path2D();
        pts.forEach(([lon, lat], i) => {
          const [x, y] = toWorld(lon, lat);
          if (i === 0) p.moveTo(x, y);
          else p.lineTo(x, y);
        });
        this.transitPaths.push({
          path: p,
          color: line.color || "#8aa",
          ferry: sys.kind === "ferry",
        });
      }
      // stations as dots
    }
    this.stations = [];
    for (const sys of this.data.transit.systems) {
      for (const st of sys.stations) {
        this.stations.push({ w: toWorld(st.lon, st.lat), name: st.name, kind: sys.kind });
      }
    }
  }

  // ---------- view ----------
  resize() {
    const dpr = window.devicePixelRatio || 1;
    for (const c of [this.canvas, this.overlay]) {
      const { clientWidth, clientHeight } = c;
      c.width = Math.round(clientWidth * dpr);
      c.height = Math.round(clientHeight * dpr);
    }
    this.dpr = dpr;
    this.invalidate();
  }

  fit() {
    const { width, height } = this.canvas;
    const wr = this.worldRect;
    const insetPx = this.bottomInset * this.dpr;
    const panelPx = window.innerWidth <= 760 || insetPx ? 0 : Math.min(350 * this.dpr, width * 0.42); // keep map clear of the panel
    const availW = width - panelPx - 30 * this.dpr;
    const availH = height - insetPx - 40 * this.dpr;
    const scale = Math.min(availW / wr.w, availH / wr.h);
    this.view.scale = scale;
    // park the map content to the right of the side panel
    this.view.cx = wr.x0 + wr.w / 2 - panelPx / 2 / scale;
    this.view.cy = wr.y0 + wr.h / 2 + insetPx / 2 / scale;
    this.minScale = scale * 0.75;
    this.maxScale = scale * 14;
  }

  worldToScreen(x, y) {
    const v = this.view;
    return [
      this.canvas.width / 2 + (x - v.cx) * v.scale,
      this.canvas.height / 2 + (y - v.cy) * v.scale,
    ];
  }

  screenToWorld(px, py) {
    const v = this.view;
    return [
      v.cx + (px * this.dpr - this.canvas.width / 2) / v.scale,
      v.cy + (py * this.dpr - this.canvas.height / 2) / v.scale,
    ];
  }

  screenToLonLat(px, py) {
    const [x, y] = this.screenToWorld(px, py);
    return worldToLonLat(x, y);
  }

  applyTransform(ctx) {
    const v = this.view;
    ctx.setTransform(
      v.scale, 0, 0, v.scale,
      this.canvas.width / 2 - v.cx * v.scale,
      this.canvas.height / 2 - v.cy * v.scale
    );
  }

  // ---------- field ----------
  setField(field, animate = true) {
    const g = this.data.grid;
    if (!animate) this.fadeT = 1;
    if (this.field && animate) {
      this.prevRaster.getContext("2d").drawImage(this.raster, 0, 0);
      this.fadeT = 0;
      this.fadeStart = performance.now();
    }
    this.field = field;
    this.smooth = smoothField(field, g.cols, g.rows, 1);
    this.paintRaster();
    this.buildContours();
    this.invalidate();
  }

  setDial(T) {
    this.dialT = T;
    if (this.field) {
      this.paintRaster();
      this.buildContours();
    }
    this.invalidate();
  }

  colorIndex(minutes) {
    return Math.min(Math.max(Math.round(minutes * 4), 0), 360) * 3;
  }

  paintRaster() {
    const g = this.data.grid;
    const f = this.field;
    const img = this.rimg;
    const d = img.data;
    const lut = this.lut;
    const T = this.dialT;
    for (let i = 0; i < f.length; i++) {
      const o = i * 4;
      const land = g.cells[i] > 0;
      const v = f[i];
      if (!land || !isFinite(v)) {
        d[o + 3] = 0;
        continue;
      }
      const li = this.colorIndex(v);
      if (v <= T) {
        d[o] = lut[li];
        d[o + 1] = lut[li + 1];
        d[o + 2] = lut[li + 2];
        d[o + 3] = 228;
      } else {
        // beyond the dial: keep a dimmed ghost of the gradient
        d[o] = lut[li] * 0.5 + 18;
        d[o + 1] = lut[li + 1] * 0.5 + 22;
        d[o + 2] = lut[li + 2] * 0.5 + 38;
        d[o + 3] = 78;
      }
    }
    this.rctx.putImageData(img, 0, 0);
  }

  buildContours() {
    const g = this.data.grid;
    this.contourPaths = [];
    for (const T of CFG.thresholds) {
      if (T > this.dialT) continue;
      const segs = contourSegments(this.smooth, g.cols, g.rows, T);
      this.contourPaths.push({ T, path: this.segsToPath(segs) });
    }
    const fsegs = contourSegments(this.smooth, g.cols, g.rows, this.dialT);
    this.frontierPath = this.segsToPath(fsegs);
  }

  segsToPath(segs) {
    const g = this.data.grid;
    const p = new Path2D();
    const x0 = this.worldRect.x0;
    const y0 = this.worldRect.y0;
    const sx = g.dLon;
    const sy = g.dM / D2R;
    for (let i = 0; i < segs.length; i += 4) {
      p.moveTo(x0 + segs[i] * sx, y0 + segs[i + 1] * sy);
      p.lineTo(x0 + segs[i + 2] * sx, y0 + segs[i + 3] * sy);
    }
    return p;
  }

  setPlaceTimes(times) {
    this.placeTimes = times;
    this.invalidate();
  }

  setDest(dest, name) {
    this.dest = dest;
    this.destName = name;
    this.markerAnimationEnd = this.motionReduced ? 0 : performance.now() + 1200;
    this.invalidateOverlay();
  }

  setHoverPath(pts) {
    if (pts === this.hoverPath) return;
    this.hoverPath = pts;
    this.invalidateOverlay();
  }

  // ---------- draw ----------
  // The static scene (basemap, raster, contours, labels) only repaints when
  // something changed; the overlay canvas carries the per-frame animation
  // (pulsing dest marker, hover path) so idle frames cost ~nothing.
  needsAnimation(now = performance.now()) {
    return this.fadeT < 1 || (!this.motionReduced && Boolean(this.dest) && now < this.markerAnimationEnd);
  }

  draw(now = performance.now()) {
    const v = this.view;
    const snap = `${v.cx}|${v.cy}|${v.scale}|${this.canvas.width}|${this.canvas.height}`;
    if (snap !== this._viewSnap) {
      this._viewSnap = snap;
      this.dirty = true;
      this.overlayDirty = true;
    }
    if (this.fadeT < 1) this.dirty = true;
    if (this.dirty) {
      this.dirty = false;
      this.drawMain(now);
      if (this.fadeT < 1) this.dirty = true; // keep animating the crossfade
    }
    if (this.overlayDirty || this.needsAnimation(now)) {
      this.overlayDirty = false;
      this.drawDynamic(now);
    }
    return this.needsAnimation(now);
  }

  drawMain(now) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const v = this.view;

    // water background with a soft radial wash
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const grad = ctx.createRadialGradient(W * 0.55, H * 0.4, H * 0.1, W * 0.55, H * 0.45, H * 0.95);
    grad.addColorStop(0, PALETTE.water);
    grad.addColorStop(1, PALETTE.waterDeep);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // land
    this.applyTransform(ctx);
    ctx.fillStyle = PALETTE.land;
    ctx.fill(this.landPath, "evenodd");
    ctx.lineJoin = "round";
    ctx.strokeStyle = PALETTE.shoreGlow;
    ctx.lineWidth = 7 / v.scale;
    ctx.stroke(this.landPath);
    ctx.strokeStyle = PALETTE.landEdge;
    ctx.lineWidth = 1.1 / v.scale;
    ctx.stroke(this.landPath);

    // time raster (clipped to land so smoothing never bleeds into water)
    if (this.heatmapVisible && this.field) {
      const wr = this.worldRect;
      ctx.save();
      ctx.clip(this.landPath, "evenodd");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.globalCompositeOperation = "screen"; // luminous over the dark land
      let k = 1;
      if (this.fadeT < 1) {
        k = Math.min((now - this.fadeStart) / 380, 1);
        this.fadeT = k;
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(this.prevRaster, wr.x0, wr.y0, wr.w, wr.h);
        ctx.globalAlpha = k;
      }
      ctx.drawImage(this.raster, wr.x0, wr.y0, wr.w, wr.h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.restore();
    }

    // freeways: faint structural filaments
    ctx.strokeStyle = v.scale > this.minScale * 3 ? PALETTE.fwyMajor : PALETTE.fwy;
    ctx.lineWidth = 1.0 / v.scale;
    ctx.stroke(this.fwyPath);

    // transit lines
    for (const tp of this.transitPaths) {
      ctx.strokeStyle = tp.color;
      ctx.globalAlpha = tp.ferry ? 0.5 : 0.72;
      ctx.lineWidth = (tp.ferry ? 1.1 : 1.7) / v.scale;
      ctx.setLineDash(tp.ferry ? [5 / v.scale, 6 / v.scale] : []);
      ctx.stroke(tp.path);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // contours
    if (this.heatmapVisible && this.contourPaths) {
      ctx.strokeStyle = PALETTE.contour;
      ctx.lineWidth = 0.9 / v.scale;
      for (const cp of this.contourPaths) {
        if (cp.T === this.dialT) continue;
        ctx.stroke(cp.path);
      }
      // frontier
      ctx.save();
      ctx.strokeStyle = PALETTE.frontier;
      ctx.lineWidth = 2.1 / v.scale;
      ctx.shadowColor = "rgba(255,220,160,0.65)";
      ctx.shadowBlur = 18;
      ctx.stroke(this.frontierPath);
      ctx.restore();
    }

    // stations
    if (v.scale > this.minScale * 2.2) {
      ctx.fillStyle = PALETTE.station;
      const r = 1.6 / v.scale;
      for (const st of this.stations) {
        ctx.beginPath();
        ctx.arc(st.w[0], st.w[1], r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    this.drawLabels(ctx);
    this.drawScaleBar(ctx);
  }

  drawDynamic(now) {
    const ctx = this.octx;
    const v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);

    // hover path
    if (this.hoverPath && this.hoverPath.length > 1) {
      this.applyTransform(ctx);
      ctx.beginPath();
      for (let i = 0; i < this.hoverPath.length; i++) {
        const [x, y] = toWorld(this.hoverPath[i][0], this.hoverPath[i][1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.lineWidth = 1.6 / v.scale;
      ctx.setLineDash([4 / v.scale, 4 / v.scale]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this.drawMarker(ctx, now, this.dest);
  }

  drawLabels(ctx) {
    const v = this.view;
    const zoomK = v.scale / this.minScale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const px = (n) => n * this.dpr;
    const occupied = [];
    const collide = (x, y, w, h) => {
      for (const b of occupied) {
        if (x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y) return true;
      }
      return false;
    };

    const drawPlace = (p) => {
      const need = p.pri === 1 ? 0 : p.pri === 2 ? 1.7 : 3.4;
      if (zoomK < need) return;
      const [wx, wy] = toWorld(p.lon, p.lat);
      const [sx, sy] = this.worldToScreen(wx, wy);
      if (sx < 0 || sy < 0 || sx > this.canvas.width || sy > this.canvas.height) return;

      const t = this.placeTimes ? this.placeTimes.get(p.name) : null;
      const reachable = t != null && isFinite(t);
      // pri-1 cities set in engraved letterspaced capitals, minor places quiet
      const major = p.pri === 1;
      const fs = px(major ? 10.5 : p.pri === 2 ? 10 : 9.5);
      ctx.font = `${major ? 500 : 400} ${fs}px ${FONT_UI}`;
      ctx.letterSpacing = major ? `${0.12 * fs}px` : `${0.02 * fs}px`;
      const name = major ? p.name.toUpperCase() : p.name;
      const mins = reachable ? ` ${Math.round(t)}′` : "";
      const nameW = ctx.measureText(name).width;
      const minsW = mins ? ctx.measureText(mins).width : 0;
      const w = nameW + minsW;
      const h = fs * 1.25;
      const x = sx - w / 2;
      const y = sy - h - px(2);
      if (collide(x - px(3), y - px(2), w + px(6), h + px(4))) return;
      occupied.push({ x: x - px(3), y: y - px(2), w: w + px(6), h: h + px(4) });

      ctx.textBaseline = "alphabetic";
      ctx.lineJoin = "round";
      ctx.strokeStyle = PALETTE.halo;
      ctx.lineWidth = px(3);
      const baseY = y + fs;
      ctx.strokeText(name, x, baseY);
      ctx.fillStyle = reachable ? PALETTE.label : PALETTE.labelDim;
      ctx.fillText(name, x, baseY);
      if (mins) {
        const li = this.colorIndex(t);
        ctx.strokeText(mins, x + nameW, baseY);
        ctx.fillStyle = `rgb(${Math.min(this.lut[li] + 40, 255)},${Math.min(this.lut[li + 1] + 40, 255)},${Math.min(this.lut[li + 2] + 40, 255)})`;
        ctx.fillText(mins, x + nameW, baseY);
      }
      // tiny anchor dot
      ctx.fillStyle = "rgba(220,228,250,0.5)";
      ctx.beginPath();
      ctx.arc(sx, sy, px(1.2), 0, Math.PI * 2);
      ctx.fill();
    };

    const places = this.cityLabelsVisible ? this.data.places.places : [];
    const order = [...places].sort((a, b) => a.pri - b.pri);
    for (const p of order) drawPlace(p);
  }

  drawMarker(ctx, now, pin) {
    if (!pin) return;
    const [wx, wy] = toWorld(pin.lon, pin.lat);
    const [sx, sy] = this.worldToScreen(wx, wy);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const px = (n) => n * this.dpr;
    const pulse = pin !== this.dest || this.motionReduced || now >= this.markerAnimationEnd
      ? 0
      : (Math.sin(now / 180) + 1) / 2;

    ctx.beginPath();
    ctx.arc(sx, sy, px(11 + pulse * 5), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(229,201,140,${0.5 - pulse * 0.35})`;
    ctx.lineWidth = px(1.2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, px(5.5), 0, Math.PI * 2);
    ctx.fillStyle = "#0A0E1C";
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = px(1.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, px(1.7), 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
  }

  drawScaleBar(ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const px = (n) => n * this.dpr;
    // world units are degrees of lon; km per degree at map center latitude
    const [, latC] = worldToLonLat(this.view.cx, this.view.cy);
    const kmPerUnit = 111.32 * Math.cos((latC * Math.PI) / 180);
    const targetPx = px(90);
    const kmRaw = (targetPx / this.view.scale) * kmPerUnit;
    const steps = [1, 2, 5, 10, 20, 50];
    const km = steps.reduce((a, b) => (Math.abs(b - kmRaw) < Math.abs(a - kmRaw) ? b : a));
    const wpx = (km / kmPerUnit) * this.view.scale;
    const x = this.canvas.width - wpx - px(26);
    const y = this.canvas.height - px(24 + this.bottomInset);
    ctx.strokeStyle = "rgba(220,228,250,0.55)";
    ctx.lineWidth = px(1.2);
    ctx.beginPath();
    ctx.moveTo(x, y - px(3));
    ctx.lineTo(x, y);
    ctx.lineTo(x + wpx, y);
    ctx.lineTo(x + wpx, y - px(3));
    ctx.stroke();
    ctx.font = `400 ${px(9)}px ${FONT_UI}`;
    ctx.letterSpacing = `${0.08 * px(9)}px`;
    ctx.fillStyle = "rgba(237,231,216,0.6)";
    ctx.fillText(`${km} km`, x + wpx / 2 - px(10), y - px(6));
  }
}
