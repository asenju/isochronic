// Side panel, tooltip, list, and modal. Pure DOM, no framework.

import { cssGradient, cssColor } from "./colormap.js";

const GLYPHS = {
  transit:
    '<svg viewBox="0 0 16 16"><path d="M4 1.5h8c1.1 0 2 .9 2 2v7c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2v-7c0-1.1.9-2 2-2zm-.5 3.5v3h9v-3h-9zM5 11.6a1.1 1.1 0 100-2.2 1.1 1.1 0 000 2.2zm6 0a1.1 1.1 0 100-2.2 1.1 1.1 0 000 2.2zM4.5 13.2L3 15h1.7l1.2-1.5h4.2l1.2 1.5H13l-1.5-1.8H4.5z"/></svg>',
  drive:
    '<svg viewBox="0 0 16 16"><path d="M3.6 3.8c.2-.7.9-1.3 1.7-1.3h5.4c.8 0 1.5.6 1.7 1.3l.9 2.8c.7.2 1.2.8 1.2 1.6v3.3c0 .5-.4.9-.9.9h-.7c-.5 0-.9-.4-.9-.9v-.6H4v.6c0 .5-.4.9-.9.9h-.7c-.5 0-.9-.4-.9-.9V8.2c0-.8.5-1.4 1.2-1.6l.9-2.8zm1.2.4l-.7 2.1h7.8l-.7-2.1a.5.5 0 00-.5-.4H5.3a.5.5 0 00-.5.4zM4.7 9.9a1 1 0 100-2 1 1 0 000 2zm6.6 0a1 1 0 100-2 1 1 0 000 2z"/></svg>',
  bike:
    '<svg viewBox="0 0 16 16"><path d="M9.4 2.8a1 1 0 110-2 1 1 0 010 2zM3.8 14a3 3 0 110-6 3 3 0 010 6zm0-1.2a1.8 1.8 0 100-3.6 1.8 1.8 0 000 3.6zm8.4 1.2a3 3 0 110-6 3 3 0 010 6zm0-1.2a1.8 1.8 0 100-3.6 1.8 1.8 0 000 3.6zM7.1 4.5l2 2.3.2 3.4H8.1l-.2-2.8-2.2-2.4c-.4-.4-.3-1 .1-1.4l1.7-1.4.9.9-1.3 1.4zm3.2.7l-.6-1.1h2.4v1.1h-1.8z"/></svg>',
  walk:
    '<svg viewBox="0 0 16 16"><path d="M8.6 3a1.1 1.1 0 110-2.2A1.1 1.1 0 018.6 3zM6.2 15l1.2-4.6-1.5-1.6.3-3.5L4 6.7l-.5-1 3-2c.4-.2.8-.3 1.2-.1l1.6.8c.3.2.5.4.6.7l.6 1.7 1.9.8-.4 1-2.3-.9-.8-1.6-.5 2.6 1.6 1.8L11.2 15h-1.3l-1-3.8-1.4 1.2L6.9 15H6.2z"/></svg>',
};

export const MODE_LABEL = {
  drive: "Drive",
  transit: "Transit",
  bike: "Bike",
  walk: "Walk",
};

// Phones, upright or sideways. style.css uses the same query.
const PHONE = "(max-width: 760px), (max-height: 500px) and (pointer: coarse)";

const esc = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export class UI {
  constructor(root, state, cb) {
    this.root = root;
    this.state = state;
    this.cb = cb;
    this.dialogStack = [];
    this.phone = window.matchMedia(PHONE);
    this.build();
    this.bindPanelCollapse();
    this.bindDialogKeyboard();
  }

  dialogFocusables(modal) {
    if (!modal) return [];
    return [...modal.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
    )].filter((element) => !element.hidden && element.getClientRects().length > 0);
  }

  bindDialogKeyboard() {
    document.addEventListener("keydown", (e) => {
      const entry = this.dialogStack.at(-1);
      if (!entry) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.cb.closeAbout();
        return;
      }
      if (e.key === "Tab") {
        const focusable = this.dialogFocusables(entry.modal);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }, true);
  }

  openDialogLayer(modal, focusTarget) {
    if (!modal) return false;
    const existing = this.dialogStack.findIndex((entry) => entry.modal === modal);
    if (existing >= 0) this.dialogStack.splice(existing, 1);
    const parent = this.dialogStack.at(-1)?.modal;
    if (parent && !parent.hidden) {
      parent.inert = true;
      parent.setAttribute("aria-hidden", "true");
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal.hidden = false;
    modal.inert = false;
    modal.removeAttribute("aria-hidden");
    this.dialogStack.push({ modal, opener });
    requestAnimationFrame(() => (focusTarget || this.dialogFocusables(modal)[0] || modal).focus?.());
    return true;
  }

  closeDialogLayer(modal) {
    if (!modal || modal.hidden) return false;
    const index = this.dialogStack.findLastIndex((entry) => entry.modal === modal);
    const [entry] = index >= 0 ? this.dialogStack.splice(index, 1) : [{ modal, opener: null }];
    modal.hidden = true;
    modal.inert = false;
    modal.removeAttribute("aria-hidden");
    const parent = this.dialogStack.at(-1)?.modal;
    if (parent && !parent.hidden) {
      parent.inert = false;
      parent.removeAttribute("aria-hidden");
    }
    requestAnimationFrame(() => entry.opener?.focus?.());
    return true;
  }

  build() {
    const s = this.state;
    const anchors = this.cb.anchors();
    this.root.innerHTML = `
      <button class="panel-collapse-toggle panel-collapse-toggle-left" id="panelCollapse" type="button" aria-controls="panel" aria-expanded="true" aria-label="Collapse navigation panel" title="Collapse navigation panel">
        <span aria-hidden="true">‹</span>
      </button>
      <div class="panel-bar" id="panelBar"></div>
      <div class="panel-body" id="panelBody">
      <div class="brand">
        <h1>Isochronic</h1>
        <p class="sub">${s.tagline || "Measured in minutes"}</p>
        <div class="region-tabs" id="regionTabs" role="group" aria-label="Map region">
          ${this.cb
            .regions()
            .map((r) => `<button type="button" data-region="${r.id}" class="${r.id === s.region ? "on" : ""}" aria-pressed="${r.id === s.region}">${r.name}</button>`)
            .join("")}
        </div>
      </div>

      <section class="block commute-block">
        <label class="eyebrow">Commute settings</label>
        <div class="dir" id="dir" role="group" aria-label="Travel direction">
          <button type="button" data-dir="to" class="${s.dir === "to" ? "on" : ""}" aria-pressed="${s.dir === "to"}">Travel to</button>
          <button type="button" data-dir="from" class="${s.dir === "from" ? "on" : ""}" aria-pressed="${s.dir === "from"}">Travel from</button>
        </div>
        <div class="dest-row">
          <select id="anchorSel" aria-label="Commute destination">
            ${anchors.map((a, i) => `<option value="${i}">${a.name}</option>`).join("")}
            <option value="custom" id="customOpt" hidden>Custom pin</option>
          </select>
        </div>
        <label class="commute-mode-label">Travel mode</label>
        <div class="modes" id="modes" role="group" aria-label="Travel mode">
          ${Object.keys(MODE_LABEL)
            .map(
              (m) => `<button type="button" data-mode="${m}" class="${m === s.mode ? "on" : ""}" aria-pressed="${m === s.mode}" title="${MODE_LABEL[m]}">
                 ${GLYPHS[m]}<span>${MODE_LABEL[m]}</span></button>`
            )
            .join("")}
        </div>
        <p class="mode-gap" id="modeGap" hidden></p>
        <div class="rush" id="rush" role="group" aria-label="Time of day">
          <button type="button" data-rush="0" class="${!s.rush ? "on" : ""}" aria-pressed="${!s.rush}">Midday</button>
          <button type="button" data-rush="1" class="${s.rush ? "on" : ""}" aria-pressed="${s.rush}">Rush hour</button>
        </div>
        <div class="dial-head">
          <label class="eyebrow">Within</label>
          <div class="dial-read"><b id="dialVal">${s.T}</b> min</div>
        </div>
        <input type="range" id="dial" min="10" max="90" step="5" value="${s.T}" aria-label="Travel time threshold" aria-valuetext="${s.T} minutes" />
        <div class="legend">
          <div class="legend-bar" style="background:${cssGradient()}"></div>
          <div class="legend-ticks"><span>0</span><span>15</span><span>30</span><span>45</span><span>60</span><span>75</span><span>90</span></div>
        </div>
        <p class="stats" id="stats"></p>
        <details class="compact-help commute-help">
          <summary>How travel time works</summary>
          <p id="destHint"></p>
          <p id="modeNote"></p>
        </details>
      </section>

      <details class="places-disclosure" open>
        <summary>Nearby places <span>ranked by travel time</span></summary>
        <div class="places-disclosure-body">
          <div class="list-head">
            <input id="filter" type="text" aria-label="Filter nearby places" placeholder="Filter places…" autocomplete="off" spellcheck="false"/>
          </div>
          <ol class="places" id="placeList"></ol>
        </div>
      </details>

      <footer>
        <button class="linkish" id="aboutBtn">About the data & methodology</button>
      </footer>
      </div>
    `;

    this.els = {
      anchorSel: this.root.querySelector("#anchorSel"),
      customOpt: this.root.querySelector("#customOpt"),
      regionTabs: this.root.querySelector("#regionTabs"),
      dir: this.root.querySelector("#dir"),
      destHint: this.root.querySelector("#destHint"),
      modes: this.root.querySelector("#modes"),
      rush: this.root.querySelector("#rush"),
      dial: this.root.querySelector("#dial"),
      dialVal: this.root.querySelector("#dialVal"),
      stats: this.root.querySelector("#stats"),
      placeList: this.root.querySelector("#placeList"),
      filter: this.root.querySelector("#filter"),
      modeNote: this.root.querySelector("#modeNote"),
      modeGap: this.root.querySelector("#modeGap"),
    };

    this.els.anchorSel.addEventListener("change", (e) => {
      if (e.target.value !== "custom") this.cb.setAnchor(+e.target.value);
    });
    this.els.dir.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-dir]");
      if (b) this.cb.setDir(b.dataset.dir);
    });
    this.els.regionTabs.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-region]");
      if (b) this.cb.setRegion(b.dataset.region);
    });
    this.els.modes.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]");
      if (b) this.cb.setMode(b.dataset.mode);
    });
    this.els.rush.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-rush]");
      if (b) this.cb.setRush(b.dataset.rush === "1");
    });
    this.els.dial.addEventListener("input", (e) => this.cb.setT(+e.target.value));
    this.els.filter.addEventListener("input", () => this.renderList());

    this.root.querySelector("#aboutBtn").addEventListener("click", () => this.cb.openAbout());
  }

  bindPanelCollapse() {
    document.getElementById("panelCollapse").addEventListener("click", () => {
      this.setCollapsed(!document.body.classList.contains("panel-left-collapsed"));
    });
    this.arrange();
  }

  setCollapsed(collapsed) {
    const button = document.getElementById("panelCollapse");
    document.body.classList.toggle("panel-left-collapsed", collapsed);
    button.querySelector("span").textContent = collapsed ? "›" : "‹";
    button.setAttribute("aria-expanded", String(!collapsed));
    button.title = this.phone.matches
      ? `${collapsed ? "More" : "Close"} settings and places`
      : `${collapsed ? "Expand" : "Collapse"} navigation panel`;
    button.setAttribute("aria-label", button.title);
    this.root.scrollTop = 0;
    document.getElementById("panelBody").scrollTop = 0;
  }

  // On phones the destination, mode and time slider move into a bar that stays on
  // screen, and the rest of the panel becomes a sheet that opens from it.
  arrange() {
    const phone = this.phone.matches;
    if (phone === this.arrangedForPhone) return;
    this.arrangedForPhone = phone;
    const find = (selector) => this.root.querySelector(selector);
    const [toggle, dest, dialHead] = ["#panelCollapse", ".dest-row", ".dial-head"].map(find);
    const { modes, dial } = this.els;
    if (phone) {
      find("#panelBar").append(dest, modes, dialHead, dial, toggle);
    } else {
      this.root.prepend(toggle);
      this.els.dir.after(dest);
      find(".commute-mode-label").after(modes);
      find(".legend").before(dialHead, dial);
    }
    this.setCollapsed(phone);
  }

  // Height of the phone bar, with the strip below it for the home indicator.
  barHeight() {
    if (!this.phone.matches) return 0;
    const body = document.getElementById("panelBody");
    return document.getElementById("panelBar").offsetHeight + parseFloat(getComputedStyle(body).paddingBottom);
  }

  syncControls() {
    const s = this.state;
    for (const b of this.els.regionTabs.querySelectorAll("button")) {
      const selected = b.dataset.region === s.region;
      b.classList.toggle("on", selected);
      b.setAttribute("aria-pressed", String(selected));
    }
    for (const b of this.els.dir.querySelectorAll("button")) {
      const selected = b.dataset.dir === s.dir;
      b.classList.toggle("on", selected);
      b.setAttribute("aria-pressed", String(selected));
    }
    const move = window.matchMedia("(pointer: coarse)").matches ? "Tap the map, then “Set pin here”," : "Click anywhere";
    this.els.destHint.textContent =
      s.dir === "from"
        ? `The map shows how far you can get from here. ${move} to move the start.`
        : `The map shows how long it takes to get here. ${move} to move the destination.`;
    for (const b of this.els.modes.querySelectorAll("button")) {
      const selected = b.dataset.mode === s.mode;
      b.classList.toggle("on", selected);
      b.setAttribute("aria-pressed", String(selected));
    }
    for (const b of this.els.rush.querySelectorAll("button")) {
      const selected = (b.dataset.rush === "1") === s.rush;
      b.classList.toggle("on", selected);
      b.setAttribute("aria-pressed", String(selected));
    }
    this.els.dialVal.textContent = s.T;
    this.els.dial.value = s.T;
    this.els.dial.setAttribute("aria-valuetext", `${s.T} minutes`);
    this.els.rush.hidden = s.mode === "bike" || s.mode === "walk";
    if (s.customDest) {
      this.els.customOpt.hidden = false;
      this.els.customOpt.textContent = s.destName;
      this.els.anchorSel.value = "custom";
    } else {
      this.els.anchorSel.value = String(s.anchorIdx);
      this.els.customOpt.hidden = true;
    }
    const mn = this.state.modeNotes || {};
    const notes = {
      transit: mn.transit,
      drive: this.state.rush ? mn.driveRush : mn.driveOff,
      bike: mn.bike,
      walk: mn.walk,
    };
    this.els.modeNote.textContent = notes[this.state.mode] || "";
    this.els.modeGap.textContent = mn.transitGap || "";
    this.els.modeGap.hidden = s.mode !== "transit" || !mn.transitGap;
  }

  setStats(html) {
    this.els.stats.innerHTML = html;
  }

  setPlaces(rows) {
    this.placeRows = rows; // [{name, kind, t}]
    this.renderList();
  }

  renderList() {
    const q = (this.els.filter.value || "").toLowerCase();
    const rows = (this.placeRows || []).filter((r) => !q || r.name.toLowerCase().includes(q));
    const fmt = (r) => {
      if (r.t == null || !isFinite(r.t)) {
        return `<li class="unreach"><button type="button" class="place-focus" data-name="${esc(r.name)}"><span class="nm">${esc(r.name)}</span><span class="t">N/A</span></button></li>`;
      }
      const c = cssColor(r.t);
      return `<li><button type="button" class="place-focus" data-name="${esc(r.name)}"><span class="nm">${esc(r.name)}</span><span class="t" style="color:${c}">${Math.round(r.t)}<i>min</i></span></button></li>`;
    };
    this.els.placeList.innerHTML = rows.map(fmt).join("");
    this.els.placeList.querySelectorAll(".place-focus").forEach((button) => {
      button.addEventListener("click", () => this.cb.focusPlace(button.dataset.name));
    });
  }
}

// ---------- tooltip ----------
export class Tooltip {
  constructor(el) {
    this.el = el;
  }
  show(x, y, html) {
    this.el.innerHTML = html;
    this.el.hidden = false;
    this.el.classList.remove("tt-card");
    this.el.style.maxHeight = "";
    this.place(x, y);
  }
  // After a tap: a card with a button, inside the given box. It goes beside the
  // point if there is room, otherwise above or below it. On the smallest screens it
  // may cover the point, so that the trip stays readable.
  showCard(x, y, html, box) {
    this.show(0, 0, html);
    this.el.classList.add("tt-card");
    const pad = 14;
    const w = this.el.offsetWidth;
    const right = x + pad + w <= box.right;
    const left = x - pad - w >= box.left;
    const above = Math.floor(y - pad - box.top);
    const below = Math.floor(box.bottom - y - pad);
    const full = Math.floor(box.bottom - box.top);
    this.el.style.maxHeight = `${left || right ? full : Math.min(full, Math.max(above, below, 200))}px`;
    const h = this.el.offsetHeight;
    const lx = right ? x + pad : left ? x - pad - w : Math.min(Math.max(x - w / 2, box.left), box.right - w);
    const ly = h <= below ? y + pad : left || right ? box.bottom - h : Math.max(box.top, y - pad - h);
    this.el.style.left = `${lx}px`;
    this.el.style.top = `${ly}px`;
  }
  place(x, y) {
    const pad = 14;
    const r = this.el.getBoundingClientRect();
    let lx = x + pad;
    let ly = y + pad;
    if (lx + r.width > window.innerWidth - 8) lx = x - r.width - pad;
    if (ly + r.height > window.innerHeight - 8) ly = y - r.height - pad;
    this.el.style.left = `${Math.max(8, lx)}px`;
    this.el.style.top = `${Math.max(8, ly)}px`;
  }
  hide() {
    this.el.hidden = true;
  }
}

const legRow = (text, minutes) => `<div class="leg"><span>${text}</span><b>${minutes}′</b></div>`;

export function legHTML(bd) {
  if (!bd) return "";
  if (bd.mode === "drive" || bd.mode === "bike") {
    const driving = bd.mode === "drive";
    const rows = driving
      ? driveRows(bd.legs)
      : bd.legs.map((leg) => ({ text: leg.name, minutes: leg.min }));
    // The router includes parking or locking time in the total, outside the legs.
    const minutes = bd.total - bd.legs.reduce((sum, leg) => sum + leg.min, 0);
    rows.push({ text: driving ? "park and walk" : "lock and unlock", minutes });
    return roundedRows(rows).map((row) => legRow(row.text, row.minutes)).join("");
  }
  const rows = bd.legs
    .filter((l) => l.min > 0.4 || l.kind === "ride")
    .map((l) => {
      let txt;
      const m = Math.max(1, Math.round(l.min));
      switch (l.kind) {
        case "ride": {
          const a = l.fromName || "";
          const b = l.toName || "";
          txt = `<i class="dot" style="background:${l.color || "#9ab"}"></i>${l.name}${a && b ? ` · ${a} → ${b}` : ""}`;
          break;
        }
        case "walk": txt = "walk"; break;
        case "board": case "alight": return "";
        case "crossing": txt = l.name; break;
        default: txt = l.name || l.kind;
      }
      return legRow(txt, m);
    })
    .filter(Boolean);
  return rows.join("");
}

// Driving rows that add up to the trip time. Ramp and connector minutes count
// toward the road they lead to, as do stretches of under a minute. Neighbouring
// rows for the same road merge.
function driveRows(legs) {
  const ramps = "freeway ramps";
  const fold = (rows, isMinor) => {
    const out = [];
    let minutes = 0;
    for (const row of rows) {
      minutes += row.minutes;
      if (isMinor(row)) continue;
      const last = out.at(-1);
      if (last?.text === row.text) last.minutes += minutes;
      else out.push({ text: row.text, minutes });
      minutes = 0;
    }
    if (minutes && out.length) out.at(-1).minutes += minutes;
    else if (minutes) out.push({ text: rows.at(-1).text, minutes });
    return out;
  };
  const roads = legs.map((l) => {
    const text = { street: "city streets", freeway: `freeway · ${prettyCorridor(l.name)}` }[l.kind] || ramps;
    return { text, minutes: l.min };
  });
  return fold(fold(roads, (row) => row.text === ramps), (row) => row.minutes < 1);
}

function roundedRows(rows) {
  // round the running total, not each row, so the rounded rows still add up
  let elapsed = 0;
  let shown = 0;
  return rows
    .map(({ text, minutes }) => {
      elapsed += minutes;
      const whole = Math.round(elapsed) - shown;
      shown += whole;
      return { text, minutes: whole };
    })
    .filter((row) => row.minutes > 0);
}

// Some corridors in drivenet.json group several roads, and the bridges include their
// approaches. Those names cover each road that is at least a tenth of the length.
const CORRIDOR_NAMES = {
  // Bay Area
  bay_bridge: "Bay Bridge / I-880",
  "80_berkeley": "I-880 / I-80",
  carquinez_80: "I-80 / I-780",
  "101_peninsula": "US-101",
  "280_peninsula": "I-280",
  "880_east_bay": "I-980 / I-238",
  "580_tri_valley": "I-580",
  richmond_bridge: "Richmond Bridge / I-580",
  "24_caldecott": "CA-24 / CA-242",
  "680_corridor": "I-680",
  "101_marin": "US-101 Marin",
  "92_san_mateo_bridge": "San Mateo Bridge / CA-92",
  "92_east": "CA-92",
  "84_dumbarton": "Dumbarton Bridge / CA-84",
  "84_other": "CA-84",
  "87_85_237_south_bay": "South Bay freeways",
  "17_santa_cruz": "CA-17",
  "37_north_bay": "CA-37",
  "4_east_county": "CA-4 / I-80",
  "1_coastal": "CA-1 / 12 / 13 / 160",
  // New York
  holland_tunnel: "Holland Tunnel",
  lincoln_tunnel: "Lincoln Tunnel",
  queens_midtown_tunnel: "Queens-Midtown Tunnel",
  hugh_carey_tunnel: "Hugh L. Carey Tunnel",
  gwb: "George Washington Bridge / I-95",
  verrazzano: "Verrazzano Bridge / I-278",
  whitestone_throgs: "Whitestone / Throgs Neck / Clearview",
  fdr_drive: "FDR / Harlem River Drive",
  west_side_hwy: "West Side Highway",
  henry_hudson_pkwy: "Henry Hudson Parkway / NY-9A",
  cross_bronx: "I-95 / Cross Bronx",
  deegan: "Major Deegan Expressway",
  bruckner: "Bruckner Expressway",
  bqe: "Brooklyn-Queens Expressway",
  gowanus: "Gowanus Expressway",
  belt_pkwy: "Belt Parkway",
  lie: "Long Island Expressway",
  gcp: "Grand Central / Jackie Robinson Parkway",
  van_wyck: "Van Wyck / JFK Expressway",
  cross_island_pkwy: "Cross Island Parkway",
  northern_state_pkwy: "Northern State Parkway",
  southern_state_pkwy: "Long Island parkways / NY-27",
  sie: "Staten Island highways / NJ-440",
  sprain_taconic: "Bronx River / Sprain / Taconic Parkway",
  saw_mill_pkwy: "Saw Mill / Sunken Meadow Parkway",
  hutchinson_pkwy: "Hutchinson River Parkway",
  palisades_pkwy: "Palisades Parkway",
  thruway_87_rockland: "New York Thruway",
  i_287_westchester: "I-287",
  i_684: "I-684",
  merritt_15: "Merritt Parkway / CT-15",
  i_95_ct: "I-95",
  i_95_nj: "I-95 / New Jersey Turnpike",
  gsp: "Garden State Parkway",
  nj_route_3_495: "NJ-3 / NJ-495",
  i_78_nj: "I-78",
  i_80_nj: "I-80",
  i_280_nj: "I-280",
  // Both
  link: "connector ramps",
  other: "other highways",
};
export function prettyCorridor(c) {
  return CORRIDOR_NAMES[c] || c;
}
