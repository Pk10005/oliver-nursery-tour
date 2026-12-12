/**
 * modals.js — Bespoke Frosted-Glass Enterprise In-App Modals
 * Replaces all native window.prompt / window.confirm calls with sleek
 * architectural modals:
 *  1. Scenario Manager (Create / Duplicate / Rename / Delete)
 *  2. Executive Layout Comparison Matrix (Side-by-side KPI table with 1-click Load & Walk)
 *  3. Family Share Modal (1-click copy links for Mom's Showcase Tour & Studio)
 */
import { ICONS } from "./icons.js";
import { compareAllScenarios, getActiveScenario } from "./geometry_engine.js";

export function openScenarioModal(state, callbacks) {
  const modal = document.getElementById("app-modal");
  const box = document.getElementById("app-modal-content");
  const scEntries = Object.entries(state.scenarios);
  const curId = state.meta.active_scenario;
  const cur = getActiveScenario(state);

  box.className = "modal-card";
  box.innerHTML = `
    <div class="modal-head">
      <div>
        <span class="modal-eyebrow">WORKSPACE SCENARIOS</span>
        <h3>Manage Layout Concepts</h3>
      </div>
      <button class="icon-btn" data-close-modal aria-label="Close">${ICONS.close}</button>
    </div>

    <div class="modal-body">
      <div class="modal-section-label">Save Current Layout as New Version (Auto-Saves Permanently)</div>
      <div class="inline-form">
        <input id="input-new-scenario" type="text" placeholder="e.g. Window Nursery v2" value="${escapeAttr(cur.name)} — Copy" />
        <button id="btn-do-create-sc" class="btn primary">${ICONS.plus} Save Version</button>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:18px; margin-bottom:7px;">
        <div class="modal-section-label" style="margin-bottom:0;">Saved Versions (${scEntries.length})</div>
        <label class="btn subtle small" style="cursor:pointer;">
          ${ICONS.download} Import JSON
          <input id="input-import-json" type="file" accept=".json,application/json" style="display:none;" />
        </label>
      </div>
      <div class="scenario-list">
        ${scEntries.map(([id, sc]) => `
          <div class="scenario-row ${id === curId ? "active" : ""}">
            <div class="scenario-row-info" data-pick-sc="${id}">
              <div class="scenario-row-name">${escapeHtml(sc.name)} ${id === curId ? '<span class="badge-dot">Active</span>' : ""}</div>
              <div class="scenario-row-desc">${escapeHtml(sc.description || "Custom saved layout")}</div>
            </div>
            <div class="scenario-row-actions">
              <button class="btn subtle small" data-rename-sc="${id}" title="Rename">${ICONS.edit}</button>
              <button class="btn subtle small danger-text" data-del-sc="${id}" title="Delete" ${scEntries.length <= 1 ? "disabled" : ""}>${ICONS.trash}</button>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;

  modal.classList.add("open");

  box.querySelector("[data-close-modal]").addEventListener("click", () => closeModal());
  box.querySelector("#btn-do-create-sc").addEventListener("click", () => {
    const val = box.querySelector("#input-new-scenario").value.trim();
    if (!val) return;
    callbacks.onCreate(val);
    openScenarioModal(state, callbacks);
  });

  box.querySelector("#input-import-json")?.addEventListener("change", (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        callbacks.onImport?.(parsed);
        openScenarioModal(state, callbacks);
      } catch {
        alert("Could not parse JSON file.");
      }
    };
    reader.readAsText(file);
  });

  box.querySelectorAll("[data-pick-sc]").forEach((el) => {
    el.addEventListener("click", () => {
      callbacks.onSelect(el.getAttribute("data-pick-sc"));
      closeModal();
    });
  });

  box.querySelectorAll("[data-rename-sc]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-rename-sc");
      const row = btn.closest(".scenario-row");
      const info = row.querySelector(".scenario-row-info");
      const currentName = state.scenarios[id].name;
      info.innerHTML = `
        <div class="inline-form compact" onclick="event.stopPropagation()">
          <input type="text" class="rename-inline-input" value="${escapeAttr(currentName)}" />
          <button class="btn primary small save-rename-btn">Save</button>
        </div>
      `;
      const inp = info.querySelector(".rename-inline-input");
      inp.focus();
      inp.select();
      const commit = () => {
        const next = inp.value.trim();
        if (next) callbacks.onRename(id, next);
        openScenarioModal(state, callbacks);
      };
      info.querySelector(".save-rename-btn").addEventListener("click", commit);
      inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") commit(); });
    });
  });

  box.querySelectorAll("[data-del-sc]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-del-sc");
      if (Object.keys(state.scenarios).length <= 1) return;
      if (btn.dataset.armed === "1") {
        callbacks.onDelete(id);
        openScenarioModal(state, callbacks);
      } else {
        btn.dataset.armed = "1";
        btn.textContent = "Confirm?";
        btn.classList.add("danger-fill");
      }
    });
  });
}

export function openCompareMatrixModal(state, onSelectScenario) {
  const modal = document.getElementById("app-modal");
  const box = document.getElementById("app-modal-content");
  const rows = compareAllScenarios(state);

  box.className = "modal-card wide";
  box.innerHTML = `
    <div class="modal-head">
      <div>
        <span class="modal-eyebrow">EXECUTIVE DECISION SCORECARD</span>
        <h3>Side-by-Side Layout Comparison</h3>
      </div>
      <button class="icon-btn" data-close-modal aria-label="Close">${ICONS.close}</button>
    </div>

    <div class="modal-body">
      <div class="matrix-wrap">
        <table class="matrix-table">
          <thead>
            <tr>
              <th>Layout Concept</th>
              <th>Entry Width</th>
              <th>Chaise Pinch</th>
              <th>KALLAX Storage</th>
              <th>Babyletto Inside</th>
              <th>Coffee Table</th>
              <th>Score</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const entryCls = r.entryDiag >= 30 ? "pass" : r.entryDiag >= 25 ? "tight" : "conflict";
              const chaiseText = r.chaiseOverlap <= 0 ? `Zero (+${Math.abs(r.chaiseOverlap).toFixed(1)}")` : `${r.chaiseOverlap.toFixed(1)}" overlap`;
              const chaiseCls = r.chaiseOverlap <= 0 ? "pass" : "conflict";
              return `
                <tr class="${r.active ? "active-row" : ""}">
                  <td>
                    <div class="matrix-name">${escapeHtml(r.name)}</div>
                    <div class="matrix-sub">${r.curtainSide === "left" ? "Left Window Nursery" : "Right Wall Nursery"}</div>
                  </td>
                  <td><span class="pill ${entryCls}">${r.entryDiag}"</span></td>
                  <td><span class="pill ${chaiseCls}">${chaiseText}</span></td>
                  <td>
                    <div style="font-weight:600; font-size:12px;">${r.kallaxLabel.split(" (")[0]}</div>
                    <div style="font-size:10.5px; color:var(--ink-muted);">${r.storagePct}% vol · ~$${r.estKallaxCost}</div>
                  </td>
                  <td><span class="pill ${r.babylettoInside ? "pass" : "neutral"}">${r.babylettoInside ? "Inside" : "Outside"}</span></td>
                  <td><span class="pill ${r.coffeeKept ? "pass" : "neutral"}">${r.coffeeKept ? "Kept" : "Stored"}</span></td>
                  <td style="white-space:nowrap;">
                    <span class="pill pass">${r.pass}</span>
                    <span class="pill tight">${r.tight}</span>
                    <span class="pill conflict">${r.conflict}</span>
                  </td>
                  <td>
                    <button class="btn ${r.active ? "subtle" : "primary"} small" data-load-sc="${r.id}">
                      ${r.active ? "Active" : "Walk in 3D"}
                    </button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  modal.classList.add("open");
  box.querySelector("[data-close-modal]").addEventListener("click", () => closeModal());
  box.querySelectorAll("[data-load-sc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      onSelectScenario(btn.getAttribute("data-load-sc"));
      closeModal();
    });
  });
}

export function openShareModal(onToast) {
  const modal = document.getElementById("app-modal");
  const box = document.getElementById("app-modal-content");
  const base = window.location.origin.includes("github.io")
    ? `${window.location.origin}${window.location.pathname}`
    : "https://pk10005.github.io/oliver-nursery-tour/studio/";
  const momUrl = `${base}?mode=tour`;
  const studioUrl = base;

  box.className = "modal-card";
  box.innerHTML = `
    <div class="modal-head">
      <div>
        <span class="modal-eyebrow">SHARE RESIDENCE PREVIEW</span>
        <h3>Send to Mom &amp; Family</h3>
      </div>
      <button class="icon-btn" data-close-modal aria-label="Close">${ICONS.close}</button>
    </div>

    <div class="modal-body">
      <div class="share-block">
        <div class="modal-section-label">Family Showcase Link (Recommended for Mom &amp; Wife)</div>
        <p class="share-desc">Opens directly to the full-screen Welcome Card, 5-Chapter Guided Story Tour, live finish swatches, and Real-Life Photo Lookbook. Works on iPhone, iPad, or desktop.</p>
        <div class="inline-form">
          <input type="text" readonly value="${escapeAttr(momUrl)}" id="share-mom-url" />
          <button class="btn primary" data-copy-target="#share-mom-url">${ICONS.copy} Copy</button>
        </div>
      </div>

      <div class="share-block" style="margin-top:16px;">
        <div class="modal-section-label">Full Designer 2D + 3D Studio Link</div>
        <p class="share-desc">Includes the interactive 2D CAD floor plan, clearance audit, field survey workbench, and KALLAX cubby designer.</p>
        <div class="inline-form">
          <input type="text" readonly value="${escapeAttr(studioUrl)}" id="share-studio-url" />
          <button class="btn" data-copy-target="#share-studio-url">${ICONS.copy} Copy</button>
        </div>
      </div>
    </div>
  `;

  modal.classList.add("open");
  box.querySelector("[data-close-modal]").addEventListener("click", () => closeModal());
  box.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const inp = box.querySelector(btn.getAttribute("data-copy-target"));
      try {
        await navigator.clipboard.writeText(inp.value);
        onToast("Link copied to clipboard");
      } catch {
        inp.select();
        document.execCommand("copy");
        onToast("Link copied");
      }
    });
  });
}

export function closeModal() {
  document.getElementById("app-modal")?.classList.remove("open");
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
function escapeAttr(str) {
  return escapeHtml(str);
}
