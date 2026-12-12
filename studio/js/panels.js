/**
 * panels.js — Enterprise Architectural Inspector Panels
 * Tabs: Audit | Style | Survey | KALLAX | Curtain/TV | BOM | Gallery
 */
import {
  getActiveScenario,
  getFurnitureMap,
  computeStorageAudit,
  ensureFinishes
} from "./geometry_engine.js";
import { FINISH_PALETTES } from "./textures.js";
import { ICONS } from "./icons.js";

const BOM_ITEMS = [
  { id: "kallax_unit", cat: "Storage", name: "IKEA KALLAX Shelf Unit (White, 5×5 or 4×4)", vendor: "IKEA", est: 249, url: "https://www.ikea.com/us/en/p/kallax-shelf-unit-white-70301537/" },
  { id: "kallax_inserts", cat: "Storage", name: "KALLAX Inserts (2-Drawer $25, Door $20, BRANÄS $25)", vendor: "IKEA", est: 365, url: "https://www.ikea.com/us/en/cat/kallax-series-27534/" },
  { id: "curtain_track", cat: "Curtains", name: "CRC Forest CS Custom Pre-Cut L-Track (Free Custom Cut)", vendor: "Curtain Rod Connection", est: 275, url: "https://curtainrodconnection.com/" },
  { id: "curtain_panels", cat: "Curtains", name: "Oatmeal Linen-Look Room-Darkening Curtains (MAJGULL / Linen)", vendor: "IKEA / TWOPAGES", est: 140, url: "https://www.ikea.com/us/en/p/majgull-room-darkening-curtains-1-pair-light-beige-60417811/" },
  { id: "tv_mount", cat: "Living Room", name: "Full-Motion Long-Arm Articulating TV Wall Mount (≥22\" Arm)", vendor: "Sanus / Mounting Dream", est: 95, url: "https://www.sanus.com/" },
  { id: "cord_cover", cat: "Safety", name: "Paintable On-Wall Child-Safe Cord Raceway Kit", vendor: "Legrand / D-Line", est: 28, url: "https://www.legrand.us/" },
  { id: "anchors", cat: "Safety", name: "TOGGLER SnapToggles + Heavy-Duty Anti-Tip Kit (3 Units)", vendor: "TOGGLER / Hardware", est: 65, url: "" },
  { id: "pro_install", cat: "Install", name: "NYC Licensed Handyman / Installer (Ceiling Track + TV + Anchors)", vendor: "Local Pro / TaskRabbit", est: 350, url: "" }
];

const BUILDOUT_STEPS = [
  { id: "s1", phase: "Week 1 · Dec 12–18", text: "Complete 15-min field survey & enter all 13 measurements in Survey tab" },
  { id: "s2", phase: "Week 1 · Dec 12–18", text: "Email building super: ceiling/wall substrate, sprinkler rule, window guards" },
  { id: "s3", phase: "Week 1 · Dec 12–18", text: "Run Painter's Tape Floor Test + cardboard KALLAX sightline check with spouse" },
  { id: "s4", phase: "Week 2 · Dec 19–25", text: "Lock final layout (5×5 vs 4×4 KALLAX) & place IKEA + custom-cut track orders" },
  { id: "s5", phase: "Week 3 · Jan 2–8", text: "Order oatmeal curtains (matched to exact ceiling drop), TV mount & anchors" },
  { id: "s6", phase: "Week 4 · Jan 9–15", text: "Purge/box old TV console & coffee table items; map into KALLAX cubbies" },
  { id: "s7", phase: "Week 5 · Jan 16–22", text: "Build Weekend Day 1: Rotate sectional, set HEMNES, assemble & anchor KALLAX" },
  { id: "s8", phase: "Week 5 · Jan 16–22", text: "Build Weekend Day 2: Mount TV + hide cords, install ceiling track & curtains" },
  { id: "s9", phase: "Week 6 · Jan 23–30", text: "Final AAP Safe-Sleep & Toddler-Proof Audit (empty crib, 36\" reach, temp/airflow)" }
];

export function renderInspector({
  container,
  activeTab,
  state,
  audit,
  selectedId,
  rendersList,
  onStateMutate,
  onOpenLightbox
}) {
  if (activeTab === "audit") {
    container.innerHTML = buildAuditHTML(state, audit, selectedId);
    wireAuditEvents(container, state, audit, selectedId, onStateMutate);
  } else if (activeTab === "style") {
    container.innerHTML = buildStyleHTML(state);
    wireStyleEvents(container, state, onStateMutate);
  } else if (activeTab === "survey") {
    container.innerHTML = buildSurveyHTML(state);
    wireSurveyEvents(container, state, onStateMutate);
  } else if (activeTab === "kallax") {
    const storage = computeStorageAudit(state);
    container.innerHTML = buildKallaxHTML(state, storage);
    wireKallaxEvents(container, state, onStateMutate);
  } else if (activeTab === "curtain") {
    container.innerHTML = buildCurtainTvHTML(state, audit);
    wireCurtainTvEvents(container, state, onStateMutate);
  } else if (activeTab === "bom") {
    const storage = computeStorageAudit(state);
    container.innerHTML = buildBomHTML(state, storage);
    wireBomEvents(container);
  } else if (activeTab === "gallery") {
    container.innerHTML = buildGalleryHTML(rendersList);
    container.querySelectorAll("[data-lightbox-src]").forEach((img) => {
      img.addEventListener("click", () => onOpenLightbox(img.getAttribute("data-lightbox-src")));
    });
  }
}

function buildAuditHTML(state, audit, selectedId) {
  const scenario = getActiveScenario(state);
  const f = getFurnitureMap(scenario);
  const sel = selectedId ? f[selectedId] : null;

  let html = `
    <div class="card card-muted">
      <div style="font-weight: 650; font-size: 12.5px; margin-bottom: 3px;">${scenario.name}</div>
      <div style="font-size: 11.5px; color: var(--ink-muted); line-height: 1.45;">${scenario.description || ""}</div>
    </div>
  `;

  if (audit.collisions.length > 0 || audit.drawerConflicts.length > 0) {
    html += `<div class="section-title">Active Collisions &amp; Drawer Blocks</div>`;
    for (const c of audit.collisions) {
      html += `<div class="card danger"><strong>Collision:</strong> ${c.label}</div>`;
    }
    for (const dc of audit.drawerConflicts) {
      html += `<div class="card warn"><strong>Drawer Blocked:</strong> ${dc.label}</div>`;
    }
  }

  if (selectedId === "__tv__") {
    const tv = state.tv;
    const tvWall = tv.wall || "back";
    const tilt = tv.tilt_angle_deg || 0;
    html += `
      <div class="section-title">Selected · Samsung 55" Curved TV (UN55MU6500F)</div>
      <div class="card card-accent">
        <div class="metric-row" style="margin-bottom:8px;">
          <span class="mono-subtle">${tvWall.toUpperCase()} wall · 48.9"×28.3"×4.4"D (4200R)</span>
          <span class="pill neutral">Out ${tv.arm_extension_in ?? 6.5}" · ${tv.swivel_angle_deg}°</span>
        </div>
        <div class="micro-label">Mounting Wall &amp; Quick Presets</div>
        <div class="btn-row" style="margin-bottom:7px;">
          <button class="btn small ${tvWall === "back" ? "primary" : ""}" data-sel-tv-wall="back">Back Wall</button>
          <button class="btn small ${tvWall === "right" ? "primary" : ""}" data-sel-tv-wall="right">Right Wall</button>
          <button class="btn small ${tvWall === "left" ? "primary" : ""}" data-sel-tv-wall="left">Left Wall</button>
        </div>
        <div class="btn-row" style="margin-bottom:10px;">
          <button class="btn small" data-sel-tv-preset="flush">Folded (6.5")</button>
          <button class="btn small" data-sel-tv-preset="mid">Mid (15")</button>
          <button class="btn small" data-sel-tv-preset="sofa">Sofa Swing (23")</button>
          <button class="btn small" data-sel-tv-preset="tilt_down">Tilt −8°</button>
        </div>
        <div class="field-grid">
          <label>Slide Along Wall <small>${tv.x_center}"</small></label>
          <input type="range" min="26" max="120" step="0.5" value="${tv.x_center}" data-sel-tv="x_center" />

          <label>Pull Out / In <small>${tv.arm_extension_in ?? 6.5}" (min 6.5" curved+mount)</small></label>
          <input type="range" min="6.5" max="28" step="0.5" value="${tv.arm_extension_in ?? 6.5}" data-sel-tv="arm_extension_in" />

          <label>Swivel Left ↔ Right <small>${tv.swivel_angle_deg}°</small></label>
          <input type="range" min="-65" max="75" step="1" value="${tv.swivel_angle_deg}" data-sel-tv="swivel_angle_deg" />

          <label>Tilt Down ↕ Up <small>${tilt}° (${tilt < 0 ? "angled down" : tilt > 0 ? "angled up" : "level"})</small></label>
          <input type="range" min="-15" max="10" step="1" value="${tilt}" data-sel-tv="tilt_angle_deg" />

          <label>Mount Height <small>${tv.mount_center_z}" center</small></label>
          <input type="range" min="38" max="66" step="1" value="${tv.mount_center_z}" data-sel-tv="mount_center_z" />
        </div>
        <div class="metric-meta" style="margin-top:7px;">Curved wingtips project +1.8" past center depth (folded total ~8.3" off wall with VESA 400×400 spacers). Drag TV in 2D or spin <strong>↻</strong>!</div>
      </div>
    `;
  } else if (selectedId === "__curtain__") {
    const cs = audit.curtainSpec;
    const zoneNames = { right: "Back-Right", left: "By Window (Left)", window_u: "Window U-Nook", straight: "Wall-to-Wall" };
    html += `
      <div class="section-title">Selected · Ceiling Curtain Track</div>
      <div class="card card-accent">
        <div class="metric-row" style="margin-bottom:8px;">
          <span class="mono-subtle">${zoneNames[cs.side] || cs.side} · x=${cs.trackX}" · y=${cs.frontY}"</span>
          <span class="pill neutral">${state.curtain.open_pct}% open</span>
        </div>
        <div class="micro-label">Relocate Curtain Anywhere in Room</div>
        <div class="btn-row" style="margin-bottom:8px;">
          <button class="btn small ${cs.side === "right" ? "primary" : ""}" data-curtain-zone="right">Back-Right</button>
          <button class="btn small ${cs.side === "left" ? "primary" : ""}" data-curtain-zone="left">By Window</button>
          <button class="btn small ${cs.side === "window_u" ? "primary" : ""}" data-curtain-zone="window_u">Window U-Nook</button>
          <button class="btn small ${cs.side === "straight" ? "primary" : ""}" data-curtain-zone="straight">Full Straight</button>
        </div>
        <div class="btn-row" style="margin-bottom:7px;">
          <button class="btn small" data-curtain-nudge="-2,0">← 2" Left</button>
          <button class="btn small" data-curtain-nudge="2,0">→ 2" Right</button>
          <button class="btn small" data-curtain-nudge="0,-2">↑ 2" Back</button>
          <button class="btn small" data-curtain-nudge="0,2">↓ 2" Front</button>
        </div>
        <div class="btn-row">
          <button class="btn small" data-curtain-hug-sel>Auto-Hug KALLAX</button>
          <button class="btn small" data-curtain-open-toggle>${state.curtain.open_pct > 40 ? "Close" : "Open"}</button>
        </div>
        <div class="metric-meta" style="margin-top:7px;">Drag anywhere along the brown dashed curtain track, grab its corner (✥), or click <strong>⇄ To Window</strong> right on the 2D plan.</div>
      </div>
    `;
  } else if (sel) {
    html += `
      <div class="section-title">Selected · ${sel.label}</div>
      <div class="card">
        <div class="metric-row" style="margin-bottom:8px;">
          <span class="mono-subtle">(${sel.x}", ${sel.y}") · ${sel.size_x}"×${sel.size_y}"×${sel.height}"</span>
          <span class="pill neutral">${sel.status}</span>
        </div>
        <div class="btn-row">
          <button class="btn small" data-nudge="0,-1">↑ Back</button>
          <button class="btn small" data-nudge="0,1">↓ Kitchen</button>
          <button class="btn small" data-nudge="-1,0">← Window</button>
          <button class="btn small" data-nudge="1,0">→ Right</button>
          <button class="btn small" data-rotate-sel>${ICONS.rotate} Rotate 90°</button>
          ${sel.id === "coffee_table" ? `<button class="btn small" data-toggle-coffee>${sel.visible ? "Hide Table" : "Show Table"}</button>` : ""}
        </div>
        ${sel.group === "sectional" ? `
          <div class="sub-divider">
            <div class="micro-label">Snap Rigid 106" Sectional to Wall</div>
            <div class="btn-row">
              <button class="btn small" data-sofa-snap="left">Left Window</button>
              <button class="btn small" data-sofa-snap="back">Back Wall</button>
              <button class="btn small" data-sofa-snap="right">Right Wall</button>
              <button class="btn small" data-sofa-snap="kitchen">Face TV (Kitchen)</button>
            </div>
          </div>
        ` : ""}
        <div class="metric-meta" style="margin-top:7px;">${sel.notes || ""}</div>
      </div>
    `;
  } else {
    html += `
      <div class="card" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <span style="font-size:11.5px; color:var(--ink-muted);">Click or drag any piece in 2D to inspect &amp; align.</span>
        <button class="btn small" data-toggle-coffee>${f.coffee_table?.visible ? "Hide Coffee Table" : "Test Coffee Table"}</button>
      </div>
    `;
  }

  html += `<div class="section-title">Clearance Scorecard</div>`;
  for (const m of audit.metrics) {
    const cls = m.status === "pass" ? "good" : m.status === "tight" ? "warn" : "danger";
    const pillText = m.status === "pass" ? "Pass" : m.status === "tight" ? "Tight" : "Pinch";
    html += `
      <div class="card ${cls}">
        <div class="metric-row">
          <div>
            <div style="font-weight:650; font-size:12px;">${m.label}</div>
            <div class="metric-meta">${m.formula}</div>
          </div>
          <div style="text-align:right;">
            <div class="metric-val">${m.value}${m.unit}</div>
            <span class="pill ${m.status}">${pillText}</span>
          </div>
        </div>
        <div class="metric-meta" style="margin-top:4px; color: var(--ink);">${m.note}</div>
      </div>
    `;
  }

  html += `<div class="section-title">Safe-Sleep &amp; NYC Sprinkler Checks</div>`;
  for (const issue of audit.cribReachIssues) {
    html += `<div class="card warn"><strong>Crib Reach:</strong> ${issue}</div>`;
  }
  const spWarnings = audit.curtainSpec.sprinklerAlerts.filter((a) => a.needsMeshWarning);
  if (spWarnings.length > 0 && (state.curtain.mesh_header_in || 0) < 18) {
    html += `
      <div class="card warn">
        <strong>NYC Ceiling Sprinkler Notice:</strong> Track passes within ${spWarnings[0].minDist}" of a concealed sprinkler. Verify NFPA 18" clearance with your super or preview an <strong>18" Breathable Mesh Header</strong> in <em>Curtain/TV</em>.
      </div>
    `;
  } else {
    html += `<div class="card good"><strong>Sprinkler Clearance:</strong> ${state.curtain.mesh_header_in >= 18 ? '18" breathable mesh top enabled.' : "Track stays clear of modeled sprinkler heads (confirm coordinates on site)."}</div>`;
  }

  return html;
}

function wireAuditEvents(container, state, audit, selectedId, onStateMutate) {
  const scenario = getActiveScenario(state);
  const f = getFurnitureMap(scenario);

  container.querySelectorAll("[data-nudge]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!selectedId || !f[selectedId]) return;
      const [dx, dy] = btn.getAttribute("data-nudge").split(",").map(Number);
      const item = f[selectedId];
      const targets = item.group === "sectional"
        ? scenario.furniture.filter((i) => i.group === "sectional")
        : [item];
      const minX = Math.min(...targets.map((t) => t.x));
      const maxX = Math.max(...targets.map((t) => t.x + t.size_x));
      const minY = Math.min(...targets.map((t) => t.y));
      const maxY = Math.max(...targets.map((t) => t.y + t.size_y));
      const sDx = Math.max(-minX, Math.min(state.room.back_wall_width - maxX, dx));
      const sDy = Math.max(-minY, Math.min(state.room.depth_to_cutoff + 30 - maxY, dy));
      for (const t of targets) {
        t.x = Math.round((t.x + sDx) * 4) / 4;
        t.y = Math.round((t.y + sDy) * 4) / 4;
      }
      onStateMutate();
    });
  });

  container.querySelector("[data-rotate-sel]")?.addEventListener("click", () => {
    window._rotateSelectedFurniture?.();
  });

  container.querySelectorAll("[data-sofa-snap]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const wall = btn.getAttribute("data-sofa-snap");
      const reg = f.sofa_regular;
      const ch = f.sofa_chaise;
      if (!reg || !ch) return;
      const W = state.room.back_wall_width;
      if (wall === "left") {
        Object.assign(reg, { x: 0, y: 2, size_x: 39, size_y: 66.5, rot_steps: 0 });
        Object.assign(ch, { x: 0, y: 68.5, size_x: 62.5, size_y: 39.5, rot_steps: 0 });
      } else if (wall === "back") {
        Object.assign(ch, { x: 0, y: 0, size_x: 39.5, size_y: 62.5, rot_steps: 1 });
        Object.assign(reg, { x: 39.5, y: 0, size_x: 66.5, size_y: 39, rot_steps: 1 });
      } else if (wall === "right") {
        Object.assign(ch, { x: W - 62.5, y: 2, size_x: 62.5, size_y: 39.5, rot_steps: 2 });
        Object.assign(reg, { x: W - 39, y: 41.5, size_x: 39, size_y: 66.5, rot_steps: 2 });
      } else if (wall === "kitchen") {
        Object.assign(reg, { x: 0, y: 71, size_x: 66.5, size_y: 39, rot_steps: 3 });
        Object.assign(ch, { x: 66.5, y: 47.5, size_x: 39.5, size_y: 62.5, rot_steps: 3 });
      }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-sel-tv-wall]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const w = btn.getAttribute("data-sel-tv-wall");
      state.tv.wall = w;
      state.tv.x_center = w === "back" ? 43 : 54;
      state.tv.arm_extension_in = 5;
      state.tv.swivel_angle_deg = 0;
      scenario.tv_x_center = state.tv.x_center;
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-sel-tv-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.getAttribute("data-sel-tv-preset");
      if (p === "flush") { state.tv.arm_extension_in = 6.5; state.tv.swivel_angle_deg = 0; state.tv.tilt_angle_deg = 0; }
      else if (p === "mid") { state.tv.arm_extension_in = 15; state.tv.swivel_angle_deg = 24; }
      else if (p === "sofa") { state.tv.arm_extension_in = 23; state.tv.swivel_angle_deg = 48; }
      else if (p === "tilt_down") { state.tv.tilt_angle_deg = (state.tv.tilt_angle_deg || 0) < -4 ? 0 : -8; }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-sel-tv]").forEach((el) => {
    const apply = (skipInspector) => {
      const k = el.getAttribute("data-sel-tv");
      const val = parseFloat(el.value);
      state.tv[k] = val;
      if (k === "x_center") scenario.tv_x_center = val;
      const lblSmall = el.previousElementSibling?.querySelector("small");
      if (lblSmall) {
        if (k === "x_center") lblSmall.textContent = `${val}"`;
        else if (k === "arm_extension_in") lblSmall.textContent = `${val}" (3"–28")`;
        else if (k === "swivel_angle_deg") lblSmall.textContent = `${val}°`;
        else if (k === "tilt_angle_deg") lblSmall.textContent = `${val}° (${val < 0 ? "angled down" : val > 0 ? "angled up" : "level"})`;
        else if (k === "mount_center_z") lblSmall.textContent = `${val}" center`;
      }
      onStateMutate(skipInspector ? { skipInspector: true } : undefined);
    };
    el.addEventListener("input", () => apply(true));
    el.addEventListener("change", () => apply(false));
  });

  container.querySelectorAll("[data-curtain-nudge]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [dx, dy] = btn.getAttribute("data-curtain-nudge").split(",").map(Number);
      const cs = audit.curtainSpec;
      if (dx !== 0) {
        scenario.curtain_track_x = Math.max(12, Math.min(state.room.back_wall_width - 12, cs.trackX + dx));
      }
      if (dy !== 0) {
        const nextY = Math.max(28, Math.min(state.room.depth_to_cutoff + 20, cs.frontY + dy));
        scenario.curtain_front_y = nextY;
        state.curtain.front_return_y = nextY;
      }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-curtain-zone]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const z = btn.getAttribute("data-curtain-zone");
      scenario.curtain_side = z;
      if (z === "left") {
        scenario.curtain_track_x = 56;
      } else if (z === "window_u") {
        scenario.curtain_track_x = 56;
        scenario.curtain_back_y = scenario.curtain_back_y ?? 16;
        scenario.curtain_front_y = Math.max(scenario.curtain_back_y + 36, scenario.curtain_front_y || 96);
      } else if (z === "right") {
        delete scenario.curtain_track_x;
      }
      onStateMutate();
    });
  });

  container.querySelector("[data-curtain-flip]")?.addEventListener("click", () => {
    const nextSide = audit.curtainSpec.side === "right" ? "left" : "right";
    scenario.curtain_side = nextSide;
    delete scenario.curtain_track_x;
    onStateMutate();
  });

  container.querySelector("[data-curtain-hug-sel]")?.addEventListener("click", () => {
    delete scenario.curtain_track_x;
    onStateMutate();
  });

  container.querySelector("[data-curtain-open-toggle]")?.addEventListener("click", () => {
    state.curtain.open_pct = state.curtain.open_pct > 40 ? 0 : 85;
    onStateMutate();
  });

  container.querySelectorAll("[data-toggle-coffee]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (f.coffee_table) {
        f.coffee_table.visible = !f.coffee_table.visible;
        onStateMutate();
      }
    });
  });
}

function buildStyleHTML(state) {
  const fin = ensureFinishes(state);

  const renderSwatches = (category, items, activeKey) => `
    <div class="swatch-grid">
      ${Object.entries(items).map(([key, item]) => `
        <button class="swatch-btn ${key === activeKey ? "active" : ""}" data-finish="${category}:${key}">
          <span class="swatch-dot" style="background:${item.swatch || "#ccc"};"></span>
          <span>${item.name}</span>
        </button>
      `).join("")}
    </div>
  `;

  return `
    <div class="card card-accent">
      <strong>Live Material &amp; Aesthetic Studio:</strong> Experiment with drapery tones, rugs, crib woods, KALLAX finishes, and Frame-mode TV artwork in real time without changing dimensions.
    </div>

    <div class="section-title">Nursery Privacy Drapery Fabric</div>
    <div class="card">${renderSwatches("curtains", FINISH_PALETTES.curtains, fin.curtains)}</div>

    <div class="section-title">Living Room Area Rug</div>
    <div class="card">${renderSwatches("rug", FINISH_PALETTES.rugs, fin.rug)}</div>

    <div class="section-title">Crib Wood Finish</div>
    <div class="card">${renderSwatches("crib", FINISH_PALETTES.crib, fin.crib)}</div>

    <div class="section-title">KALLAX Divider Finish</div>
    <div class="card">${renderSwatches("kallax", FINISH_PALETTES.kallax, fin.kallax)}</div>

    <div class="section-title">Wall-Mounted TV Display Mode</div>
    <div class="card">
      <div class="btn-row">
        ${Object.entries(FINISH_PALETTES.tvMode).map(([key, item]) => `
          <button class="btn small ${key === fin.tvMode ? "primary" : ""}" data-finish="tvMode:${key}">${item.name}</button>
        `).join("")}
      </div>
    </div>
  `;
}

function wireStyleEvents(container, state, onStateMutate) {
  const fin = ensureFinishes(state);
  container.querySelectorAll("[data-finish]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [cat, key] = btn.getAttribute("data-finish").split(":");
      fin[cat] = key;
      onStateMutate();
    });
  });
}

function buildSurveyHTML(state) {
  const r = state.room;
  const f = getFurnitureMap(getActiveScenario(state));
  const baby = f.babyletto;
  const lamp = f.lamp_table;
  const crib = f.crib;

  return `
    <div class="card card-accent">
      <strong>Field Measurement Workbench:</strong> Enter real tape-measure numbers from <code>docs/field_survey_sheet.md</code>. Every edit updates 2D, 3D, clearances, and curtain cut specs immediately.
    </div>

    <div class="section-title">Room &amp; Boundary Dimensions (Inches)</div>
    <div class="card">
      <div class="field-grid">
        <label>Back Wall Width <small>Confirmed: 146"</small></label>
        <input type="number" step="0.25" data-room="back_wall_width" value="${r.back_wall_width}" />

        <label>Depth to Cutoff <small>Approx confirmed: 110"</small></label>
        <input type="number" step="0.25" data-room="depth_to_cutoff" value="${r.depth_to_cutoff}" />

        <label>Cutoff Edge Meaning <small>Which HEMNES face?</small></label>
        <select data-room="cutoff_reference_edge">
          <option value="living_face" ${r.cutoff_reference_edge === "living_face" ? "selected" : ""}>Living-Facing</option>
          <option value="kitchen_face" ${r.cutoff_reference_edge === "kitchen_face" ? "selected" : ""}>Kitchen-Facing</option>
        </select>

        <label>Inward Beam Projection <small>Confirmed: 12"</small></label>
        <input type="number" step="0.25" data-room="beam_inward_projection" value="${r.beam_inward_projection}" />

        <label>Right Wall to Fridge <small>TBD — Measure on site</small></label>
        <input type="number" step="0.5" data-room="right_wall_to_fridge" value="${r.right_wall_to_fridge}" />

        <label>Ceiling Height <small>Flat continuous ceiling</small></label>
        <input type="number" step="0.5" data-room="ceiling_height" value="${r.ceiling_height}" />

        <label>Overhead Soffit Drop <small>Confirmed: 0" (flat ceiling)</small></label>
        <input type="number" step="0.5" data-room="soffit_drop" value="${r.soffit_drop}" />
      </div>
    </div>

    <div class="section-title">Furniture Dimensions</div>
    <div class="card">
      <div class="field-grid">
        <label>Babyletto Length (along wall) <small>Confirmed: 48.25"</small></label>
        <input type="number" step="0.25" data-furn="babyletto.size_y" value="${baby.size_y}" />
        <label>Babyletto Depth <small>Confirmed: 19.25"</small></label>
        <input type="number" step="0.25" data-furn="babyletto.size_x" value="${baby.size_x}" />
        <label>Babyletto Height <small>Confirmed: 34"</small></label>
        <input type="number" step="0.25" data-furn="babyletto.height" value="${baby.height}" />
        <label>Lamp Table Width (X) <small>Est: 30"</small></label>
        <input type="number" step="0.25" data-furn="lamp_table.size_x" value="${lamp.size_x}" />
        <label>Lamp Table Depth (Y) <small>Est: 20"</small></label>
        <input type="number" step="0.25" data-furn="lamp_table.size_y" value="${lamp.size_y}" />
        <label>Crib Height <small>Est: 36" (50×30 confirmed)</small></label>
        <input type="number" step="0.5" data-furn="crib.height" value="${crib.height}" />
      </div>
    </div>

    <div class="section-title">Concealed Ceiling Sprinklers (X, Y from Back-Left)</div>
    <div class="card">
      <div class="field-grid">
        <label>Sprinkler #1 X / Y <small>Left wall / Back wall</small></label>
        <div style="display:flex; gap:4px;">
          <input type="number" step="1" data-sprinkler="0.x" value="${r.sprinklers[0].x}" />
          <input type="number" step="1" data-sprinkler="0.y" value="${r.sprinklers[0].y}" />
        </div>
        <label>Sprinkler #2 X / Y <small>Left wall / Back wall</small></label>
        <div style="display:flex; gap:4px;">
          <input type="number" step="1" data-sprinkler="1.x" value="${r.sprinklers[1].x}" />
          <input type="number" step="1" data-sprinkler="1.y" value="${r.sprinklers[1].y}" />
        </div>
      </div>
    </div>
  `;
}

function wireSurveyEvents(container, state, onStateMutate) {
  const scenario = getActiveScenario(state);
  const f = getFurnitureMap(scenario);

  container.querySelectorAll("[data-room]").forEach((el) => {
    el.addEventListener("change", () => {
      const key = el.getAttribute("data-room");
      state.room[key] = el.tagName === "SELECT" ? el.value : parseFloat(el.value) || 0;
      if (key === "right_wall_to_fridge") state.room.fridge.y = state.room.right_wall_to_fridge;
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-furn]").forEach((el) => {
    el.addEventListener("change", () => {
      const [id, prop] = el.getAttribute("data-furn").split(".");
      const val = parseFloat(el.value);
      if (f[id] && !isNaN(val) && val > 2) {
        f[id][prop] = val;
        if (id === "babyletto" && prop === "size_x") f[id].x = state.room.back_wall_width - val;
        if (id === "lamp_table" && prop === "size_x" && f.hemnes) f.hemnes.x = f.lamp_table.x + val;
        onStateMutate();
      }
    });
  });

  container.querySelectorAll("[data-sprinkler]").forEach((el) => {
    el.addEventListener("change", () => {
      const [idxStr, axis] = el.getAttribute("data-sprinkler").split(".");
      const idx = Number(idxStr);
      const val = parseFloat(el.value);
      if (!isNaN(val) && state.room.sprinklers[idx]) {
        state.room.sprinklers[idx][axis] = val;
        onStateMutate();
      }
    });
  });
}

function buildKallaxHTML(state, storage) {
  const cols = storage.cols;
  const rows = storage.rows;
  const iconMap = {
    open: { label: "Open", sub: "Light" },
    drawers_2: { label: "2-Drw", sub: "Closed" },
    door: { label: "Door", sub: "Closed" },
    basket: { label: "Basket", sub: "Bin" }
  };

  let gridHTML = `<div class="kallax-grid" style="grid-template-columns: repeat(${cols}, 1fr);">`;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * 5 + c;
      const t = state.kallax_config.cubbies[idx] || "open";
      const meta = iconMap[t];
      gridHTML += `
        <button class="cubby-cell cubby-${t}" data-cubby-idx="${idx}" title="Click to cycle insert type">
          <span>${meta.label}</span>
          <span style="font-size:8.5px; opacity:0.75;">${meta.sub}</span>
        </button>
      `;
    }
  }
  gridHTML += `</div>`;

  return `
    <div class="section-title">Divider Size &amp; Interactive Cubby Planner</div>
    <div class="card">
      <div class="btn-row" style="margin-bottom:10px;">
        <button class="btn small ${cols === 5 ? "primary" : ""}" data-kallax-size="5">5×5 (71.6")</button>
        <button class="btn small ${cols === 4 ? "primary" : ""}" data-kallax-size="4">4×4 (57.9")</button>
        <button class="btn small ${cols === 3 ? "primary" : ""}" data-kallax-size="3">3×4 (43.9")</button>
      </div>
      <div style="font-size:11px; color:var(--ink-muted); margin-bottom:7px;">
        Click any cubby to cycle <strong>Open → 2-Drawer → Door → Woven Basket</strong> (updates 3D live).
      </div>
      ${gridHTML}
      <div style="display:flex; gap:5px; flex-wrap:wrap;">
        <span class="pill neutral">Open ${storage.counts.open}</span>
        <span class="pill neutral">2-Drw ${storage.counts.drawers_2}</span>
        <span class="pill neutral">Door ${storage.counts.door}</span>
        <span class="pill neutral">Basket ${storage.counts.basket}</span>
      </div>
    </div>

    <div class="section-title">Real Usable Storage Capacity</div>
    <div class="card ${storage.coveragePct >= 100 ? "good" : "warn"}">
      <div class="metric-row">
        <strong>Usable Capacity Coverage</strong>
        <span class="metric-val">${storage.coveragePct}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${Math.min(100, storage.coveragePct)}%;"></div>
      </div>
      <div class="metric-meta" style="color:var(--ink);">
        KALLAX usable: <strong>${storage.totalUsableCuIn.toLocaleString()} cu in</strong> (${storage.closedUsableCuIn.toLocaleString()} closed)<br/>
        Target replacement: <strong>${storage.targetNeedCuIn.toLocaleString()} cu in</strong>
      </div>
    </div>

    <div class="card">
      <div class="metric-row">
        <span>Estimated KALLAX + Inserts</span>
        <span class="metric-val">$${storage.totalKallaxEstCost}</span>
      </div>
      <div class="metric-meta">Unit ~$${storage.unitPrice} + Inserts ~$${storage.insertCost}</div>
    </div>
  `;
}

function wireKallaxEvents(container, state, onStateMutate) {
  const order = ["open", "drawers_2", "door", "basket"];
  container.querySelectorAll("[data-cubby-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-cubby-idx"));
      const cur = state.kallax_config.cubbies[idx] || "open";
      state.kallax_config.cubbies[idx] = order[(order.indexOf(cur) + 1) % order.length];
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-kallax-size]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sz = Number(btn.getAttribute("data-kallax-size"));
      const scenario = getActiveScenario(state);
      const k = scenario.furniture.find((i) => i.id === "kallax");
      if (!k) return;
      if (sz === 3) {
        scenario.kallax_variant = "kallax_3x4";
        k.label = "KALLAX 3×4";
        k.size_y = 43.875;
        k.height = 57.875;
      } else if (sz === 4) {
        scenario.kallax_variant = "kallax_4x4";
        k.label = "KALLAX 4×4";
        k.size_y = 57.875;
        k.height = 57.875;
      } else {
        scenario.kallax_variant = "kallax_5x5";
        k.label = "KALLAX 5×5";
        k.size_y = 71.625;
        k.height = 71.625;
      }
      onStateMutate();
    });
  });
}

function buildCurtainTvHTML(state, audit) {
  const cs = audit.curtainSpec;
  const tv = state.tv;
  const tvWall = tv.wall || "back";
  const tva = audit.tvAudit;

  return `
    <div class="section-title">No-Cut Ceiling L-Track Calculator</div>
    <div class="card">
      <div class="metric-row" style="margin-bottom:5px;"><span>Leg A (Long Side)</span><span class="metric-val">${cs.legA}"</span></div>
      <div class="metric-row" style="margin-bottom:5px;"><span>Leg B (Return to ${cs.side === "left" ? "Left" : "Right"} Wall)</span><span class="metric-val">${cs.legB}"</span></div>
      <div class="metric-row" style="margin-bottom:5px;"><span>Curved Centerline Total</span><span class="metric-val">${cs.totalRun}"</span></div>
      <div class="metric-row" style="margin-bottom:5px;"><span>Flat Fabric (${state.curtain.fullness_multiplier}× Fullness)</span><span class="metric-val">${cs.flatFabricWidth}" (${cs.panelCount} panels)</span></div>
      <div class="metric-row"><span>Exact Drop (Zero Pooling)</span><span class="metric-val">${cs.dropLength}"</span></div>
    </div>

    <div class="card">
      <div class="micro-label">Relocate Curtain Zone &amp; Presets</div>
      <div class="btn-row" style="margin-bottom:8px;">
        <button class="btn small ${cs.side === "right" ? "primary" : ""}" data-curtain-side="right">Back-Right</button>
        <button class="btn small ${cs.side === "left" ? "primary" : ""}" data-curtain-side="left">By Window</button>
        <button class="btn small ${cs.side === "window_u" ? "primary" : ""}" data-curtain-side="window_u">Window U-Nook</button>
        <button class="btn small ${cs.side === "straight" ? "primary" : ""}" data-curtain-side="straight">Full Straight</button>
      </div>
      <div class="btn-row" style="margin-bottom:10px;">
        <button class="btn small" data-curtain-hug>Auto-Hug KALLAX</button>
        <button class="btn small ${cs.frontY >= 104 ? "primary" : ""}" data-curtain-preset="110">Extend y=110"</button>
        <button class="btn small ${cs.frontY < 80 ? "primary" : ""}" data-curtain-preset="73.5">Short y=73.5"</button>
      </div>
      <div class="field-grid">
        <label>Curtain Openness <small>${state.curtain.open_pct}% open</small></label>
        <input type="range" min="0" max="100" value="${state.curtain.open_pct}" data-curtain="open_pct" />

        ${cs.side !== "straight" ? `
          <label>Vertical Track X <small>${cs.trackX}" from left</small></label>
          <input type="range" min="12" max="134" step="0.5" value="${cs.trackX}" data-curtain="track_x" />
        ` : ""}

        ${cs.side === "window_u" ? `
          <label>Window Top Start Y <small>${cs.backY}" from back</small></label>
          <input type="range" min="0" max="76" step="0.5" value="${cs.backY}" data-curtain="back_y" />
        ` : ""}

        <label>Front Return Y <small>${cs.frontY}" from back</small></label>
        <input type="range" min="28" max="130" step="0.5" value="${cs.frontY}" data-curtain="front_y" />

        <label>Sprinkler Mesh Header <small>NFPA 13 clearance</small></label>
        <select data-curtain="mesh_header_in">
          <option value="0" ${state.curtain.mesh_header_in === 0 ? "selected" : ""}>0" Standard</option>
          <option value="18" ${state.curtain.mesh_header_in === 18 ? "selected" : ""}>18" Mesh Top</option>
          <option value="24" ${state.curtain.mesh_header_in === 24 ? "selected" : ""}>24" Mesh Top</option>
        </select>
      </div>
    </div>

    <div class="section-title">Samsung 55" Curved TV (UN55MU6500F · 4200R)</div>
    <div class="card ${tva.tvHitsKallax || tva.tvHitsBackWall ? "danger" : tva.swivelCoversSofa ? "good" : "warn"}">
      <div class="micro-label">Mounting Wall (48.9" W × 28.3" H × 4.4" Body + VESA 400×400)</div>
      <div class="btn-row" style="margin-bottom:8px;">
        <button class="btn small ${tvWall === "back" ? "primary" : ""}" data-tv-wall="back">Back Wall</button>
        <button class="btn small ${tvWall === "right" ? "primary" : ""}" data-tv-wall="right">Right Wall</button>
        <button class="btn small ${tvWall === "left" ? "primary" : ""}" data-tv-wall="left">Left Wall</button>
      </div>
      <div class="btn-row" style="margin-bottom:10px;">
        <button class="btn small" data-tv-preset="flush">Folded (6.5" / 0°)</button>
        <button class="btn small" data-tv-preset="sofa">Sofa Swing (23" / 48°)</button>
        <button class="btn small" data-tv-preset="max">Max Out (28" / 68°)</button>
      </div>
      <div class="field-grid">
        <label>Position Along Wall <small>${tv.x_center}"</small></label>
        <input type="range" min="26" max="120" step="0.5" value="${tv.x_center}" data-tv="x_center" />

        <label>Arm Pull-Out <small>${tv.arm_extension_in ?? 6.5}" (6.5"–28")</small></label>
        <input type="range" min="6.5" max="28" step="0.5" value="${tv.arm_extension_in ?? 6.5}" data-tv="arm_extension_in" />

        <label>Swivel Angle <small>${tv.swivel_angle_deg}°</small></label>
        <input type="range" min="-65" max="75" step="1" value="${tv.swivel_angle_deg}" data-tv="swivel_angle_deg" />

        <label>Tilt Down ↕ Up <small>${tv.tilt_angle_deg || 0}°</small></label>
        <input type="range" min="-15" max="10" step="1" value="${tv.tilt_angle_deg || 0}" data-tv="tilt_angle_deg" />

        <label>Mount Height <small>${tv.mount_center_z}" center</small></label>
        <input type="range" min="38" max="66" step="1" value="${tv.mount_center_z}" data-tv="mount_center_z" />

        <label>TV Width (in) <small>~48" for 55" diag</small></label>
        <input type="number" step="1" data-tv="width" value="${tv.width}" />
      </div>
      <div class="metric-meta" style="color:var(--ink);">
        Back-corner gap: <strong>${tva.tvBackClear}"</strong> · ${tva.tvHitsBackWall ? "Pull arm further out before swiveling." : "Clear of wall & ready for articulating mount."}
      </div>
    </div>
  `;
}

function wireCurtainTvEvents(container, state, onStateMutate) {
  container.querySelectorAll("[data-curtain-side]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const side = btn.getAttribute("data-curtain-side");
      const sc = getActiveScenario(state);
      sc.curtain_side = side;
      if (side === "left") {
        sc.curtain_track_x = 56;
      } else if (side === "window_u") {
        sc.curtain_track_x = 56;
        sc.curtain_back_y = sc.curtain_back_y ?? 16;
        sc.curtain_front_y = Math.max(sc.curtain_back_y + 36, sc.curtain_front_y || 96);
      } else if (side === "right") {
        delete sc.curtain_track_x;
      }
      onStateMutate();
    });
  });

  container.querySelector("[data-curtain-hug]")?.addEventListener("click", () => {
    delete getActiveScenario(state).curtain_track_x;
    onStateMutate();
  });

  container.querySelectorAll("[data-curtain-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = parseFloat(btn.getAttribute("data-curtain-preset"));
      getActiveScenario(state).curtain_front_y = val;
      state.curtain.front_return_y = val;
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-curtain]").forEach((el) => {
    const applyCurtainVal = (skipInspector) => {
      const k = el.getAttribute("data-curtain");
      const val = parseFloat(el.value);
      if (k === "front_y") {
        getActiveScenario(state).curtain_front_y = val;
        state.curtain.front_return_y = val;
      } else if (k === "back_y") {
        getActiveScenario(state).curtain_back_y = val;
      } else if (k === "track_x") {
        getActiveScenario(state).curtain_track_x = val;
      } else {
        state.curtain[k] = val;
      }
      // Update inline numeric readout immediately while keeping slider alive during drag!
      const lblSmall = el.previousElementSibling?.querySelector("small");
      if (lblSmall) {
        if (k === "open_pct") lblSmall.textContent = `${val}% open`;
        else if (k === "track_x") lblSmall.textContent = `${val}" from left`;
        else if (k === "back_y") lblSmall.textContent = `${val}" from back`;
        else if (k === "front_y") lblSmall.textContent = `${val}" from back`;
      }
      onStateMutate(skipInspector ? { skipInspector: true } : undefined);
    };
    if (el.type === "range") {
      el.addEventListener("input", () => applyCurtainVal(true));
      el.addEventListener("change", () => applyCurtainVal(false));
    } else {
      el.addEventListener("change", () => applyCurtainVal(false));
    }
  });

  container.querySelectorAll("[data-tv-wall]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tv.wall = btn.getAttribute("data-tv-wall");
      state.tv.x_center = state.tv.wall === "back" ? 43 : 54;
      state.tv.arm_extension_in = 5;
      state.tv.swivel_angle_deg = 0;
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-tv-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.getAttribute("data-tv-preset");
      if (p === "flush") { state.tv.arm_extension_in = 6.5; state.tv.swivel_angle_deg = 0; }
      else if (p === "sofa") { state.tv.arm_extension_in = 23; state.tv.swivel_angle_deg = 48; }
      else if (p === "max") { state.tv.arm_extension_in = 28; state.tv.swivel_angle_deg = 68; }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-tv]").forEach((el) => {
    const applyTvVal = (skipInspector) => {
      const k = el.getAttribute("data-tv");
      const val = parseFloat(el.value);
      state.tv[k] = val;
      if (k === "x_center") getActiveScenario(state).tv_x_center = val;
      const lblSmall = el.previousElementSibling?.querySelector("small");
      if (lblSmall) {
        if (k === "x_center") lblSmall.textContent = `${val}"`;
        else if (k === "arm_extension_in") lblSmall.textContent = `${val}" (3"–28")`;
        else if (k === "swivel_angle_deg") lblSmall.textContent = `${val}°`;
        else if (k === "tilt_angle_deg") lblSmall.textContent = `${val}°`;
        else if (k === "mount_center_z") lblSmall.textContent = `${val}" center`;
      }
      onStateMutate(skipInspector ? { skipInspector: true } : undefined);
    };
    if (el.type === "range") {
      el.addEventListener("input", () => applyTvVal(true));
      el.addEventListener("change", () => applyTvVal(false));
    } else {
      el.addEventListener("change", () => applyTvVal(false));
    }
  });
}

function buildBomHTML(state, storage) {
  const checkedBom = JSON.parse(localStorage.getItem("oliver_bom_checked") || "{}");
  const checkedSteps = JSON.parse(localStorage.getItem("oliver_steps_checked") || "{}");

  let totalEst = 0;
  let purchasedEst = 0;
  let bomRows = "";

  for (const item of BOM_ITEMS) {
    let price = item.est;
    let title = item.name;
    if (item.id === "kallax_unit") {
      price = storage.unitPrice;
      title = `IKEA ${storage.variantLabel} — White`;
    } else if (item.id === "kallax_inserts") {
      price = storage.insertCost;
      title = `KALLAX Inserts (${storage.counts.drawers_2}× 2-Drw, ${storage.counts.door}× Door, ${storage.counts.basket}× Basket)`;
    }
    totalEst += price;
    if (checkedBom[item.id]) purchasedEst += price;

    bomRows += `
      <div class="bom-item">
        <input type="checkbox" data-bom-check="${item.id}" ${checkedBom[item.id] ? "checked" : ""} />
        <div style="flex:1;">
          <div style="font-weight:600; font-size:12px;">${title}</div>
          <div style="font-size:10.5px; color:var(--ink-muted);">
            ${item.cat} · ${item.vendor}
            ${item.url ? `· <a href="${item.url}" target="_blank" rel="noopener" style="color:var(--accent);">Vendor ↗</a>` : ""}
          </div>
        </div>
        <div class="bom-price">$${price}</div>
      </div>
    `;
  }

  let stepsRows = "";
  let doneCount = 0;
  for (const s of BUILDOUT_STEPS) {
    if (checkedSteps[s.id]) doneCount++;
    stepsRows += `
      <div class="bom-item">
        <input type="checkbox" data-step-check="${s.id}" ${checkedSteps[s.id] ? "checked" : ""} />
        <div>
          <div style="font-size:10px; font-weight:700; color:var(--accent); text-transform:uppercase; letter-spacing:0.04em;">${s.phase}</div>
          <div style="font-size:11.5px; ${checkedSteps[s.id] ? "text-decoration:line-through; opacity:0.6;" : ""}">${s.text}</div>
        </div>
      </div>
    `;
  }

  return `
    <div class="card good">
      <div class="metric-row">
        <strong>Target Ready · Feb 2027</strong>
        <span class="metric-val">$${totalEst.toLocaleString()}</span>
      </div>
      <div class="metric-meta" style="color:var(--ink);">
        Purchased: $${purchasedEst.toLocaleString()} · Build Progress: ${doneCount}/${BUILDOUT_STEPS.length} milestones
      </div>
    </div>

    <div class="section-title">Verified Bill of Materials</div>
    <div class="card">${bomRows}</div>

    <div class="section-title">February Buildout Timeline</div>
    <div class="card">${stepsRows}</div>
  `;
}

function wireBomEvents(container) {
  container.querySelectorAll("[data-bom-check]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const map = JSON.parse(localStorage.getItem("oliver_bom_checked") || "{}");
      map[cb.getAttribute("data-bom-check")] = cb.checked;
      localStorage.setItem("oliver_bom_checked", JSON.stringify(map));
    });
  });

  container.querySelectorAll("[data-step-check]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const map = JSON.parse(localStorage.getItem("oliver_steps_checked") || "{}");
      map[cb.getAttribute("data-step-check")] = cb.checked;
      localStorage.setItem("oliver_steps_checked", JSON.stringify(map));
      const txtDiv = cb.parentElement.querySelector("div > div:last-child");
      if (txtDiv) {
        txtDiv.style.textDecoration = cb.checked ? "line-through" : "none";
        txtDiv.style.opacity = cb.checked ? "0.6" : "1";
      }
    });
  });
}

function buildGalleryHTML(rendersList) {
  let html = `<div class="section-title">Photorealistic Concept Lookbook</div>`;
  if (!rendersList || rendersList.length === 0) {
    html += `<div class="card">No renders found in <code>renders/</code> yet.</div>`;
  } else {
    html += `<div class="gallery-grid">`;
    for (const r of rendersList) {
      const title = r.title || r.name.replace(/\.[^.]+$/, "").replace(/^\d+_/, "").replace(/_/g, " ");
      html += `
        <div class="gallery-card">
          <img src="${r.url}" data-lightbox-src="${r.url}" alt="${title}" />
          <div class="gallery-caption"><strong>${title}</strong><br/><span>${r.caption || "Click to enlarge"}</span></div>
        </div>
      `;
    }
    html += `</div>`;
  }

  html += `
    <div class="section-title">Apartment Reference Photos (Local Only)</div>
    <div class="gallery-grid">
      <div class="gallery-card">
        <img src="../references/actual_room_after_tree.jpeg" onerror="this.closest('.gallery-card').style.display='none'" data-lightbox-src="../references/actual_room_after_tree.jpeg" alt="Actual Room" />
        <div class="gallery-caption"><strong>Actual Room</strong> — Black HEMNES, white Babyletto, ceiling sprinklers &amp; fridge entry.</div>
      </div>
      <div class="gallery-card">
        <img src="../references/approved_visual_latest.png" onerror="this.closest('.gallery-card').style.display='none'" data-lightbox-src="../references/approved_visual_latest.png" alt="Approved North Star" />
        <div class="gallery-caption"><strong>Earlier Aesthetic North Star</strong> — Style inspiration (unsafe crib props removed in new renders).</div>
      </div>
    </div>
  `;
  return html;
}
