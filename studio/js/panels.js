/**
 * panels.js
 * Renders the 6 right-hand inspector tabs:
 * Audit | Survey | KALLAX | Curtain & TV | BOM & Build | Gallery
 */
import {
  getActiveScenario,
  getFurnitureMap,
  computeStorageAudit
} from "./geometry_engine.js";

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
  { id: "s1", phase: "Week 1 (Dec 12–18)", text: "Complete 15-min field survey & enter all 13 measurements in Survey tab" },
  { id: "s2", phase: "Week 1 (Dec 12–18)", text: "Email building super: ceiling/wall substrate, sprinkler rule, window guards" },
  { id: "s3", phase: "Week 1 (Dec 12–18)", text: "Run Painter's Tape Floor Test + cardboard KALLAX sightline check with spouse" },
  { id: "s4", phase: "Week 2 (Dec 19–25)", text: "Lock final layout (5×5 vs 4×4 KALLAX) & place IKEA + custom-cut track orders" },
  { id: "s5", phase: "Week 3 (Jan 2–8)", text: "Order oatmeal curtains (matched to exact ceiling drop), TV mount & anchors" },
  { id: "s6", phase: "Week 4 (Jan 9–15)", text: "Purge/box old TV console & coffee table items; map into KALLAX cubbies" },
  { id: "s7", phase: "Week 5 (Jan 16–22)", text: "Build Weekend Day 1: Rotate sectional, set HEMNES, assemble & anchor KALLAX" },
  { id: "s8", phase: "Week 5 (Jan 16–22)", text: "Build Weekend Day 2: Mount TV + hide cords, install ceiling track & curtains" },
  { id: "s9", phase: "Week 6 (Jan 23–30)", text: "Final AAP Safe-Sleep & Toddler-Proof Audit (empty crib, 36\" reach, temp/airflow)" }
];

export function renderInspector({
  container,
  activeTab,
  state,
  audit,
  selectedId,
  rendersList,
  onStateMutate,
  onSelectFurniture,
  onOpenLightbox
}) {
  if (activeTab === "audit") {
    container.innerHTML = buildAuditHTML(state, audit, selectedId);
    wireAuditEvents(container, state, selectedId, onStateMutate, onSelectFurniture);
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
    <div class="card" style="background: var(--bg-subtle); border-style: dashed;">
      <div style="font-weight: 700; font-size: 12px; margin-bottom: 3px;">${scenario.name}</div>
      <div style="font-size: 11.5px; color: var(--ink-muted);">${scenario.description}</div>
    </div>
  `;

  // Collisions & Drawer Conflicts
  if (audit.collisions.length > 0 || audit.drawerConflicts.length > 0) {
    html += `<div class="section-title">Active Collisions & Drawer Blocks</div>`;
    for (const c of audit.collisions) {
      html += `<div class="card danger"><strong>Collision:</strong> ${c.label}</div>`;
    }
    for (const dc of audit.drawerConflicts) {
      html += `<div class="card warn"><strong>Drawer Blocked:</strong> ${dc.label}</div>`;
    }
  }

  // Selected Furniture Quick Inspector
  if (sel) {
    html += `
      <div class="section-title">Selected: ${sel.label}</div>
      <div class="card">
        <div class="metric-row" style="margin-bottom:6px;">
          <span style="font-size:11.5px; color:var(--ink-muted);">Pos (${sel.x}", ${sel.y}") • Size ${sel.size_x}"×${sel.size_y}"×${sel.height}"</span>
          <span class="pill neutral">${sel.status}</span>
        </div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button class="btn small" data-nudge="0,-1">↑ Back</button>
          <button class="btn small" data-nudge="0,1">↓ Kitchen</button>
          <button class="btn small" data-nudge="-1,0">← Window</button>
          <button class="btn small" data-nudge="1,0">→ Right</button>
          <button class="btn small" data-rotate-sel>↻ Rotate 90°</button>
          ${sel.id === "coffee_table" ? `<button class="btn small" data-toggle-coffee>${sel.visible ? "Hide Table" : "Show Table"}</button>` : ""}
        </div>
        ${sel.group === "sectional" ? `
          <div style="margin-top:8px; padding-top:7px; border-top:1px solid var(--bg-subtle);">
            <div style="font-size:10px; font-weight:700; color:var(--ink-muted); margin-bottom:4px;">SNAP FULL 106" SECTIONAL CLEANLY TO WALL:</div>
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
              <button class="btn small" data-sofa-snap="left">Left Window</button>
              <button class="btn small" data-sofa-snap="back">Back Wall</button>
              <button class="btn small" data-sofa-snap="right">Right Wall</button>
              <button class="btn small" data-sofa-snap="kitchen">Face TV (Kitchen)</button>
            </div>
          </div>
        ` : ""}
        <div class="metric-meta" style="margin-top:6px;">${sel.notes || ""}</div>
      </div>
    `;
  } else {
    html += `
      <div class="card" style="display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:11.5px; color:var(--ink-muted);">Tip: Drag any piece on the 2D plan to test clearances live.</span>
        <button class="btn small" data-toggle-coffee>${f.coffee_table?.visible ? "Hide Coffee Table" : "+ Test Coffee Table"}</button>
      </div>
    `;
  }

  // Clearance Audit Metrics
  html += `<div class="section-title">Mathematical Clearance Audit</div>`;
  for (const m of audit.metrics) {
    const cls = m.status === "pass" ? "good" : m.status === "tight" ? "warn" : "danger";
    const pillText = m.status === "pass" ? "OK" : m.status === "tight" ? "Tight" : "Pinch / Risk";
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

  // Safe Sleep & NYC Sprinkler Alerts
  html += `<div class="section-title">Safe-Sleep & NYC Sprinkler Checks</div>`;
  for (const issue of audit.cribReachIssues) {
    html += `<div class="card warn"><strong>Crib Reach:</strong> ${issue}</div>`;
  }
  const spWarnings = audit.curtainSpec.sprinklerAlerts.filter((a) => a.needsMeshWarning);
  if (spWarnings.length > 0 && (state.curtain.mesh_header_in || 0) < 18) {
    html += `
      <div class="card warn">
        <strong>NYC Ceiling Sprinkler Notice:</strong> Track passes within ${spWarnings[0].minDist}" of a ceiling sprinkler (or encloses one). Confirm NFPA 18" clearance with building super — you can preview an <strong>18" Breathable Mesh Header</strong> in the <em>Curtain & TV</em> tab.
      </div>
    `;
  } else {
    html += `<div class="card good"><strong>Sprinkler Header:</strong> ${state.curtain.mesh_header_in >= 18 ? '18" breathable mesh top enabled in model.' : "Track stays clear of modeled sprinkler zones (verify real coordinates on site)."}</div>`;
  }

  return html;
}

function wireAuditEvents(container, state, selectedId, onStateMutate) {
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
      for (const t of targets) {
        t.x = Math.max(0, Math.min(state.room.back_wall_width - t.size_x, Math.round((t.x + dx) * 4) / 4));
        t.y = Math.max(0, Math.min(state.room.depth_to_cutoff + 30 - t.size_y, Math.round((t.y + dy) * 4) / 4));
      }
      onStateMutate();
    });
  });

  const rotBtn = container.querySelector("[data-rotate-sel]");
  if (rotBtn && selectedId && f[selectedId]) {
    rotBtn.addEventListener("click", () => {
      if (window._rotateSelectedFurniture) {
        window._rotateSelectedFurniture();
      }
    });
  }

  // 1-click clean wall-snaps for the full rigid 106" West Elm Urban Sectional (zero unrealistic splits!)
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

  container.querySelectorAll("[data-toggle-coffee]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (f.coffee_table) {
        f.coffee_table.visible = !f.coffee_table.visible;
        onStateMutate();
      }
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
    <div class="card" style="background:var(--accent-soft); border-color:#dfc4ac;">
      <strong>Live Field Measurement Workbench:</strong> Enter real tape-measure numbers from <code>docs/field_survey_sheet.md</code>. Every edit immediately updates 2D, 3D, clearances, and the curtain cut calculator.
    </div>

    <div class="section-title">Room & Boundary Dimensions (Inches)</div>
    <div class="card">
      <div class="field-grid">
        <label>Back Wall Width <small>Confirmed: 146"</small></label>
        <input type="number" step="0.25" data-room="back_wall_width" value="${r.back_wall_width}" />

        <label>Depth to Cutoff <small>Approx confirmed: 110"</small></label>
        <input type="number" step="0.25" data-room="depth_to_cutoff" value="${r.depth_to_cutoff}" />

        <label>Cutoff Edge Meaning <small>CRITICAL: Which HEMNES face?</small></label>
        <select data-room="cutoff_reference_edge">
          <option value="living_face" ${r.cutoff_reference_edge === "living_face" ? "selected" : ""}>Living-Facing</option>
          <option value="kitchen_face" ${r.cutoff_reference_edge === "kitchen_face" ? "selected" : ""}>Kitchen-Facing</option>
        </select>

        <label>Inward Beam Projection <small>Confirmed: 12"</small></label>
        <input type="number" step="0.25" data-room="beam_inward_projection" value="${r.beam_inward_projection}" />

        <label>Right Wall to Fridge <small>TBD — Measure on site</small></label>
        <input type="number" step="0.5" data-room="right_wall_to_fridge" value="${r.right_wall_to_fridge}" />

        <label>Ceiling Height <small>TBD — Sets curtain drop!</small></label>
        <input type="number" step="0.5" data-room="ceiling_height" value="${r.ceiling_height}" />

        <label>Overhead Soffit Drop <small>TBD — At kitchen beam</small></label>
        <input type="number" step="0.5" data-room="soffit_drop" value="${r.soffit_drop}" />
      </div>
    </div>

    <div class="section-title">Unconfirmed Furniture Dimensions</div>
    <div class="card">
      <div class="field-grid">
        <label>Babyletto Width (along wall) <small>Est: 42"</small></label>
        <input type="number" step="0.25" data-furn="babyletto.size_y" value="${baby.size_y}" />

        <label>Babyletto Depth <small>Est: 18"</small></label>
        <input type="number" step="0.25" data-furn="babyletto.size_x" value="${baby.size_x}" />

        <label>Babyletto Height <small>Est: 34"</small></label>
        <input type="number" step="0.25" data-furn="babyletto.height" value="${baby.height}" />

        <label>Lamp Table Width (X) <small>Est: 30"</small></label>
        <input type="number" step="0.25" data-furn="lamp_table.size_x" value="${lamp.size_x}" />

        <label>Lamp Table Depth (Y) <small>Est: 20"</small></label>
        <input type="number" step="0.25" data-furn="lamp_table.size_y" value="${lamp.size_y}" />

        <label>Crib Height <small>Est: 36" (Footprint 50×30 confirmed)</small></label>
        <input type="number" step="0.5" data-furn="crib.height" value="${crib.height}" />
      </div>
    </div>

    <div class="section-title">Concealed Ceiling Sprinklers (Measure from Back-Left)</div>
    <div class="card">
      <div class="field-grid">
        <label>Sprinkler #1 X / Y <small>Distance from Left wall / Back wall</small></label>
        <div style="display:flex; gap:4px;">
          <input type="number" step="1" data-sprinkler="0.x" value="${r.sprinklers[0].x}" />
          <input type="number" step="1" data-sprinkler="0.y" value="${r.sprinklers[0].y}" />
        </div>
        <label>Sprinkler #2 X / Y <small>Distance from Left wall / Back wall</small></label>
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
      if (key === "right_wall_to_fridge") {
        state.room.fridge.y = state.room.right_wall_to_fridge;
      }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-furn]").forEach((el) => {
    el.addEventListener("change", () => {
      const [id, prop] = el.getAttribute("data-furn").split(".");
      const val = parseFloat(el.value);
      if (f[id] && !isNaN(val) && val > 2) {
        f[id][prop] = val;
        // Keep right-wall items flush to right wall
        if (id === "babyletto" && prop === "size_x") {
          f[id].x = state.room.back_wall_width - val;
        }
        // Keep HEMNES adjacent to lamp table when lamp table width changes
        if (id === "lamp_table" && prop === "size_x" && f.hemnes) {
          f.hemnes.x = f.lamp_table.x + val;
        }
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
    <div class="section-title">Divider Size & Interactive Cubby Planner</div>
    <div class="card">
      <div style="display:flex; gap:6px; margin-bottom:10px;">
        <button class="btn small ${cols === 5 ? "primary" : ""}" data-kallax-size="5">5×5 (71.6" L/H)</button>
        <button class="btn small ${cols === 4 ? "primary" : ""}" data-kallax-size="4">4×4 (57.9" L/H — Zero Pinch)</button>
      </div>
      <div style="font-size:11px; color:var(--ink-muted); margin-bottom:7px;">
        Click any cubby below to cycle: <strong>Open → 2-Drawer → Door → Woven Basket</strong> (updates 3D live!). Keep top row open for daylight.
      </div>
      ${gridHTML}
      <div style="display:flex; gap:6px; flex-wrap:wrap; font-size:11px;">
        <span class="pill neutral">Open: ${storage.counts.open}</span>
        <span class="pill neutral">2-Drawer: ${storage.counts.drawers_2}</span>
        <span class="pill neutral">Door: ${storage.counts.door}</span>
        <span class="pill neutral">Basket: ${storage.counts.basket}</span>
      </div>
    </div>

    <div class="section-title">Real Usable Storage Audit</div>
    <div class="card ${storage.coveragePct >= 100 ? "good" : "warn"}">
      <div class="metric-row">
        <strong>Usable Capacity Coverage</strong>
        <span class="metric-val">${storage.coveragePct}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${Math.min(100, storage.coveragePct)}%;"></div>
      </div>
      <div class="metric-meta" style="color:var(--ink);">
        Total KALLAX usable: <strong>${storage.totalUsableCuIn.toLocaleString()} cu in</strong> (${storage.closedUsableCuIn.toLocaleString()} closed)<br/>
        Target replacement (Old TV Console + Coffee Table + Baby Gear): <strong>${storage.targetNeedCuIn.toLocaleString()} cu in</strong>
      </div>
    </div>

    <div class="card">
      <div class="metric-row">
        <span>Estimated KALLAX + Inserts Total</span>
        <span class="metric-val">$${storage.totalKallaxEstCost}</span>
      </div>
      <div class="metric-meta">Unit ~$${storage.unitPrice} + Inserts ~$${storage.insertCost} (verify live NYC IKEA stock in BOM).</div>
    </div>
  `;
}

function wireKallaxEvents(container, state, onStateMutate) {
  const order = ["open", "drawers_2", "door", "basket"];
  container.querySelectorAll("[data-cubby-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-cubby-idx"));
      const cur = state.kallax_config.cubbies[idx] || "open";
      const next = order[(order.indexOf(cur) + 1) % order.length];
      state.kallax_config.cubbies[idx] = next;
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-kallax-size]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sz = Number(btn.getAttribute("data-kallax-size"));
      const scenario = getActiveScenario(state);
      const k = scenario.furniture.find((i) => i.id === "kallax");
      if (!k) return;
      if (sz === 4) {
        scenario.kallax_variant = "kallax_4x4";
        k.label = "KALLAX 4×4";
        k.size_y = 57.875;
        k.height = 57.875;
        scenario.curtain_front_y = 60;
      } else {
        scenario.kallax_variant = "kallax_5x5";
        k.label = "KALLAX 5×5";
        k.size_y = 71.625;
        k.height = 71.625;
        scenario.curtain_front_y = 73.5;
      }
      onStateMutate();
    });
  });
}

function buildCurtainTvHTML(state, audit) {
  const cs = audit.curtainSpec;
  const tv = state.tv;
  const tva = audit.tvAudit;

  return `
    <div class="section-title">No-Cut Ceiling L-Track Calculator</div>
    <div class="card">
      <div class="metric-row" style="margin-bottom:6px;">
        <strong>Leg A (Alongside KALLAX)</strong>
        <span class="metric-val">${cs.legA}"</span>
      </div>
      <div class="metric-row" style="margin-bottom:6px;">
        <strong>Leg B (Front Nursery Return)</strong>
        <span class="metric-val">${cs.legB}"</span>
      </div>
      <div class="metric-row" style="margin-bottom:6px;">
        <strong>Curved Centerline Total (r=${cs.cornerRadius}")</strong>
        <span class="metric-val">${cs.totalRun}"</span>
      </div>
      <div class="metric-row" style="margin-bottom:6px;">
        <strong>Recommended Flat Fabric (${state.curtain.fullness_multiplier}×)</strong>
        <span class="metric-val">${cs.flatFabricWidth}" (${cs.panelCount} panels)</span>
      </div>
      <div class="metric-row">
        <strong>Exact Curtain Drop (No Pooling)</strong>
        <span class="metric-val">${cs.dropLength}"</span>
      </div>
      <div class="metric-meta" style="margin-top:6px;">
        Computed from Ceiling (${state.room.ceiling_height}") − Track Drop (${state.curtain.ceiling_clearance_in}") − Floor Gap (${state.curtain.floor_clearance_in}"). Do not order custom cuts until ceiling height & KALLAX are field-confirmed!
      </div>
    </div>

    <div class="card">
      <div style="font-size:11px; font-weight:700; color:var(--ink-muted); margin-bottom:6px;">NURSERY CURTAIN SIDE &amp; POSITION (OR DRAG ↔ / ↕ IN 2D!)</div>
      <div style="display:flex; gap:6px; margin-bottom:8px; flex-wrap:wrap;">
        <button class="btn small ${cs.side === "right" ? "primary" : ""}" data-curtain-side="right">Right Wall Nursery</button>
        <button class="btn small ${cs.side === "left" ? "primary" : ""}" data-curtain-side="left">Left Window Nursery</button>
        <button class="btn small" data-curtain-hug>Auto-Hug KALLAX</button>
      </div>
      <div style="display:flex; gap:6px; margin-bottom:10px; flex-wrap:wrap;">
        <button class="btn small ${cs.frontY >= 104 ? "primary" : ""}" data-curtain-preset="110">Extend to y=110"</button>
        <button class="btn small ${cs.frontY < 80 ? "primary" : ""}" data-curtain-preset="73.5">Short Track (y=73.5")</button>
      </div>
      <div class="field-grid">
        <label>Curtain Openness <small>Animates live in 3D</small></label>
        <input type="range" min="0" max="100" value="${state.curtain.open_pct}" data-curtain="open_pct" />

        <label>Vertical Track X (in) <small>Current: ${cs.trackX}" from left window wall</small></label>
        <input type="range" min="18" max="128" step="0.5" value="${cs.trackX}" data-curtain="track_x" />

        <label>Front Return Y (in) <small>Current: ${cs.frontY}" from back wall</small></label>
        <input type="range" min="38" max="120" step="0.5" value="${cs.frontY}" data-curtain="front_y" />

        <label>Breathable Mesh Header <small>0" standard • 18" NYC sprinkler safe</small></label>
        <select data-curtain="mesh_header_in">
          <option value="0" ${state.curtain.mesh_header_in === 0 ? "selected" : ""}>0" (Full Fabric)</option>
          <option value="18" ${state.curtain.mesh_header_in === 18 ? "selected" : ""}>18" Mesh Top</option>
          <option value="24" ${state.curtain.mesh_header_in === 24 ? "selected" : ""}>24" Mesh Top</option>
        </select>
      </div>
    </div>

    <div class="section-title">Articulating TV Mount & Sightline (Drag ↔ TV on 2D Wall!)</div>
    <div class="card ${tva.tvHitsKallax || tva.tvHitsBackWall ? "danger" : tva.swivelCoversSofa ? "good" : "warn"}">
      <div style="display:flex; gap:6px; margin-bottom:10px; flex-wrap:wrap;">
        <button class="btn small" data-tv-preset="flush">Tucked Flush (4" / 0°)</button>
        <button class="btn small" data-tv-preset="sofa">Swing to Sofa (22" / 48°)</button>
        <button class="btn small" data-tv-preset="max">Max Swing Out (28" / 68°)</button>
      </div>
      <div class="field-grid">
        <label>Wall Position X <small>Current: ${tv.x_center}" from window wall (or drag in 2D!)</small></label>
        <input type="range" min="25" max="115" step="0.5" value="${tv.x_center}" data-tv="x_center" />

        <label>Arm Extension Out <small>Current: ${tv.arm_extension_in ?? 12}" from back wall (3"–28")</small></label>
        <input type="range" min="3" max="28" step="0.5" value="${tv.arm_extension_in ?? 12}" data-tv="arm_extension_in" />

        <label>Swivel Angle <small>Current: ${tv.swivel_angle_deg}° (+ toward sofa)</small></label>
        <input type="range" min="-65" max="75" step="1" value="${tv.swivel_angle_deg}" data-tv="swivel_angle_deg" />

        <label>Mount Height (Center) <small>Current: ${tv.mount_center_z}" off floor</small></label>
        <input type="range" min="38" max="66" step="1" value="${tv.mount_center_z}" data-tv="mount_center_z" />

        <label>TV Screen Width (in) <small>~48" for 55" diagonal</small></label>
        <input type="number" step="1" data-tv="width" value="${tv.width}" />
      </div>
      <div class="metric-meta" style="color:var(--ink);">
        Sofa center angle: <strong>${tva.sofaViewAngle}°</strong> • Chaise angle: <strong>${tva.chaiseViewAngle}°</strong> • Back-corner wall gap: <strong>${tva.tvBackClear}"</strong><br/>
        ${tva.tvHitsKallax ? "⚠️ TV edge overlaps KALLAX! Drag TV left along back wall or pull arm out." : ""}
        ${tva.tvHitsBackWall ? "⚠️ TV corner hits back wall at this swivel! Pull Arm Extension further out (≥20\")." : ""}
        ${!tva.tvHitsKallax && !tva.tvHitsBackWall ? "✓ Clear of KALLAX & back wall — full articulating swing fits cleanly!" : ""}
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
      // Place track sensibly on the chosen side if moving sides
      sc.curtain_track_x = side === "left" ? 54 : 93.875;
      onStateMutate();
    });
  });

  container.querySelector("[data-curtain-hug]")?.addEventListener("click", () => {
    const sc = getActiveScenario(state);
    delete sc.curtain_track_x;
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
    const evt = el.type === "range" ? "input" : "change";
    el.addEventListener(evt, () => {
      const k = el.getAttribute("data-curtain");
      const val = parseFloat(el.value);
      if (k === "front_y") {
        getActiveScenario(state).curtain_front_y = val;
        state.curtain.front_return_y = val;
      } else if (k === "track_x") {
        getActiveScenario(state).curtain_track_x = val;
      } else {
        state.curtain[k] = val;
      }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-tv-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.getAttribute("data-tv-preset");
      if (p === "flush") {
        state.tv.arm_extension_in = 4;
        state.tv.swivel_angle_deg = 0;
      } else if (p === "sofa") {
        state.tv.arm_extension_in = 22;
        state.tv.swivel_angle_deg = 48;
      } else if (p === "max") {
        state.tv.arm_extension_in = 28;
        state.tv.swivel_angle_deg = 68;
      }
      onStateMutate();
    });
  });

  container.querySelectorAll("[data-tv]").forEach((el) => {
    const evt = el.type === "range" ? "input" : "change";
    el.addEventListener(evt, () => {
      const k = el.getAttribute("data-tv");
      state.tv[k] = parseFloat(el.value);
      onStateMutate();
    });
  });
}

function buildBomHTML(state, storage) {
  const checkedBom = JSON.parse(localStorage.getItem("oliver_bom_checked") || "{}");
  const checkedSteps = JSON.parse(localStorage.getItem("oliver_steps_checked") || "{}");

  // Sync KALLAX dynamic estimates into BOM display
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
            ${item.cat} • ${item.vendor}
            ${item.url ? `• <a href="${item.url}" target="_blank" style="color:var(--accent);">Link ↗</a>` : ""}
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
          <div style="font-size:10px; font-weight:700; color:var(--accent); text-transform:uppercase;">${s.phase}</div>
          <div style="font-size:11.5px; ${checkedSteps[s.id] ? "text-decoration:line-through; opacity:0.6;" : ""}">${s.text}</div>
        </div>
      </div>
    `;
  }

  return `
    <div class="card good">
      <div class="metric-row">
        <strong>Target Ready: Feb 2027</strong>
        <span class="metric-val">Est. $${totalEst.toLocaleString()}</span>
      </div>
      <div class="metric-meta" style="color:var(--ink);">
        Purchased/Checked: $${purchasedEst.toLocaleString()} • Build Progress: ${doneCount}/${BUILDOUT_STEPS.length} steps
      </div>
    </div>

    <div class="section-title">Interactive Bill of Materials (See docs/procurement_bom.md)</div>
    <div class="card">${bomRows}</div>

    <div class="section-title">February Countdown Execution Checklist</div>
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
  let html = `<div class="section-title">Geometry-Locked Photorealistic Mockups</div>`;
  if (!rendersList || rendersList.length === 0) {
    html += `<div class="card">No renders found in <code>renders/</code> yet.</div>`;
  } else {
    html += `<div class="gallery-grid">`;
    for (const r of rendersList) {
      const pretty = r.name.replace(/\.[^.]+$/, "").replace(/^\d+_/, "").replace(/_/g, " ");
      html += `
        <div class="gallery-card">
          <img src="${r.url}" data-lightbox-src="${r.url}" alt="${pretty}" />
          <div class="gallery-caption"><strong style="text-transform:capitalize;">${pretty}</strong> — Click to enlarge</div>
        </div>
      `;
    }
    html += `</div>`;
  }

  html += `
    <div class="section-title">Reference Photos & Prior Visuals (Local Only)</div>
    <div class="gallery-grid">
      <div class="gallery-card">
        <img src="../references/actual_room_after_tree.jpeg" onerror="this.closest('.gallery-card').style.display='none'" data-lightbox-src="../references/actual_room_after_tree.jpeg" alt="Actual Room" />
        <div class="gallery-caption"><strong>Actual Room (After Tree Removal)</strong> — Shows black HEMNES, white Babyletto, ceiling sprinklers & fridge entry.</div>
      </div>
      <div class="gallery-card">
        <img src="../references/approved_visual_latest.png" onerror="this.closest('.gallery-card').style.display='none'" data-lightbox-src="../references/approved_visual_latest.png" alt="Approved North Star" />
        <div class="gallery-caption"><strong>Earlier Approved Aesthetic North Star</strong> — Aesthetic inspiration (not scale-certified; unsafe crib props removed in new renders).</div>
      </div>
    </div>
  `;
  return html;
}
