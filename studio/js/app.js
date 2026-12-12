/**
 * app.js
 * Main controller supporting BOTH local Python persistence (/api/state)
 * AND 100% static GitHub Pages hosting (../data/nursery_state.json + localStorage),
 * plus Full-Screen Family Showcase Mode (?mode=tour) and Photo Lookbook modal.
 */
import { auditLayout, getActiveScenario } from "./geometry_engine.js";
import { Planner2D } from "./planner_2d.js";
import { Viewer3D } from "./viewer_3d.js";
import { renderInspector } from "./panels.js";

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

function pushUndo() {
  if (!state) return;
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 30) undoStack.shift();
}

function rotateSelectedFurniture() {
  if (!state || !selectedId) {
    showToast("Click any furniture piece on the 2D plan first to rotate it!");
    return;
  }
  const sc = getActiveScenario(state);
  const item = sc.furniture.find((i) => i.id === selectedId);
  if (!item) return;
  pushUndo();

  const room = state.room;
  if (item.group === "sectional") {
    // Rotate the entire 2-piece West Elm Urban Sectional together as one rigid L-shape!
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
      // 90 deg clockwise in screen (x right, y down): (rx, ry) -> (-ry, rx)
      const newCx = cx - relY;
      const newCy = cy + relX;
      const oldW = p.size_x;
      p.size_x = p.size_y;
      p.size_y = oldW;
      p.x = Math.round((newCx - p.size_x / 2) * 4) / 4;
      p.y = Math.round((newCy - p.size_y / 2) * 4) / 4;
      p.rot_steps = ((p.rot_steps || 0) + 1) % 4;
    }
    // Clamp sectional bounding box cleanly inside apartment bounds
    const nMinX = Math.min(...pieces.map((p) => p.x));
    const nMinY = Math.min(...pieces.map((p) => p.y));
    const nMaxX = Math.max(...pieces.map((p) => p.x + p.size_x));
    const nMaxY = Math.max(...pieces.map((p) => p.y + p.size_y));
    let shiftX = 0;
    let shiftY = 0;
    if (nMinX < 0) shiftX = -nMinX;
    else if (nMaxX > room.back_wall_width) shiftX = room.back_wall_width - nMaxX;
    if (nMinY < 0) shiftY = -nMinY;
    else if (nMaxY > room.depth_to_cutoff + 24) shiftY = room.depth_to_cutoff + 24 - nMaxY;
    for (const p of pieces) {
      p.x = Math.round((p.x + shiftX) * 4) / 4;
      p.y = Math.round((p.y + shiftY) * 4) / 4;
    }
    showToast("Rotated full 106\" Urban Sectional 90°");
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

function persistLocalQuietly() {
  if (!state) return;
  try { localStorage.setItem("oliver_nursery_state_v1", JSON.stringify(state)); } catch {}
}

async function loadStateAndRenders() {
  // 1. Try local Python server API first; fall back cleanly to static JSON for GitHub Pages!
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("json")) {
      state = await res.json();
      isStaticHost = false;
    } else {
      throw new Error("static");
    }
  } catch {
    isStaticHost = true;
    const res = await fetch("../data/nursery_state.json", { cache: "no-store" });
    const fresh = await res.json();
    const savedLocal = localStorage.getItem("oliver_nursery_state_v1");
    if (savedLocal) {
      try {
        const parsed = JSON.parse(savedLocal);
        // Merge any newly published scenarios (like E-H AI layouts) into user's saved state without overriding their custom edits!
        for (const [sid, sc] of Object.entries(fresh.scenarios)) {
          if (!parsed.scenarios[sid]) parsed.scenarios[sid] = sc;
        }
        // Reset default TV arm extension to sleek flush if user had an old stuck 18" default
        if (parsed.tv && parsed.tv.arm_extension_in === 18) {
          parsed.tv.arm_extension_in = fresh.tv.arm_extension_in;
          parsed.tv.swivel_angle_deg = fresh.tv.swivel_angle_deg;
        }
        state = parsed;
      } catch {
        state = fresh;
      }
    } else {
      state = fresh;
    }
  }

  // 2. Load renders manifest (works identically locally AND on GitHub Pages!)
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
  await loadStateAndRenders();
  initialStateSnapshot = JSON.stringify(state);

  const scenarioSelect = document.getElementById("scenario-select");
  populateScenarioDropdown();
  scenarioSelect.addEventListener("change", () => {
    state.meta.active_scenario = scenarioSelect.value;
    selectedId = null;
    if (viewer3D) viewer3D.player.pinchAlert = null;
    document.getElementById("pinch-hud")?.classList.remove("show");
    persistLocalQuietly();
    updateAll();
  });

  // Scenario Manager: + New (Duplicate) / ✎ Rename / 🗑 Delete
  document.getElementById("btn-sc-new")?.addEventListener("click", () => {
    const cur = getActiveScenario(state);
    const name = window.prompt("Name for your new layout scenario:", `${cur.name} (Custom)`);
    if (!name || !name.trim()) return;
    pushUndo();
    const newId = "custom_" + Date.now();
    const cloned = JSON.parse(JSON.stringify(cur));
    cloned.name = name.trim();
    cloned.description = "Custom layout created in Studio.";
    state.scenarios[newId] = cloned;
    state.meta.active_scenario = newId;
    populateScenarioDropdown();
    persistLocalQuietly();
    updateAll();
    showToast(`Created scenario: ${cloned.name}`);
  });

  document.getElementById("btn-sc-rename")?.addEventListener("click", () => {
    const cur = getActiveScenario(state);
    const name = window.prompt("Rename current scenario:", cur.name);
    if (!name || !name.trim()) return;
    pushUndo();
    cur.name = name.trim();
    populateScenarioDropdown();
    persistLocalQuietly();
    updateAll();
    showToast(`Renamed to: ${cur.name}`);
  });

  document.getElementById("btn-sc-delete")?.addEventListener("click", () => {
    const keys = Object.keys(state.scenarios);
    if (keys.length <= 1) {
      showToast("Cannot delete the last remaining scenario");
      return;
    }
    const curId = state.meta.active_scenario;
    const curName = state.scenarios[curId].name;
    if (!window.confirm(`Delete scenario "${curName}"?`)) return;
    pushUndo();
    delete state.scenarios[curId];
    state.meta.active_scenario = Object.keys(state.scenarios)[0];
    selectedId = null;
    populateScenarioDropdown();
    persistLocalQuietly();
    updateAll();
    showToast(`Deleted "${curName}"`);
  });

  planner2D = new Planner2D(
    document.getElementById("planner-svg"),
    () => updateAll(),
    (id) => {
      selectedId = id;
      updateAll();
    }
  );
  // Save undo snapshot on pointerdown before drag mutates state
  document.getElementById("planner-svg").addEventListener("pointerdown", () => pushUndo(), true);

  const v3Container = document.getElementById("viewport-3d");
  const pinchHud = document.getElementById("pinch-hud");
  try {
    viewer3D = new Viewer3D(v3Container, (pose) => {
      planner2D?.updatePlayerMarker(pose);
      if (pose.pinchAlert) {
        pinchHud.textContent = `⚠ ${pose.pinchAlert}`;
        pinchHud.classList.add("show");
      } else {
        pinchHud.classList.remove("show");
      }
    });
  } catch (err) {
    v3Container.innerHTML = `<div style="padding:24px; color:#656059;">3D WebGL Preview unavailable (${err.message}). 2D CAD Planner remains fully active.</div>`;
  }

  wireToolbar();
  wireTabs();
  wire3DOverlay();
  wireShowcaseAndLookbook();
  wireTopActions();
  wireLightbox();

  updateAll();
  if (viewer3D) viewer3D.setCameraPreset("north_star", true);

  // Check URL ?mode=tour or ?mode=showcase for direct Family Showcase launch (e.g., Mom's link!)
  const params = new URLSearchParams(window.location.search);
  const urlMode = params.get("mode");
  if (urlMode === "tour" || urlMode === "showcase") {
    enterShowcaseMode(true);
  }
}

function updateAll() {
  if (!state) return;
  const audit = auditLayout(state);
  const sc = getActiveScenario(state);

  document.getElementById("pill-pass").textContent = `✓ ${audit.summary.pass} Pass`;
  document.getElementById("pill-tight").textContent = `⚠ ${audit.summary.tight} Tight`;
  document.getElementById("pill-conflict").textContent = `✕ ${audit.summary.conflict} Conflict`;

  const scLabel = document.getElementById("showcase-scenario-label");
  if (scLabel) scLabel.textContent = sc.name;

  const cSlider = document.getElementById("curtain-slider-3d");
  if (cSlider) cSlider.value = state.curtain.open_pct;
  window._syncTvSwingLabel?.();
  if (isStaticHost) persistLocalQuietly();

  planner2D.render(state, audit);
  if (viewer3D) viewer3D.renderState(state, audit);

  // Update On-Canvas 2D Furniture Editor Bar label
  const edLabel = document.getElementById("editor-2d-label");
  if (edLabel) {
    const selItem = selectedId ? sc.furniture.find((i) => i.id === selectedId) : null;
    edLabel.textContent = selItem
      ? `Selected: ${selItem.label} (${selItem.x}", ${selItem.y}") — Drag to move or click ↻ Rotate 90°`
      : "Drag any furniture piece or the ↕ Curtain bar — 3D updates live!";
  }

  renderInspector({
    container: document.getElementById("inspector-body"),
    activeTab,
    state,
    audit,
    selectedId,
    rendersList,
    onStateMutate: () => updateAll(),
    onSelectFurniture: (id) => {
      selectedId = id;
      updateAll();
    },
    onOpenLightbox: (src) => openLightbox(src)
  });
}

function enterShowcaseMode(showWelcome = false) {
  const shell = document.getElementById("app-shell");
  shell.classList.add("showcase-mode");
  if (showWelcome) {
    document.getElementById("welcome-card").classList.add("open");
  }
  viewer3D?.setMode("walk");
  setTimeout(() => viewer3D?.resize(), 40);
}

function exitShowcaseMode() {
  const shell = document.getElementById("app-shell");
  shell.classList.remove("showcase-mode");
  document.getElementById("welcome-card").classList.remove("open");
  setTimeout(() => viewer3D?.resize(), 40);
}

function wireShowcaseAndLookbook() {
  document.getElementById("btn-showcase-enter").addEventListener("click", () => {
    enterShowcaseMode(false);
    showToast("Family Showcase Mode — Press ▶ Tour or drag to look 360°");
  });
  document.getElementById("btn-showcase-exit").addEventListener("click", () => exitShowcaseMode());

  // Welcome card buttons
  document.getElementById("btn-welcome-tour").addEventListener("click", () => {
    document.getElementById("welcome-card").classList.remove("open");
    viewer3D?.startGuidedTour();
    document.getElementById("btn-showcase-tour-dock").textContent = "■ Stop";
  });
  document.getElementById("btn-welcome-explore").addEventListener("click", () => {
    document.getElementById("welcome-card").classList.remove("open");
  });
  document.getElementById("btn-welcome-photos").addEventListener("click", () => {
    document.getElementById("welcome-card").classList.remove("open");
    openLookbook(0);
  });

  // Showcase 1-tap Next Scenario cycler (cycles through ALL scenarios including your custom ones!)
  document.getElementById("btn-showcase-compare").addEventListener("click", () => {
    const keys = Object.keys(state.scenarios);
    const idx = keys.indexOf(state.meta.active_scenario);
    const next = keys[(idx + 1) % keys.length];
    state.meta.active_scenario = next;
    populateScenarioDropdown();
    updateAll();
    showToast(`Showing: ${state.scenarios[next].name}`);
  });

  // Showcase dock tour button
  const dockTour = document.getElementById("btn-showcase-tour-dock");
  dockTour.addEventListener("click", () => {
    if (!viewer3D) return;
    if (viewer3D.tourActive) {
      viewer3D.stopGuidedTour();
      dockTour.textContent = "▶ Tour";
    } else {
      viewer3D.startGuidedTour();
      dockTour.textContent = "■ Stop";
    }
  });

  // Photo Lookbook Modal
  document.getElementById("btn-showcase-lookbook").addEventListener("click", () => openLookbook(0));
  document.getElementById("btn-lookbook-close").addEventListener("click", () => {
    document.getElementById("lookbook-modal").classList.remove("open");
  });
  document.getElementById("btn-lookbook-prev").addEventListener("click", () => {
    if (!rendersList.length) return;
    openLookbook((lookbookIndex - 1 + rendersList.length) % rendersList.length);
  });
  document.getElementById("btn-lookbook-next").addEventListener("click", () => {
    if (!rendersList.length) return;
    openLookbook((lookbookIndex + 1) % rendersList.length);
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
      setTimeout(() => viewer3D?.resize(), 40);
    });
  });

  // Native Fullscreen + Clean View (Hide HUD) toggles + Keyboard shortcuts (F = Fullscreen, H = Hide HUD)
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
    setTimeout(() => viewer3D?.resize(), 120);
  };
  const toggleCleanHud = () => {
    shell.classList.toggle("hud-hidden");
    setTimeout(() => viewer3D?.resize(), 40);
  };

  document.getElementById("btn-fullscreen-top")?.addEventListener("click", toggleFullscreen);
  document.getElementById("btn-studio-fullscreen")?.addEventListener("click", toggleFullscreen);
  document.getElementById("btn-hud-hide")?.addEventListener("click", toggleCleanHud);
  document.getElementById("btn-studio-hud-hide")?.addEventListener("click", toggleCleanHud);
  document.getElementById("btn-hud-restore")?.addEventListener("click", toggleCleanHud);

  document.getElementById("btn-2d-rot")?.addEventListener("click", () => rotateSelectedFurniture());
  document.getElementById("btn-2d-flip-curtain")?.addEventListener("click", () => {
    pushUndo();
    const sc = getActiveScenario(state);
    const nextSide = (sc.curtain_side || "right") === "right" ? "left" : "right";
    sc.curtain_side = nextSide;
    sc.curtain_track_x = nextSide === "left" ? 54 : 93.875;
    persistLocalQuietly();
    updateAll();
    showToast(nextSide === "left" ? "Flipped curtains to Left (Window) Wall!" : "Flipped curtains to Right Wall!");
  });
  document.getElementById("btn-2d-undo")?.addEventListener("click", () => {
    if (!undoStack.length) {
      showToast("Nothing to undo yet");
      return;
    }
    state = JSON.parse(undoStack.pop());
    populateScenarioDropdown();
    persistLocalQuietly();
    updateAll();
    showToast("Undid last change");
  });
  document.getElementById("btn-2d-reset")?.addEventListener("click", () => {
    if (!initialStateSnapshot) return;
    pushUndo();
    const curSc = state.meta.active_scenario;
    state = JSON.parse(initialStateSnapshot);
    if (state.scenarios[curSc]) state.meta.active_scenario = curSc;
    selectedId = null;
    populateScenarioDropdown();
    persistLocalQuietly();
    updateAll();
    showToast("Reset layout to defaults");
  });

  document.addEventListener("fullscreenchange", () => setTimeout(() => viewer3D?.resize(), 80));
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "h") toggleCleanHud();
    if (k === "f") toggleFullscreen();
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

function wire3DOverlay() {
  const walkPad = document.getElementById("walk-pad");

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
      showToast(`Eye height set to ${btn.textContent} (${btn.getAttribute("data-eye")}")`);
    });
  });

  const babyBtn = document.getElementById("btn-baby-carry");
  babyBtn.addEventListener("click", () => {
    const next = !babyBtn.classList.contains("active");
    babyBtn.classList.toggle("active", next);
    viewer3D?.setCarryingBaby(next);
    showToast(next ? 'Carrying Baby Mode ON (24" body envelope)' : 'Standard Adult Mode (17" body envelope)');
  });

  const tourBtn = document.getElementById("btn-guided-tour");
  tourBtn.addEventListener("click", () => {
    if (!viewer3D) return;
    if (viewer3D.tourActive) {
      viewer3D.stopGuidedTour();
      tourBtn.textContent = "▶ Guided Tour";
    } else {
      document.querySelectorAll("[data-nav-mode]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-nav-mode") === "walk"));
      walkPad.style.display = "grid";
      viewer3D.startGuidedTour();
      tourBtn.textContent = "■ Stop Tour";
      showToast("Walking from Kitchen → Entry → Crib → Living Room");
    }
  });

  document.getElementById("btn-fps-lock").addEventListener("click", () => {
    viewer3D?.requestPointerLock();
    showToast("FPS Mouse Look active — WASD to walk, ESC to release cursor");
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
      tourBtn.textContent = "▶ Guided Tour";
      document.getElementById("btn-showcase-tour-dock").textContent = "▶ Tour";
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
    updateAll();
  });

  const tvSwingBtn = document.getElementById("btn-tv-swing-3d");
  const syncTvSwingLabel = () => {
    if (!tvSwingBtn || !state) return;
    const ext = state.tv.arm_extension_in ?? 5;
    if (ext <= 7) {
      tvSwingBtn.textContent = `TV: Flush (${ext}")`;
      tvSwingBtn.classList.remove("active");
    } else if (ext <= 17) {
      tvSwingBtn.textContent = `TV: Mid (${ext}")`;
      tvSwingBtn.classList.add("active");
    } else {
      tvSwingBtn.textContent = `TV: Out (${ext}")`;
      tvSwingBtn.classList.add("active");
    }
  };
  tvSwingBtn?.addEventListener("click", () => {
    const ext = state.tv.arm_extension_in ?? 5;
    if (ext <= 7) {
      state.tv.arm_extension_in = 14;
      state.tv.swivel_angle_deg = 28;
      showToast('TV pulled mid-way out (14" arm / 28° swivel)');
    } else if (ext <= 17) {
      state.tv.arm_extension_in = 24;
      state.tv.swivel_angle_deg = 52;
      showToast('TV swung full out toward sofa (24" arm / 52° swivel)');
    } else {
      state.tv.arm_extension_in = 4;
      state.tv.swivel_angle_deg = 0;
      showToast('TV tucked completely flush to back wall (4" / 0°)');
    }
    syncTvSwingLabel();
    updateAll();
  });
  window._syncTvSwingLabel = syncTvSwingLabel;

  const xrayBtn = document.getElementById("btn-xray-3d");
  xrayBtn.addEventListener("click", () => {
    const next = !xrayBtn.classList.contains("active");
    xrayBtn.classList.toggle("active", next);
    viewer3D?.setXray(next);
  });

  document.getElementById("btn-snap-3d").addEventListener("click", () => {
    if (!viewer3D) return;
    const dataUrl = viewer3D.exportSnapshotPNG();
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `oliver_nursery_3d_${state.meta.active_scenario}.png`;
    a.click();
    showToast("Saved 3D perspective PNG snapshot");
  });
}

function wireTopActions() {
  document.getElementById("btn-save").addEventListener("click", async () => {
    state.meta.updated_at = new Date().toISOString().slice(0, 10);
    localStorage.setItem("oliver_nursery_state_v1", JSON.stringify(state));
    if (isStaticHost) {
      showToast("Saved to browser storage (use Export for JSON backup)");
      return;
    }
    try {
      const res = await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state)
      });
      const out = await res.json();
      showToast(out.ok ? "Saved layout & survey to data/nursery_state.json" : `Save error: ${out.error}`);
    } catch {
      showToast("Saved locally in browser storage");
    }
  });

  document.getElementById("btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `oliver_nursery_state_${state.meta.active_scenario}.json`;
    a.click();
    showToast("Exported nursery_state.json backup");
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
