/**
 * app.js — Enterprise Studio & Family Showcase Controller
 * Supports local Python persistence + 100% static GitHub Pages, bespoke modals,
 * live finish studio, 5-chapter narrated story tour, 2D zoom & rigid rotation,
 * and keyboard shortcuts (WASD, F fullscreen, H clean view, ⌘Z undo).
 */
import { auditLayout, getActiveScenario, ensureFinishes } from "./geometry_engine.js";
import { Planner2D } from "./planner_2d.js";
import { Viewer3D } from "./viewer_3d.js";
import { renderInspector } from "./panels.js";
import { openScenarioModal, openCompareMatrixModal, openShareModal, closeModal } from "./modals.js";
import { FINISH_PALETTES } from "./textures.js";
import { ICONS } from "./icons.js";

let state = null;
let initialStateSnapshot = null;
let undoStack = [];
let isStaticHost = false;
let planner2D = null;
let viewer3D = null;
let activeTab = "audit";
let selectedId = null;
let rendersList = [];
let lookbookIndex = 0;

function injectIcons() {
  document.querySelectorAll("[data-icon]").forEach((el) => {
    const key = el.getAttribute("data-icon");
    if (ICONS[key]) el.innerHTML = ICONS[key];
  });
}

function pushUndo() {
  if (!state) return;
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 35) undoStack.shift();
}

let autoSaveTimer = null;

function setSaveButtonIndicator(label) {
  const btn = document.getElementById("btn-save");
  if (!btn) return;
  const span = btn.querySelector("span:last-child");
  if (span) span.textContent = label;
}

function persistLocalQuietly() {
  if (!state) return;
  try { localStorage.setItem("oliver_nursery_state_v2", JSON.stringify(state)); } catch {}
}

async function persistToDiskNow(silent = true) {
  if (!state) return false;
  state.meta.updated_at = new Date().toISOString().slice(0, 10);
  persistLocalQuietly();
  if (isStaticHost) {
    setSaveButtonIndicator("Saved");
    setTimeout(() => setSaveButtonIndicator("Save"), 1600);
    return true;
  }
  setSaveButtonIndicator("Saving…");
  try {
    const res = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state)
    });
    const out = await res.json();
    if (out.ok) {
      setSaveButtonIndicator("Saved ✓");
      setTimeout(() => setSaveButtonIndicator("Save"), 1800);
      if (!silent) showToast("Saved to data/nursery_state.json");
      return true;
    }
    if (!silent) showToast(`Save error: ${out.error}`);
  } catch {
    if (!silent) showToast("Saved locally in browser");
  }
  setSaveButtonIndicator("Save");
  return false;
}

function scheduleAutoSave(immediate = false) {
  if (!state) return;
  persistLocalQuietly();
  clearTimeout(autoSaveTimer);
  if (immediate) {
    persistToDiskNow(true);
  } else {
    autoSaveTimer = setTimeout(() => persistToDiskNow(true), 400);
  }
}

function populateScenarioDropdown() {
  const scenarioSelect = document.getElementById("scenario-select");
  if (!scenarioSelect || !state) return;
  scenarioSelect.innerHTML = "";
  for (const [id, sc] of Object.entries(state.scenarios)) {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = sc.name;
    if (id === state.meta.active_scenario) opt.selected = true;
    scenarioSelect.appendChild(opt);
  }
}

function rotateSelectedFurniture() {
  if (!state || !selectedId) {
    showToast("Select a furniture piece on the 2D plan first");
    return;
  }
  const sc = getActiveScenario(state);
  const item = sc.furniture.find((i) => i.id === selectedId);
  if (!item) return;
  pushUndo();

  const room = state.room;
  if (item.group === "sectional") {
    const pieces = sc.furniture.filter((i) => i.group === "sectional");
    const minX = Math.min(...pieces.map((p) => p.x));
    const minY = Math.min(...pieces.map((p) => p.y));
    const maxX = Math.max(...pieces.map((p) => p.x + p.size_x));
    const maxY = Math.max(...pieces.map((p) => p.y + p.size_y));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    for (const p of pieces) {
      const pcx = p.x + p.size_x / 2;
      const pcy = p.y + p.size_y / 2;
      const relX = pcx - cx;
      const relY = pcy - cy;
      const newCx = cx - relY;
      const newCy = cy + relX;
      const oldW = p.size_x;
      p.size_x = p.size_y;
      p.size_y = oldW;
      p.x = Math.round((newCx - p.size_x / 2) * 4) / 4;
      p.y = Math.round((newCy - p.size_y / 2) * 4) / 4;
      p.rot_steps = ((p.rot_steps || 0) + 1) % 4;
    }
    const nMinX = Math.min(...pieces.map((p) => p.x));
    const nMinY = Math.min(...pieces.map((p) => p.y));
    const nMaxX = Math.max(...pieces.map((p) => p.x + p.size_x));
    const nMaxY = Math.max(...pieces.map((p) => p.y + p.size_y));
    let shiftX = 0, shiftY = 0;
    if (nMinX < 0) shiftX = -nMinX;
    else if (nMaxX > room.back_wall_width) shiftX = room.back_wall_width - nMaxX;
    if (nMinY < 0) shiftY = -nMinY;
    else if (nMaxY > room.depth_to_cutoff + 24) shiftY = room.depth_to_cutoff + 24 - nMaxY;
    for (const p of pieces) {
      p.x = Math.round((p.x + shiftX) * 4) / 4;
      p.y = Math.round((p.y + shiftY) * 4) / 4;
    }
    showToast('Rotated full 106" Urban Sectional 90°');
  } else {
    const tmp = item.size_x;
    item.size_x = item.size_y;
    item.size_y = tmp;
    item.rot_steps = ((item.rot_steps || 0) + 1) % 4;
    item.x = Math.max(0, Math.min(room.back_wall_width - item.size_x, item.x));
    item.y = Math.max(0, Math.min(room.depth_to_cutoff + 24 - item.size_y, item.y));
    const sideCycle = { left: "top", top: "right", right: "bottom", bottom: "left" };
    if (item.drawer_side) item.drawer_side = sideCycle[item.drawer_side] || item.drawer_side;
    showToast(`Rotated ${item.label} 90°`);
  }
  updateAll();
}
window._rotateSelectedFurniture = rotateSelectedFurniture;

async function loadStateAndRenders() {
  let needsDiskSync = false;
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("json")) {
      state = await res.json();
      isStaticHost = false;
      // Recover any user-created custom versions saved in browser storage so nothing ever vanishes!
      for (const lsKey of ["oliver_nursery_state_v2", "oliver_nursery_state_v1"]) {
        try {
          const cached = JSON.parse(localStorage.getItem(lsKey) || "null");
          if (cached?.scenarios) {
            for (const [sid, sc] of Object.entries(cached.scenarios)) {
              if (sid.startsWith("custom_") && !state.scenarios[sid]) {
                state.scenarios[sid] = sc;
                needsDiskSync = true;
              }
            }
          }
        } catch {}
      }
    } else {
      throw new Error("static");
    }
  } catch {
    isStaticHost = true;
    const res = await fetch("../data/nursery_state.json", { cache: "no-store" });
    const fresh = await res.json();
    const savedLocal = localStorage.getItem("oliver_nursery_state_v2");
    if (savedLocal) {
      try {
        const parsed = JSON.parse(savedLocal);
        for (const [sid, sc] of Object.entries(fresh.scenarios)) {
          if (!parsed.scenarios[sid]) parsed.scenarios[sid] = sc;
        }
        // Apply confirmed flat ceiling & sleek black TV defaults on older cached local states
        if (parsed.room && fresh.room?.soffit_drop === 0) {
          parsed.room.soffit_drop = 0;
          if (parsed.room.survey_status) parsed.room.survey_status.soffit_drop = "confirmed_flat";
        }
        if (parsed.tv && typeof parsed.tv.tilt_angle_deg !== "number") {
          parsed.tv.tilt_angle_deg = 0;
          if (parsed.finishes && parsed.finishes.tvMode === "frame_art") parsed.finishes.tvMode = "off";
        }
        // Apply confirmed Babyletto dimensions (19.25" D × 48.25" L × 34" H) cleanly
        for (const sc of Object.values(parsed.scenarios || {})) {
          const b = sc.furniture?.find((i) => i.id === "babyletto");
          if (b && b.status !== "confirmed") {
            const isRotated = b.size_x > b.size_y;
            b.size_x = isRotated ? 48.25 : 19.25;
            b.size_y = isRotated ? 19.25 : 48.25;
            b.height = 34;
            b.status = "confirmed";
            if (!isRotated && b.x > 100) b.x = 126.75;
          }
        }
        if (parsed.tv && parsed.tv.width !== 48.9) {
          parsed.tv.model = 'Samsung 55" Curved 4K (UN55MU6500F)';
          parsed.tv.width = 48.9;
          parsed.tv.height = 28.3;
          parsed.tv.depth_no_stand = 4.4;
          parsed.tv.curve_radius_in = 165.35;
          parsed.tv.arm_extension_in = Math.max(6.5, parsed.tv.arm_extension_in || 6.5);
          parsed.tv.status = "manufacturer";
        }
        state = parsed;
      } catch {
        state = fresh;
      }
    } else {
      // Carry forward any user-created custom_* scenarios from v1 while upgrading built-ins cleanly
      try {
        const oldV1 = JSON.parse(localStorage.getItem("oliver_nursery_state_v1") || "null");
        if (oldV1?.scenarios) {
          for (const [sid, sc] of Object.entries(oldV1.scenarios)) {
            if (sid.startsWith("custom_") && !fresh.scenarios[sid]) fresh.scenarios[sid] = sc;
          }
        }
      } catch {}
      state = fresh;
    }
  }
  ensureFinishes(state);
  if (needsDiskSync) scheduleAutoSave(true);

  try {
    const mRes = await fetch("../data/renders_manifest.json");
    if (mRes.ok) {
      const mJson = await mRes.json();
      rendersList = mJson.renders || [];
    }
  } catch {
    rendersList = [];
  }
}

async function init() {
  injectIcons();
  await loadStateAndRenders();
  initialStateSnapshot = JSON.stringify(state);

  const scenarioSelect = document.getElementById("scenario-select");
  populateScenarioDropdown();
  scenarioSelect.addEventListener("change", () => selectScenario(scenarioSelect.value));

  planner2D = new Planner2D(
    document.getElementById("planner-svg"),
    (opts) => updateAll(opts),
    (id) => { selectedId = id; updateAll(); }
  );
  document.getElementById("planner-svg").addEventListener("pointerdown", () => pushUndo(), true);

  const v3Container = document.getElementById("viewport-3d");
  const pinchHud = document.getElementById("pinch-hud");
  try {
    viewer3D = new Viewer3D(
      v3Container,
      (pose) => {
        planner2D?.updatePlayerMarker(pose);
        if (pose.pinchAlert) {
          pinchHud.textContent = pose.pinchAlert;
          pinchHud.classList.add("show");
        } else {
          pinchHud.classList.remove("show");
        }
      },
      (tourInfo) => handleStoryTourUI(tourInfo)
    );
  } catch (err) {
    v3Container.innerHTML = `<div style="padding:24px; color:#706a62;">3D WebGL unavailable (${err.message}). 2D Blueprint remains fully active.</div>`;
  }

  wireToolbar();
  wireTabs();
  wire3DOverlay();
  wireShowcaseAndModals();
  wireTopActions();
  wireLightbox();

  updateAll({ skipSave: true });
  if (viewer3D) viewer3D.setCameraPreset("north_star", true);

  const params = new URLSearchParams(window.location.search);
  const urlMode = params.get("mode");
  if (urlMode === "tour" || urlMode === "showcase") {
    enterShowcaseMode(true);
  }
}

function selectScenario(id) {
  if (!state.scenarios[id]) return;
  state.meta.active_scenario = id;
  const sc = state.scenarios[id];
  if (typeof sc.tv_x_center === "number") {
    state.tv.x_center = sc.tv_x_center;
  }
  selectedId = null;
  if (viewer3D) viewer3D.player.pinchAlert = null;
  document.getElementById("pinch-hud")?.classList.remove("show");
  populateScenarioDropdown();
  scheduleAutoSave(true);
  updateAll({ skipSave: true });
}

function handleStoryTourUI(info) {
  const bar = document.getElementById("story-caption-bar");
  const studioTourBtn = document.getElementById("btn-guided-tour");
  const dockTourBtn = document.getElementById("btn-showcase-tour-dock");
  if (!info.active) {
    bar.classList.remove("open");
    if (studioTourBtn) studioTourBtn.innerHTML = `${ICONS.play}<span>Tour</span>`;
    if (dockTourBtn) dockTourBtn.innerHTML = `${ICONS.play}<span>Story Tour</span>`;
    return;
  }
  bar.classList.add("open");
  document.getElementById("story-chapter-title").textContent = info.title;
  document.getElementById("story-chapter-sub").textContent = info.subtitle;
  document.getElementById("story-progress-fill").style.width = `${Math.round(info.progress * 100)}%`;
  document.querySelectorAll("[data-story-jump]").forEach((dot) => {
    dot.classList.toggle("active", Number(dot.getAttribute("data-story-jump")) === info.chapterIndex);
  });
  if (studioTourBtn) studioTourBtn.innerHTML = `${ICONS.stop}<span>Stop</span>`;
  if (dockTourBtn) dockTourBtn.innerHTML = `${ICONS.stop}<span>Stop</span>`;

  // Sync active light button highlight & curtain slider with live story chapter motion
  document.querySelectorAll("[data-light]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-light") === info.light);
  });
  const cSlider = document.getElementById("curtain-slider-3d");
  if (cSlider && state) cSlider.value = state.curtain.open_pct;
}

function updateAll(opts = {}) {
  if (!state) return;
  const { skipInspector = false, skipSave = false } = opts || {};
  const audit = auditLayout(state);
  const sc = getActiveScenario(state);

  document.getElementById("pill-pass").textContent = `${audit.summary.pass} Pass`;
  document.getElementById("pill-tight").textContent = `${audit.summary.tight} Tight`;
  document.getElementById("pill-conflict").textContent = `${audit.summary.conflict} Risk`;

  const scLabel = document.getElementById("showcase-scenario-label");
  if (scLabel) scLabel.textContent = sc.name;

  const cSlider = document.getElementById("curtain-slider-3d");
  if (cSlider) cSlider.value = state.curtain.open_pct;
  syncTvSwingLabel();
  if (!skipSave && !skipInspector) scheduleAutoSave(false);
  else if (!skipSave) persistLocalQuietly();

  planner2D.render(state, audit);
  if (viewer3D) viewer3D.renderState(state, audit);

  const flipBtn = document.getElementById("btn-2d-flip-curtain");
  if (flipBtn) {
    const isWindowSide = audit.curtainSpec.side === "left" || audit.curtainSpec.side === "window_u";
    flipBtn.innerHTML = `${ICONS.flip}<span>${isWindowSide ? "To Right" : "To Window"}</span>`;
  }

  const edLabel = document.getElementById("editor-2d-label");
  if (edLabel) {
    if (selectedId === "__tv__") {
      const tv = state.tv;
      edLabel.textContent = `Wall TV (${(tv.wall || "back").toUpperCase()} · x=${tv.x_center}", Out ${tv.arm_extension_in ?? 5}", Swivel ${tv.swivel_angle_deg}°, Tilt ${tv.tilt_angle_deg || 0}°) · Drag TV or ↻`;
    } else if (selectedId === "__curtain__") {
      const cs = audit.curtainSpec;
      const zLbl = { right: "Back-Right", left: "By Window", window_u: "Window U-Nook", straight: "Wall-to-Wall" }[cs.side] || cs.side;
      edLabel.textContent = `Curtain (${zLbl} · x=${cs.trackX}", y=${cs.frontY}") · Drag track/corner ✥ or relocate`;
    } else {
      const selItem = selectedId ? sc.furniture.find((i) => i.id === selectedId) : null;
      edLabel.textContent = selItem
        ? `${selItem.label} (${selItem.x}", ${selItem.y}") · Drag or Rotate 90°`
        : "Drag furniture, curtain track/corner ✥, or TV — 3D updates live";
    }
  }

  renderShowcaseFinishPopover();
  if (!skipInspector) {
    renderInspector({
      container: document.getElementById("inspector-body"),
      activeTab,
      state,
      audit,
      selectedId,
      rendersList,
      onStateMutate: (mOpts) => updateAll(mOpts),
      onOpenLightbox: (src) => openLightbox(src)
    });
  }
}

function syncTvSwingLabel() {
  const btn = document.getElementById("btn-tv-swing-3d");
  const lbl = document.getElementById("tv-swing-label");
  if (!btn || !lbl || !state) return;
  const ext = Math.max(6.5, state.tv.arm_extension_in ?? 6.5);
  if (ext <= 8) {
    lbl.textContent = `TV Folded (${ext}")`;
    btn.classList.remove("active");
  } else if (ext <= 17) {
    lbl.textContent = `TV Mid (${ext}")`;
    btn.classList.add("active");
  } else {
    lbl.textContent = `TV Out (${ext}")`;
    btn.classList.add("active");
  }
}

function renderShowcaseFinishPopover() {
  const body = document.getElementById("showcase-finish-body");
  if (!body || !state) return;
  const fin = ensureFinishes(state);

  const makeGroup = (title, cat, items) => `
    <div class="finish-popover-group">
      <div class="finish-popover-label">${title}</div>
      <div class="finish-pills">
        ${Object.entries(items).map(([k, v]) => `
          <button class="finish-pill ${fin[cat] === k ? "active" : ""}" data-pop-fin="${cat}:${k}">
            ${v.swatch ? `<span class="swatch-dot" style="background:${v.swatch};"></span>` : ""}
            <span>${v.name}</span>
          </button>
        `).join("")}
      </div>
    </div>
  `;

  body.innerHTML =
    makeGroup("Privacy Drapery", "curtains", FINISH_PALETTES.curtains) +
    makeGroup("Area Rug", "rug", FINISH_PALETTES.rugs) +
    makeGroup("Crib Wood", "crib", FINISH_PALETTES.crib) +
    makeGroup("TV Display", "tvMode", FINISH_PALETTES.tvMode);

  body.querySelectorAll("[data-pop-fin]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [cat, k] = btn.getAttribute("data-pop-fin").split(":");
      fin[cat] = k;
      updateAll();
    });
  });
}

function enterShowcaseMode(showWelcome = false) {
  const shell = document.getElementById("app-shell");
  shell.classList.add("showcase-mode");
  if (showWelcome) document.getElementById("welcome-card").classList.add("open");
  viewer3D?.setMode("walk");
  setTimeout(() => viewer3D?.resize(), 50);
}

function exitShowcaseMode() {
  const shell = document.getElementById("app-shell");
  shell.classList.remove("showcase-mode");
  document.getElementById("welcome-card").classList.remove("open");
  document.getElementById("showcase-finish-popover").classList.remove("open");
  setTimeout(() => viewer3D?.resize(), 50);
}

function wireShowcaseAndModals() {
  // Close bespoke modal on backdrop click or Escape
  document.getElementById("app-modal").addEventListener("click", (e) => {
    if (e.target.id === "app-modal") closeModal();
  });

  // Scenario Manager Modal (every create / rename / delete / import auto-saves immediately!)
  const openScMgr = () => openScenarioModal(state, {
    onCreate: (name) => {
      pushUndo();
      const cur = getActiveScenario(state);
      const newId = "custom_" + Date.now();
      const cloned = JSON.parse(JSON.stringify(cur));
      cloned.name = name;
      cloned.description = `Saved version created ${new Date().toLocaleDateString()}.`;
      state.scenarios[newId] = cloned;
      state.meta.active_scenario = newId;
      populateScenarioDropdown();
      scheduleAutoSave(true);
      updateAll({ skipSave: true });
      showToast(`Saved version "${name}"`);
    },
    onRename: (id, nextName) => {
      pushUndo();
      state.scenarios[id].name = nextName;
      populateScenarioDropdown();
      scheduleAutoSave(true);
      updateAll({ skipSave: true });
      showToast(`Renamed to "${nextName}"`);
    },
    onDelete: (id) => {
      pushUndo();
      const name = state.scenarios[id].name;
      delete state.scenarios[id];
      if (state.meta.active_scenario === id) {
        state.meta.active_scenario = Object.keys(state.scenarios)[0];
      }
      populateScenarioDropdown();
      scheduleAutoSave(true);
      updateAll({ skipSave: true });
      showToast(`Deleted "${name}"`);
    },
    onImport: (importedState) => {
      if (!importedState || !importedState.scenarios) {
        showToast("Invalid JSON backup file");
        return;
      }
      pushUndo();
      let importedCount = 0;
      for (const [sid, sc] of Object.entries(importedState.scenarios)) {
        state.scenarios[sid] = sc;
        importedCount++;
      }
      if (importedState.meta?.active_scenario && state.scenarios[importedState.meta.active_scenario]) {
        state.meta.active_scenario = importedState.meta.active_scenario;
      }
      if (importedState.finishes) state.finishes = importedState.finishes;
      populateScenarioDropdown();
      scheduleAutoSave(true);
      updateAll({ skipSave: true });
      showToast(`Imported & saved ${importedCount} layout versions`);
    },
    onSelect: (id) => selectScenario(id)
  });

  document.getElementById("btn-scenarios-modal").addEventListener("click", openScMgr);

  // Executive Comparison Matrix Modal
  const openCompare = () => openCompareMatrixModal(state, (id) => {
    selectScenario(id);
    showToast(`Loaded: ${state.scenarios[id].name}`);
  });
  document.getElementById("btn-compare-modal").addEventListener("click", openCompare);
  document.getElementById("health-strip").addEventListener("click", openCompare);
  document.getElementById("btn-showcase-compare").addEventListener("click", openCompare);
  document.getElementById("showcase-scenario-trigger")?.addEventListener("click", openCompare);

  // Family Share Modal
  document.getElementById("btn-share-modal").addEventListener("click", () => openShareModal(showToast));

  // Showcase Enter / Exit & Finishes Popover
  document.getElementById("btn-showcase-enter").addEventListener("click", () => {
    enterShowcaseMode(false);
    showToast("Family Showcase Mode — Press Story Tour or drag to look 360°");
  });
  document.getElementById("btn-showcase-exit").addEventListener("click", () => exitShowcaseMode());

  const finPop = document.getElementById("showcase-finish-popover");
  document.getElementById("btn-showcase-finishes").addEventListener("click", () => finPop.classList.toggle("open"));
  document.getElementById("btn-close-finish-pop").addEventListener("click", () => finPop.classList.remove("open"));

  // Welcome Card Actions
  document.getElementById("btn-welcome-tour").addEventListener("click", () => {
    document.getElementById("welcome-card").classList.remove("open");
    viewer3D?.startGuidedTour();
  });
  document.getElementById("btn-welcome-explore").addEventListener("click", () => {
    document.getElementById("welcome-card").classList.remove("open");
  });
  document.getElementById("btn-welcome-photos").addEventListener("click", () => {
    document.getElementById("welcome-card").classList.remove("open");
    openLookbook(0);
  });

  // Story Tour controls & interactive chapter jumper dots
  document.getElementById("btn-story-stop").addEventListener("click", () => viewer3D?.stopGuidedTour());
  document.getElementById("btn-showcase-tour-dock").addEventListener("click", () => {
    if (!viewer3D) return;
    if (viewer3D.tourActive) viewer3D.stopGuidedTour();
    else viewer3D.startGuidedTour();
  });
  document.querySelectorAll("[data-story-jump]").forEach((dot) => {
    dot.addEventListener("click", () => {
      viewer3D?.jumpToStoryChapter(Number(dot.getAttribute("data-story-jump")));
    });
  });

  // Lookbook Modal
  document.getElementById("btn-showcase-lookbook").addEventListener("click", () => openLookbook(0));
  document.getElementById("btn-lookbook-close").addEventListener("click", () => {
    document.getElementById("lookbook-modal").classList.remove("open");
  });
  document.getElementById("btn-lookbook-prev").addEventListener("click", () => {
    if (rendersList.length) openLookbook((lookbookIndex - 1 + rendersList.length) % rendersList.length);
  });
  document.getElementById("btn-lookbook-next").addEventListener("click", () => {
    if (rendersList.length) openLookbook((lookbookIndex + 1) % rendersList.length);
  });
}

function openLookbook(idx) {
  if (!rendersList.length) return;
  lookbookIndex = idx;
  const item = rendersList[idx];
  document.getElementById("lookbook-title").textContent = item.title || item.name;
  document.getElementById("lookbook-caption").textContent = item.caption || "";
  document.getElementById("lookbook-img").src = item.url;

  const thumbs = document.getElementById("lookbook-thumbs");
  thumbs.innerHTML = "";
  rendersList.forEach((r, i) => {
    const img = document.createElement("img");
    img.src = r.url;
    img.alt = r.title || r.name;
    if (i === idx) img.classList.add("active");
    img.addEventListener("click", () => openLookbook(i));
    thumbs.appendChild(img);
  });
  document.getElementById("lookbook-modal").classList.add("open");
}

function wireToolbar() {
  const shell = document.getElementById("app-shell");
  const viewports = document.getElementById("viewports");
  const stageWrap = document.querySelector(".stage-wrap");

  document.querySelectorAll("[data-view-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-view-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const mode = btn.getAttribute("data-view-mode");
      viewports.className = `viewports mode-${mode}`;
      stageWrap?.classList.toggle("hide-2d-bar", mode === "3d");
      shell.classList.toggle("full-3d-expand", mode === "3d");
      setTimeout(() => viewer3D?.resize(), 45);
    });
  });

  // 2D Zoom Controls
  document.getElementById("btn-2d-zoom-in")?.addEventListener("click", () => planner2D?.zoomIn());
  document.getElementById("btn-2d-zoom-out")?.addEventListener("click", () => planner2D?.zoomOut());
  document.getElementById("btn-2d-zoom-fit")?.addEventListener("click", () => planner2D?.resetView());

  // 2D Action Dock
  document.getElementById("btn-2d-rot")?.addEventListener("click", () => rotateSelectedFurniture());
  document.getElementById("btn-2d-flip-curtain")?.addEventListener("click", () => {
    pushUndo();
    const sc = getActiveScenario(state);
    const curAudit = auditLayout(state);
    const curSide = curAudit.curtainSpec.side;
    const nextSide = (curSide === "right" || curSide === "straight") ? "left" : "right";
    sc.curtain_side = nextSide;
    if (nextSide === "left") {
      sc.curtain_track_x = 56;
    } else {
      delete sc.curtain_track_x;
    }
    selectedId = "__curtain__";
    persistLocalQuietly();
    updateAll();
    showToast(nextSide === "left" ? "Curtains relocated to Left Window Wall" : "Curtains relocated to Right Wall");
  });

  const doUndo = () => {
    if (!undoStack.length) { showToast("Nothing to undo"); return; }
    state = JSON.parse(undoStack.pop());
    populateScenarioDropdown();
    persistLocalQuietly();
    updateAll();
    showToast("Undid last edit");
  };
  document.getElementById("btn-2d-undo")?.addEventListener("click", doUndo);

  document.getElementById("btn-2d-reset")?.addEventListener("click", () => {
    if (!initialStateSnapshot) return;
    pushUndo();
    const curSc = state.meta.active_scenario;
    const snap = JSON.parse(initialStateSnapshot);
    // Reset ONLY the active scenario so all custom saved versions stay 100% intact!
    if (snap.scenarios[curSc]) {
      state.scenarios[curSc] = snap.scenarios[curSc];
      if (snap.tv) state.tv = JSON.parse(JSON.stringify(snap.tv));
      if (snap.curtain) state.curtain = JSON.parse(JSON.stringify(snap.curtain));
    }
    selectedId = null;
    populateScenarioDropdown();
    scheduleAutoSave(true);
    updateAll({ skipSave: true });
    showToast("Reset active layout (saved versions preserved)");
  });

  // Fullscreen & Clean View (H / F / Cmd+Z)
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
    setTimeout(() => viewer3D?.resize(), 120);
  };
  const toggleCleanHud = () => {
    shell.classList.toggle("hud-hidden");
    setTimeout(() => viewer3D?.resize(), 45);
  };

  document.getElementById("btn-fullscreen-top")?.addEventListener("click", toggleFullscreen);
  document.getElementById("btn-studio-fullscreen")?.addEventListener("click", toggleFullscreen);
  document.getElementById("btn-hud-hide")?.addEventListener("click", toggleCleanHud);
  document.getElementById("btn-studio-hud-hide")?.addEventListener("click", toggleCleanHud);
  document.getElementById("btn-hud-restore")?.addEventListener("click", toggleCleanHud);

  document.addEventListener("fullscreenchange", () => setTimeout(() => viewer3D?.resize(), 80));
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); doUndo(); return; }
    const k = e.key.toLowerCase();
    if (k === "h") toggleCleanHud();
    if (k === "f") toggleFullscreen();
    if (k === "1" || k === "2" || k === "3") {
      const modes = { "1": "daytime", "2": "golden", "3": "evening" };
      const mode = modes[k];
      document.querySelectorAll("[data-light]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-light") === mode));
      viewer3D?.setLightingMode(mode);
      updateAll();
      showToast(`Lighting · ${mode === "daytime" ? "Daylight" : mode === "golden" ? "Golden Hour" : "Cozy Evening"}`);
    }
    if (k === "c" && state) {
      state.curtain.open_pct = state.curtain.open_pct > 40 ? 0 : 85;
      updateAll();
      showToast(state.curtain.open_pct === 0 ? "Privacy Curtains Closed" : "Privacy Curtains Open");
    }
    if (k === "r") {
      viewer3D?.setCameraPreset("north_star");
      showToast("Recentered Camera");
    }
    if (k === "v") {
      const order = ["1x", "0.7x", "0.5x"];
      const curBtn = document.querySelector("[data-lens].active");
      const cur = curBtn?.getAttribute("data-lens") || "1x";
      const next = order[(order.indexOf(cur) + 1) % order.length];
      setActiveLens(next);
    }
    if (k === "escape") {
      closeModal();
      document.getElementById("lookbook-modal").classList.remove("open");
      document.getElementById("lightbox").classList.remove("open");
      document.getElementById("showcase-finish-popover").classList.remove("open");
    }
  });

  document.querySelectorAll("[data-layer]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const key = chip.getAttribute("data-layer");
      const next = !chip.classList.contains("active");
      chip.classList.toggle("active", next);
      planner2D.setLayer(key, next);
      updateAll();
    });
  });
}

function wireTabs() {
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-tab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeTab = btn.getAttribute("data-tab");
      updateAll();
    });
  });
}

function setActiveLens(lens) {
  document.querySelectorAll("[data-lens]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-lens") === lens);
  });
  viewer3D?.setCameraLens(lens);
  const labels = { "0.5x": "0.5× Ultra-Wide (96° POV)", "0.7x": "0.7× Wide (78° POV)", "1x": "1× Standard (60° POV)" };
  showToast(`Camera Lens · ${labels[lens] || lens}`);
}

function wire3DOverlay() {
  const walkPad = document.getElementById("walk-pad");

  document.querySelectorAll("[data-lens]").forEach((btn) => {
    btn.addEventListener("click", () => setActiveLens(btn.getAttribute("data-lens")));
  });

  document.querySelectorAll("[data-nav-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-nav-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const m = btn.getAttribute("data-nav-mode");
      viewer3D?.setMode(m);
      walkPad.style.display = m === "walk" ? "grid" : "none";
      if (m === "orbit") planner2D?.updatePlayerMarker(null);
    });
  });

  document.querySelectorAll("[data-eye]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-eye]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      viewer3D?.setEyeHeight(Number(btn.getAttribute("data-eye")));
      showToast(`Eye level · ${btn.textContent}`);
    });
  });

  const babyBtn = document.getElementById("btn-baby-carry");
  babyBtn.addEventListener("click", () => {
    const next = !babyBtn.classList.contains("active");
    babyBtn.classList.toggle("active", next);
    viewer3D?.setCarryingBaby(next);
    showToast(next ? 'Carry Envelope ON (24" width alert)' : 'Standard Walk Envelope');
  });

  document.getElementById("btn-guided-tour").addEventListener("click", () => {
    if (!viewer3D) return;
    if (viewer3D.tourActive) {
      viewer3D.stopGuidedTour();
    } else {
      document.querySelectorAll("[data-nav-mode]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-nav-mode") === "walk"));
      walkPad.style.display = "grid";
      viewer3D.startGuidedTour();
    }
  });

  document.getElementById("btn-fps-lock").addEventListener("click", () => {
    viewer3D?.requestPointerLock();
    showToast("FPS Mouse Look active — WASD to walk, ESC to release");
  });

  let padTimer = null;
  const doPadStep = (action) => {
    if (!viewer3D) return;
    if (action === "fwd") viewer3D.stepDirection(7, 0);
    else if (action === "back") viewer3D.stepDirection(-7, 0);
    else if (action === "left") viewer3D.stepDirection(0, -6);
    else if (action === "right") viewer3D.stepDirection(0, 6);
    else if (action === "turnL") viewer3D.turnBy(0.14);
    else if (action === "turnR") viewer3D.turnBy(-0.14);
  };
  document.querySelectorAll("[data-walk-btn]").forEach((btn) => {
    const action = btn.getAttribute("data-walk-btn");
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      doPadStep(action);
      clearInterval(padTimer);
      padTimer = setInterval(() => doPadStep(action), 95);
    });
    const stop = () => clearInterval(padTimer);
    btn.addEventListener("pointerup", stop);
    btn.addEventListener("pointerleave", stop);
  });

  document.querySelectorAll("[data-cam]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cam = btn.getAttribute("data-cam");
      viewer3D?.setCameraPreset(cam);
      const isIso = cam === "isometric";
      document.querySelectorAll("[data-nav-mode]").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-nav-mode") === (isIso ? "orbit" : "walk"));
      });
      walkPad.style.display = isIso ? "none" : "grid";
      if (isIso) planner2D?.updatePlayerMarker(null);
    });
  });

  document.querySelectorAll("[data-light]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-light]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      viewer3D?.setLightingMode(btn.getAttribute("data-light"));
      updateAll();
    });
  });

  const cSlider = document.getElementById("curtain-slider-3d");
  cSlider.addEventListener("input", () => {
    state.curtain.open_pct = parseInt(cSlider.value, 10);
    updateAll({ skipInspector: true });
  });
  cSlider.addEventListener("change", () => {
    state.curtain.open_pct = parseInt(cSlider.value, 10);
    updateAll();
  });

  document.getElementById("btn-tv-swing-3d")?.addEventListener("click", () => {
    const ext = Math.max(6.5, state.tv.arm_extension_in ?? 6.5);
    if (ext <= 8) {
      state.tv.arm_extension_in = 15;
      state.tv.swivel_angle_deg = 28;
      showToast('Curved TV pulled mid-way (15" / 28°)');
    } else if (ext <= 17) {
      state.tv.arm_extension_in = 23;
      state.tv.swivel_angle_deg = 50;
      showToast('Curved TV swung toward sofa (23" / 50°)');
    } else {
      state.tv.arm_extension_in = 6.5;
      state.tv.swivel_angle_deg = 0;
      showToast('Curved TV folded to wall (6.5" center / ~8.3" curved edges)');
    }
    syncTvSwingLabel();
    updateAll();
  });

  const xrayBtn = document.getElementById("btn-xray-3d");
  xrayBtn.addEventListener("click", () => {
    const next = !xrayBtn.classList.contains("active");
    xrayBtn.classList.toggle("active", next);
    viewer3D?.setXray(next);
  });

  document.getElementById("btn-snap-3d").addEventListener("click", () => {
    if (!viewer3D) return;
    const a = document.createElement("a");
    a.href = viewer3D.exportSnapshotPNG();
    a.download = `oliver_nursery_3d_${state.meta.active_scenario}.png`;
    a.click();
    showToast("Saved 3D PNG snapshot");
  });
}

function wireTopActions() {
  document.getElementById("btn-save").addEventListener("click", async () => {
    const ok = await persistToDiskNow(false);
    if (isStaticHost && ok) {
      showToast("Saved in browser storage (persists across restarts; use Download for JSON backup)");
    }
  });

  document.getElementById("btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `oliver_nursery_state_${state.meta.active_scenario}.json`;
    a.click();
    showToast("Exported nursery_state.json");
  });
}

function wireLightbox() {
  const lb = document.getElementById("lightbox");
  lb.addEventListener("click", () => lb.classList.remove("open"));
}

function openLightbox(src) {
  const lb = document.getElementById("lightbox");
  document.getElementById("lightbox-img").src = src;
  lb.classList.add("open");
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

init();
