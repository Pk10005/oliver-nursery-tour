/**
 * planner_2d.js — Enterprise Architectural 2D CAD Blueprint Editor
 * Features:
 *  - Rigid L-sectional drag clamping (never tears the 2-piece sofa apart!)
 *  - Figma-style Magnetic Smart-Snap Alignment Guides (snaps cleanly to walls & adjacent edges)
 *  - Interactive Zoom (+ / - / Fit)
 *  - Free-form Left/Right Curtain L-Track with draggable X & Y handles
 *  - Multi-Wall Articulating TV (Back / Right / Left wall) draggable along wall & pull-out
 *  - Rotation-aware architectural furniture symbols & drawer face indicators
 *  - Live First-Person Player position & field-of-view minimap cone
 */
import { getActiveScenario, getFurnitureMap, getDrawerRect } from "./geometry_engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export class Planner2D {
  constructor(svgEl, onChange, onSelect) {
    this.svg = svgEl;
    this.onChange = onChange;
    this.onSelect = onSelect;
    this.selectedId = null;
    this.dragState = null;
    this.snapInches = 0.5;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.playerPose = null;
    this.snapGuides = []; // live magnetic guides shown while dragging
    this.layers = {
      clearances: true,
      drawers: true,
      safeSleep: true,
      tvCone: true,
      sprinklers: true,
      tapeGrid: false
    };
    this._bindEvents();
  }

  setLayer(key, val) {
    this.layers[key] = val;
  }

  zoomIn() {
    this.zoom = Math.min(2.2, round2(this.zoom * 1.2));
    this._applyViewBox();
  }

  zoomOut() {
    this.zoom = Math.max(0.75, round2(this.zoom / 1.2));
    this._applyViewBox();
  }

  resetView() {
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this._applyViewBox();
  }

  updatePlayerMarker(pose) {
    this.playerPose = pose;
    const existing = this.svg.querySelector("#player-minimap-marker");
    if (existing) existing.remove();
    if (!pose || pose.mode !== "walk") return;

    const g = el("g", { id: "player-minimap-marker", style: "pointer-events:none;" });
    const dirX = -Math.sin(pose.yaw);
    const dirY = -Math.cos(pose.yaw);
    const coneLen = 30;
    const halfFov = 0.52;
    const lx = pose.x + (-Math.sin(pose.yaw + halfFov)) * coneLen;
    const ly = pose.y + (-Math.cos(pose.yaw + halfFov)) * coneLen;
    const rx = pose.x + (-Math.sin(pose.yaw - halfFov)) * coneLen;
    const ry = pose.y + (-Math.cos(pose.yaw - halfFov)) * coneLen;

    g.appendChild(el("polygon", {
      points: `${pose.x},${pose.y} ${lx},${ly} ${rx},${ry}`,
      fill: "#9a6b46",
      "fill-opacity": "0.22",
      stroke: "#9a6b46",
      "stroke-width": 0.55
    }));
    g.appendChild(el("circle", {
      cx: pose.x, cy: pose.y, r: 4.2,
      fill: "#181614",
      stroke: "#ffffff",
      "stroke-width": 1.35
    }));
    g.appendChild(el("line", {
      x1: pose.x, y1: pose.y,
      x2: pose.x + dirX * 8.5, y2: pose.y + dirY * 8.5,
      stroke: "#ffffff",
      "stroke-width": 1.4,
      "stroke-linecap": "round"
    }));
    this.svg.appendChild(g);
  }

  _bindEvents() {
    this.svg.addEventListener("pointerdown", (e) => this._onPointerDown(e));
    window.addEventListener("pointermove", (e) => this._onPointerMove(e));
    window.addEventListener("pointerup", (e) => this._onPointerUp(e));
  }

  _clientToRoom(clientX, clientY) {
    const pt = this.svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const local = pt.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  }

  _onPointerDown(e) {
    // 1. Draggable curtain handles (entire vertical leg, horizontal leg, top U-leg, corner XY, and 1-click relocate pill!)
    const curtainFlip = e.target.closest("[data-curtain-flip-2d]");
    if (curtainFlip && this._state) {
      const sc = getActiveScenario(this._state);
      const curSide = this._lastCurtainSpec?.side || "right";
      const nextSide = (curSide === "right" || curSide === "straight") ? "left" : "right";
      sc.curtain_side = nextSide;
      if (nextSide === "left") {
        sc.curtain_track_x = 56;
      } else {
        delete sc.curtain_track_x;
      }
      this.selectedId = "__curtain__";
      this.onSelect("__curtain__");
      this.onChange();
      e.preventDefault();
      return;
    }

    const curtainHandle = e.target.closest("[data-curtain-handle]");
    if (curtainHandle && this._state) {
      const axis = curtainHandle.getAttribute("data-curtain-handle");
      const pt = this._clientToRoom(e.clientX, e.clientY);
      const sc = getActiveScenario(this._state);
      this.selectedId = "__curtain__";
      this.onSelect("__curtain__");
      this.dragState = {
        type: axis === "track_x" ? "curtain_x" : axis === "corner_xy" ? "curtain_xy" : axis === "back_y" ? "curtain_back_y" : "curtain_y",
        startPt: pt,
        origTrackX: this._lastCurtainSpec?.trackX ?? 93.875,
        origBackY: this._lastCurtainSpec?.backY ?? 16,
        origFrontY: sc.curtain_front_y ?? this._state.curtain.front_return_y ?? 110
      };
      try { this.svg.setPointerCapture?.(e.pointerId); } catch {}
      e.preventDefault();
      return;
    }

    // 2. Draggable multi-wall TV swivel knob (spin TV left/right directly on 2D plan!)
    const tvSwivel = e.target.closest("[data-tv-swivel]");
    if (tvSwivel && this._state) {
      const pt = this._clientToRoom(e.clientX, e.clientY);
      this.selectedId = "__tv__";
      this.onSelect("__tv__");
      this.dragState = {
        type: "tv_swivel_2d",
        startPt: pt,
        origSwivel: this._state.tv.swivel_angle_deg || 0,
        wall: this._state.tv.wall || "back"
      };
      try { this.svg.setPointerCapture?.(e.pointerId); } catch {}
      e.preventDefault();
      return;
    }

    // 2b. Draggable multi-wall TV handle (slide along wall & pull out/in)
    const tvHandle = e.target.closest("[data-tv-handle]");
    if (tvHandle && this._state) {
      const pt = this._clientToRoom(e.clientX, e.clientY);
      this.selectedId = "__tv__";
      this.onSelect("__tv__");
      this.dragState = {
        type: "tv_2d",
        startPt: pt,
        origX: this._state.tv.x_center,
        origExt: this._state.tv.arm_extension_in ?? 5,
        wall: this._state.tv.wall || "back"
      };
      try { this.svg.setPointerCapture?.(e.pointerId); } catch {}
      e.preventDefault();
      return;
    }

    // 3. Draggable furniture piece
    const target = e.target.closest("[data-furniture-id]");
    if (!target) {
      if (this.selectedId) {
        this.selectedId = null;
        this.onSelect(null);
      }
      return;
    }
    const id = target.getAttribute("data-furniture-id");
    this.selectedId = id;
    this.onSelect(id);

    const scenario = getActiveScenario(this._state);
    const item = scenario.furniture.find((i) => i.id === id);
    if (!item || item.locked) return;

    const pt = this._clientToRoom(e.clientX, e.clientY);
    const groupItems = item.group === "sectional"
      ? scenario.furniture.filter((i) => i.group === "sectional")
      : [item];

    this.dragState = {
      type: "furniture",
      startPt: pt,
      items: groupItems.map((gi) => ({ ref: gi, origX: gi.x, origY: gi.y }))
    };
    try { this.svg.setPointerCapture?.(e.pointerId); } catch {}
    e.preventDefault();
  }

  _onPointerMove(e) {
    if (!this.dragState || !this._state) return;
    const pt = this._clientToRoom(e.clientX, e.clientY);
    const room = this._state.room;

    if (this.dragState.type === "tv_swivel_2d") {
      const rawDx = pt.x - this.dragState.startPt.x;
      const rawDy = pt.y - this.dragState.startPt.y;
      const delta = this.dragState.wall === "back" ? -rawDx * 2.2 : rawDy * 2.2;
      const nextSwivel = Math.max(-65, Math.min(75, Math.round(this.dragState.origSwivel + delta)));
      if (this._state.tv.swivel_angle_deg !== nextSwivel) {
        this._state.tv.swivel_angle_deg = nextSwivel;
        this.onChange({ skipInspector: true });
      }
      return;
    }

    if (this.dragState.type === "tv_2d") {
      const rawDx = pt.x - this.dragState.startPt.x;
      const rawDy = pt.y - this.dragState.startPt.y;
      const halfW = (this._state.tv.width || 48) / 2;
      let nextPos = this.dragState.origX;
      let nextExt = this.dragState.origExt;

      if (this.dragState.wall === "back") {
        nextPos = Math.max(halfW + 1, Math.min(room.back_wall_width - halfW - 1, Math.round((this.dragState.origX + rawDx) / 0.5) * 0.5));
        nextExt = Math.max(6.5, Math.min(28, Math.round((this.dragState.origExt + rawDy) / 0.5) * 0.5));
      } else if (this.dragState.wall === "right") {
        nextPos = Math.max(halfW + 1, Math.min(room.depth_to_cutoff - halfW - 1, Math.round((this.dragState.origX + rawDy) / 0.5) * 0.5));
        nextExt = Math.max(6.5, Math.min(28, Math.round((this.dragState.origExt - rawDx) / 0.5) * 0.5));
      } else {
        nextPos = Math.max(halfW + 1, Math.min(room.depth_to_cutoff - halfW - 1, Math.round((this.dragState.origX + rawDy) / 0.5) * 0.5));
        nextExt = Math.max(6.5, Math.min(28, Math.round((this.dragState.origExt + rawDx) / 0.5) * 0.5));
      }
      if (this._state.tv.x_center !== nextPos || this._state.tv.arm_extension_in !== nextExt) {
        this._state.tv.x_center = nextPos;
        this._state.tv.arm_extension_in = nextExt;
        const sc = getActiveScenario(this._state);
        if (sc) sc.tv_x_center = nextPos;
        this.onChange({ skipInspector: true });
      }
      return;
    }

    if (this.dragState.type === "curtain_x") {
      const rawDx = pt.x - this.dragState.startPt.x;
      const nextX = Math.max(12, Math.min(room.back_wall_width - 12, Math.round((this.dragState.origTrackX + rawDx) / 0.5) * 0.5));
      const sc = getActiveScenario(this._state);
      if (sc.curtain_track_x !== nextX) {
        sc.curtain_track_x = nextX;
        this.onChange({ skipInspector: true });
      }
      return;
    }

    if (this.dragState.type === "curtain_y") {
      const rawDy = pt.y - this.dragState.startPt.y;
      const nextY = Math.max(28, Math.min(room.depth_to_cutoff + 20, Math.round((this.dragState.origFrontY + rawDy) / 0.5) * 0.5));
      const sc = getActiveScenario(this._state);
      if (sc.curtain_front_y !== nextY) {
        sc.curtain_front_y = nextY;
        this._state.curtain.front_return_y = nextY;
        this.onChange({ skipInspector: true });
      }
      return;
    }

    if (this.dragState.type === "curtain_back_y") {
      const rawDy = pt.y - this.dragState.startPt.y;
      const sc = getActiveScenario(this._state);
      const curFront = sc.curtain_front_y ?? this._state.curtain.front_return_y ?? 100;
      const nextBackY = Math.max(0, Math.min(curFront - 24, Math.round((this.dragState.origBackY + rawDy) / 0.5) * 0.5));
      if (sc.curtain_back_y !== nextBackY) {
        sc.curtain_back_y = nextBackY;
        this.onChange({ skipInspector: true });
      }
      return;
    }

    if (this.dragState.type === "curtain_xy") {
      const rawDx = pt.x - this.dragState.startPt.x;
      const rawDy = pt.y - this.dragState.startPt.y;
      const nextX = Math.max(12, Math.min(room.back_wall_width - 12, Math.round((this.dragState.origTrackX + rawDx) / 0.5) * 0.5));
      const nextY = Math.max(28, Math.min(room.depth_to_cutoff + 20, Math.round((this.dragState.origFrontY + rawDy) / 0.5) * 0.5));
      const sc = getActiveScenario(this._state);
      if (sc.curtain_track_x !== nextX || sc.curtain_front_y !== nextY) {
        sc.curtain_track_x = nextX;
        sc.curtain_front_y = nextY;
        this._state.curtain.front_return_y = nextY;
        this.onChange({ skipInspector: true });
      }
      return;
    }

    // Rigid Group Clamping + Magnetic Smart-Snap Guides
    const rawDx = pt.x - this.dragState.startPt.x;
    const rawDy = pt.y - this.dragState.startPt.y;
    let dx = Math.round(rawDx / this.snapInches) * this.snapInches;
    let dy = Math.round(rawDy / this.snapInches) * this.snapInches;

    const minOrigX = Math.min(...this.dragState.items.map((e) => e.origX));
    const maxOrigX = Math.max(...this.dragState.items.map((e) => e.origX + e.ref.size_x));
    const minOrigY = Math.min(...this.dragState.items.map((e) => e.origY));
    const maxOrigY = Math.max(...this.dragState.items.map((e) => e.origY + e.ref.size_y));

    dx = Math.max(-minOrigX, Math.min(room.back_wall_width - maxOrigX, dx));
    dy = Math.max(-minOrigY, Math.min((room.depth_to_cutoff + 30) - maxOrigY, dy));

    // Magnetic Smart-Snap to Room Walls & Other Furniture Edges (within 1.75")
    const snapThresh = 1.75;
    const guides = [];
    const sc = getActiveScenario(this._state);
    const draggedIds = new Set(this.dragState.items.map((e) => e.ref.id));
    const targetXs = [0, room.beam_inward_projection, room.back_wall_width];
    const targetYs = [0, room.depth_to_cutoff];

    for (const other of sc.furniture) {
      if (!other.visible || draggedIds.has(other.id)) continue;
      targetXs.push(other.x, other.x + other.size_x);
      targetYs.push(other.y, other.y + other.size_y);
    }

    const curMinX = minOrigX + dx;
    const curMaxX = maxOrigX + dx;
    for (const tx of targetXs) {
      if (Math.abs(curMinX - tx) < snapThresh) {
        dx = tx - minOrigX;
        guides.push({ axis: "x", val: tx });
        break;
      }
      if (Math.abs(curMaxX - tx) < snapThresh) {
        dx = tx - maxOrigX;
        guides.push({ axis: "x", val: tx });
        break;
      }
    }

    const curMinY = minOrigY + dy;
    const curMaxY = maxOrigY + dy;
    for (const ty of targetYs) {
      if (Math.abs(curMinY - ty) < snapThresh) {
        dy = ty - minOrigY;
        guides.push({ axis: "y", val: ty });
        break;
      }
      if (Math.abs(curMaxY - ty) < snapThresh) {
        dy = ty - maxOrigY;
        guides.push({ axis: "y", val: ty });
        break;
      }
    }

    this.snapGuides = guides;
    let moved = false;
    for (const entry of this.dragState.items) {
      const nextX = round2(entry.origX + dx);
      const nextY = round2(entry.origY + dy);
      if (entry.ref.x !== nextX || entry.ref.y !== nextY) {
        entry.ref.x = nextX;
        entry.ref.y = nextY;
        moved = true;
      }
    }
    if (moved) this.onChange();
  }

  _onPointerUp(e) {
    const wasDragging = !!this.dragState;
    const hadGuides = this.snapGuides.length > 0;
    this.dragState = null;
    this.snapGuides = [];
    if (e?.pointerId !== undefined) {
      try { this.svg.releasePointerCapture?.(e.pointerId); } catch {}
    }
    if (wasDragging) {
      this.onChange();
    } else if (hadGuides && this._state && this._lastAudit) {
      this.render(this._state, this._lastAudit);
    }
  }

  _applyViewBox() {
    if (!this._baseBox) return;
    const { x, y, w, h } = this._baseBox;
    const zw = w / this.zoom;
    const zh = h / this.zoom;
    const zx = x + (w - zw) / 2 + this.panX;
    const zy = y + (h - zh) / 2 + this.panY;
    this.svg.setAttribute("viewBox", `${zx} ${zy} ${zw} ${zh}`);
  }

  render(state, audit) {
    this._state = state;
    this._lastAudit = audit;
    const room = state.room;
    const scenario = getActiveScenario(state);
    const f = getFurnitureMap(scenario);
    const cs = audit.curtainSpec;
    this._lastCurtainSpec = cs;

    const padL = 24;
    const padT = 22;
    const padR = 36;
    const padB = 34;
    this._baseBox = {
      x: -padL,
      y: -padT,
      w: room.back_wall_width + padL + padR,
      h: room.depth_to_cutoff + 36 + padT + padB
    };
    this._applyViewBox();
    this.svg.innerHTML = "";

    const defs = el("defs");
    defs.innerHTML = `
      <pattern id="beamHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill="#3b3733"/>
        <line x1="0" y1="0" x2="0" y2="5" stroke="#59534c" stroke-width="1.6"/>
      </pattern>
      <pattern id="drawerHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <line x1="0" y1="0" x2="0" y2="5" stroke="#b8843f" stroke-width="0.9" stroke-opacity="0.4"/>
      </pattern>
      <pattern id="floorGrid" width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M 12 0 L 0 0 0 12" fill="none" stroke="#e4ddd2" stroke-width="0.32"/>
      </pattern>
      <marker id="arr-pass" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse">
        <path d="M 1 1 L 7 4 L 1 7 z" fill="#466e56"/>
      </marker>
      <marker id="arr-tight" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse">
        <path d="M 1 1 L 7 4 L 1 7 z" fill="#b36d12"/>
      </marker>
      <marker id="arr-conflict" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse">
        <path d="M 1 1 L 7 4 L 1 7 z" fill="#b43228"/>
      </marker>
    `;
    this.svg.appendChild(defs);

    // 1. Floor Zones
    this.svg.appendChild(rect(0, 0, room.back_wall_width, room.depth_to_cutoff, { fill: "#f4ede1" }));
    this.svg.appendChild(rect(0, room.depth_to_cutoff, room.back_wall_width, 32, { fill: "#ece6dc" }));
    this.svg.appendChild(rect(0, 0, room.back_wall_width, room.depth_to_cutoff + 32, { fill: "url(#floorGrid)" }));

    if (cs.side === "straight") {
      this.svg.appendChild(rect(0, 0, room.back_wall_width, cs.frontY, { fill: "#d8e5dc", "fill-opacity": "0.55" }));
    } else if (cs.side === "window_u") {
      this.svg.appendChild(rect(0, cs.backY, cs.trackX, cs.frontY - cs.backY, { fill: "#d8e5dc", "fill-opacity": "0.7" }));
    } else {
      const nZoneX = cs.side === "left" ? 0 : cs.trackX;
      const nZoneW = cs.side === "left" ? cs.trackX : room.back_wall_width - cs.trackX;
      this.svg.appendChild(rect(nZoneX, 0, nZoneW, cs.frontY, { fill: "#d8e5dc", "fill-opacity": "0.7" }));
    }

    this.svg.appendChild(txt(34, room.depth_to_cutoff + 28, "KITCHEN / DINING BOUNDARY (MAX +6\" INTRUSION)", {
      fill: "#857d73", "font-size": 3.1, "font-weight": 700, "letter-spacing": 0.45
    }));

    // 2. Overhead Soffit (only shown if room actually has a ceiling drop)
    if ((room.soffit_drop || 0) > 0.5) {
      this.svg.appendChild(rect(0, room.soffit_y_start, room.back_wall_width, room.soffit_y_end - room.soffit_y_start, {
        fill: "none", stroke: "#a8a095", "stroke-width": 0.45, "stroke-dasharray": "2.2 2"
      }));
    }

    // 3. Safe-Sleep Reach Buffer
    if (this.layers.safeSleep && f.crib && f.crib.visible) {
      const c = f.crib;
      const sx = Math.max(0, c.x - 24);
      const sy = Math.max(0, c.y - 24);
      const sw = Math.min(room.back_wall_width, c.x + c.size_x + 24) - sx;
      const sh = Math.min(room.depth_to_cutoff, c.y + c.size_y + 24) - sy;
      this.svg.appendChild(rect(sx, sy, sw, sh, {
        fill: "#4a6e58", "fill-opacity": "0.08", stroke: "#4a6e58",
        "stroke-width": 0.55, "stroke-dasharray": "2 1.8", rx: 2
      }));
    }

    // 4. Multi-Wall TV Viewing Cone
    const tv = state.tv;
    const tvWall = tv.wall || "back";
    const armExt = Math.max(3, tv.arm_extension_in ?? 5);
    const swivelDeg = tv.swivel_angle_deg || 0;
    let tvPivotX = tv.x_center;
    let tvPivotY = armExt;
    let baseDir = Math.PI / 2;
    if (tvWall === "right") {
      tvPivotX = room.back_wall_width - armExt;
      tvPivotY = tv.x_center;
      baseDir = Math.PI;
    } else if (tvWall === "left") {
      tvPivotX = armExt;
      tvPivotY = tv.x_center;
      baseDir = 0;
    }
    if (this.layers.tvCone) {
      const rad = (swivelDeg * Math.PI) / 180;
      const len = 82;
      const aL = baseDir + rad + 0.28;
      const aR = baseDir + rad - 0.28;
      this.svg.appendChild(el("polygon", {
        points: `${tvPivotX},${tvPivotY} ${tvPivotX + Math.cos(aL) * len},${tvPivotY + Math.sin(aL) * len} ${tvPivotX + Math.cos(aR) * len},${tvPivotY + Math.sin(aR) * len}`,
        fill: "#3a6ea5", "fill-opacity": "0.09", stroke: "#3a6ea5", "stroke-width": 0.4, "stroke-dasharray": "2 2"
      }));
    }

    // 5. Structural Walls & Architectural Double-Glazed Window Symbol
    this.svg.appendChild(el("polyline", {
      points: `0,${room.depth_to_cutoff} 0,0 ${room.back_wall_width},0 ${room.back_wall_width},${room.right_wall_to_fridge}`,
      fill: "none", stroke: "#1c1a18", "stroke-width": 2.4, "stroke-linejoin": "miter"
    }));
    // Architectural double-glazed window lines on left wall
    this.svg.appendChild(el("line", { x1: 0, y1: room.window.y_start, x2: 0, y2: room.window.y_end, stroke: "#ffffff", "stroke-width": 2.6 }));
    this.svg.appendChild(el("line", { x1: -0.9, y1: room.window.y_start, x2: -0.9, y2: room.window.y_end, stroke: "#4f86b8", "stroke-width": 0.9 }));
    this.svg.appendChild(el("line", { x1: 0.9, y1: room.window.y_start, x2: 0.9, y2: room.window.y_end, stroke: "#4f86b8", "stroke-width": 0.9 }));
    this.svg.appendChild(txt(-6.0, (room.window.y_start + room.window.y_end) / 2, "WINDOW", {
      fill: "#44749f", "font-size": 2.7, "font-weight": 700, "text-anchor": "middle", "letter-spacing": 0.4,
      transform: `rotate(-90, -6.0, ${(room.window.y_start + room.window.y_end) / 2})`
    }));

    // 12" Structural Column
    this.svg.appendChild(rect(0, room.depth_to_cutoff, room.beam_inward_projection, room.beam_length_y, {
      fill: "url(#beamHatch)", stroke: "#1c1a18", "stroke-width": 0.9
    }));
    this.svg.appendChild(txt(room.beam_inward_projection / 2, room.depth_to_cutoff + room.beam_length_y / 2 + 1, '12"', {
      fill: "#ffffff", "font-size": 3.0, "font-weight": 700, "text-anchor": "middle"
    }));

    // Refrigerator + Door Swing Arc
    const fr = room.fridge;
    this.svg.appendChild(rect(room.back_wall_width, fr.y, 16, fr.size_y, {
      fill: "#8f959b", stroke: "#42464a", "stroke-width": 0.85, rx: 1.2
    }));
    this.svg.appendChild(txt(room.back_wall_width + 8, fr.y + fr.size_y / 2, "FRIDGE", {
      fill: "#fff", "font-size": 2.9, "font-weight": 700, "text-anchor": "middle", "letter-spacing": 0.4,
      transform: `rotate(-90, ${room.back_wall_width + 8}, ${fr.y + fr.size_y / 2})`
    }));
    if (this.layers.drawers) {
      const rSwing = fr.door_swing_radius || 26;
      this.svg.appendChild(el("path", {
        d: `M ${room.back_wall_width},${fr.y} A ${rSwing},${rSwing} 0 0,0 ${room.back_wall_width - rSwing},${fr.y + rSwing}`,
        fill: "none", stroke: "#757d84", "stroke-width": 0.6, "stroke-dasharray": "2 1.8"
      }));
    }

    // 6. Drawer Pullout Zones
    if (this.layers.drawers) {
      for (const item of scenario.furniture) {
        const dr = getDrawerRect(item);
        if (!dr) continue;
        const isConflict = audit.drawerConflicts.some((dc) => dc.owner === item.id);
        this.svg.appendChild(rect(dr.x, dr.y, dr.size_x, dr.size_y, {
          fill: isConflict ? "rgba(180, 50, 40, 0.18)" : "url(#drawerHatch)",
          stroke: isConflict ? "#b43228" : "#c08d45",
          "stroke-width": isConflict ? 0.85 : 0.55,
          "stroke-dasharray": "2 1.5"
        }));
      }
    }

    // 7. Architectural Furniture Plan Symbols
    for (const item of scenario.furniture) {
      if (!item.visible) continue;
      const isSelected = this.selectedId === item.id;
      const isColliding = audit.collisions.some((c) => c.a === item.id || c.b === item.id);
      const g = el("g", {
        "data-furniture-id": item.id,
        style: `cursor: ${item.locked ? "default" : "grab"}`
      });

      g.appendChild(rect(item.x, item.y, item.size_x, item.size_y, {
        fill: item.color,
        stroke: isColliding ? "#b43228" : isSelected ? "#9a6b46" : "#5e574f",
        "stroke-width": isSelected || isColliding ? 1.65 : 0.8,
        rx: item.id === "crib" ? 1.6 : 1.1
      }));

      // Architectural detailing per piece
      if (item.id === "crib") {
        g.appendChild(rect(item.x + 2.4, item.y + 2.4, item.size_x - 4.8, item.size_y - 4.8, {
          fill: "#fcfbf8", stroke: "#a87e4f", "stroke-width": 0.55, rx: 1
        }));
      } else if (item.id === "kallax") {
        const cols = scenario.kallax_variant === "kallax_3x4" ? 3 : scenario.kallax_variant === "kallax_4x4" ? 4 : 5;
        const horizontal = item.size_x > item.size_y;
        for (let i = 1; i < cols; i++) {
          if (horizontal) {
            const xL = item.x + (item.size_x / cols) * i;
            g.appendChild(el("line", { x1: xL, y1: item.y, x2: xL, y2: item.y + item.size_y, stroke: "#d4cdc2", "stroke-width": 0.5 }));
          } else {
            const yL = item.y + (item.size_y / cols) * i;
            g.appendChild(el("line", { x1: item.x, y1: yL, x2: item.x + item.size_x, y2: yL, stroke: "#d4cdc2", "stroke-width": 0.5 }));
          }
        }
      } else if (item.id === "sofa_regular" || item.id === "sofa_chaise") {
        const rs = ((item.rot_steps || 0) % 4 + 4) % 4;
        if (rs === 0) g.appendChild(rect(item.x + 0.6, item.y + 0.6, 8, item.size_y - 1.2, { fill: "#cfc5b4", rx: 0.8 }));
        else if (rs === 1) g.appendChild(rect(item.x + 0.6, item.y + 0.6, item.size_x - 1.2, 8, { fill: "#cfc5b4", rx: 0.8 }));
        else if (rs === 2) g.appendChild(rect(item.x + item.size_x - 8.6, item.y + 0.6, 8, item.size_y - 1.2, { fill: "#cfc5b4", rx: 0.8 }));
        else g.appendChild(rect(item.x + 0.6, item.y + item.size_y - 8.6, item.size_x - 1.2, 8, { fill: "#cfc5b4", rx: 0.8 }));
      } else if (item.id === "lamp_table") {
        g.appendChild(el("circle", {
          cx: item.x + item.size_x / 2, cy: item.y + item.size_y / 2,
          r: Math.min(item.size_x, item.size_y) * 0.34,
          fill: "#f8e8c6", stroke: "#b59156", "stroke-width": 0.65
        }));
      }

      // Crisp drawer-front orientation edge indicator
      if (item.drawer_side) {
        const indColor = item.id === "hemnes" ? "#9a6b46" : "#8b7f72";
        if (item.drawer_side === "left") g.appendChild(el("line", { x1: item.x + 0.5, y1: item.y + 3, x2: item.x + 0.5, y2: item.y + item.size_y - 3, stroke: indColor, "stroke-width": 1.4 }));
        else if (item.drawer_side === "right") g.appendChild(el("line", { x1: item.x + item.size_x - 0.5, y1: item.y + 3, x2: item.x + item.size_x - 0.5, y2: item.y + item.size_y - 3, stroke: indColor, "stroke-width": 1.4 }));
        else if (item.drawer_side === "bottom") g.appendChild(el("line", { x1: item.x + 3, y1: item.y + item.size_y - 0.5, x2: item.x + item.size_x - 3, y2: item.y + item.size_y - 0.5, stroke: indColor, "stroke-width": 1.4 }));
        else if (item.drawer_side === "top") g.appendChild(el("line", { x1: item.x + 3, y1: item.y + 0.5, x2: item.x + item.size_x - 3, y2: item.y + 0.5, stroke: indColor, "stroke-width": 1.4 }));
      }

      const isDark = item.id === "hemnes" || item.id === "coffee_table";
      const cx = item.x + item.size_x / 2;
      const cy = item.y + item.size_y / 2;
      const vertical = item.size_y > item.size_x * 1.4 && item.size_x < 25;
      const labelG = el("g", vertical ? { transform: `rotate(-90, ${cx}, ${cy})` } : {});
      labelG.appendChild(txt(cx, cy - 1.1, item.label, {
        fill: isDark ? "#ffffff" : "#1f1d1a", "font-size": 3.2, "font-weight": 650, "text-anchor": "middle"
      }));
      labelG.appendChild(txt(cx, cy + 3.0, `${round1(item.size_x)}×${round1(item.size_y)}"`, {
        fill: isDark ? "#cfc9c1" : "#6b645c", "font-size": 2.5, "font-weight": 600, "text-anchor": "middle"
      }));
      g.appendChild(labelG);
      this.svg.appendChild(g);
    }

    // 8. Draggable Multi-Wall Curved 55" Samsung UN55MU6500F TV (curved arc shows real 4.4" curve + mount depth!)
    const isTvSel = this.selectedId === "__tv__";
    const tvG = el("g", { "data-tv-handle": "tv_2d", style: "cursor: move;" });
    let wallX = tv.x_center, wallY = 1.0, screenRot = swivelDeg;
    if (tvWall === "right") { wallX = room.back_wall_width - 1.0; wallY = tv.x_center; screenRot = 90 + swivelDeg; }
    else if (tvWall === "left") { wallX = 1.0; wallY = tv.x_center; screenRot = -90 + swivelDeg; }

    // Wall bracket + spacer arm behind curved TV
    tvG.appendChild(el("line", { x1: wallX, y1: wallY, x2: tvPivotX, y2: tvPivotY, stroke: "#3a3a3a", "stroke-width": 2.2 }));
    const screenG = el("g", { transform: `translate(${tvPivotX}, ${tvPivotY}) rotate(${screenRot})` });
    // Wide invisible grab target around curved TV screen
    const hw = (tv.width || 48.9) / 2;
    const wingSag = 1.85; // 4200R forward wing curve in inches
    screenG.appendChild(rect(-hw - 2, -6, hw * 2 + 4, 14, { fill: "transparent" }));
    // Authentic curved 55" silhouette bowing forward toward viewer
    const curvedPath = `M ${-hw},${wingSag - 1.1} Q 0,-2.4 ${hw},${wingSag - 1.1} L ${hw},${wingSag + 0.6} Q 0,-0.2 ${-hw},${wingSag + 0.6} Z`;
    screenG.appendChild(el("path", {
      d: curvedPath,
      fill: "#111214",
      stroke: isTvSel ? "#c47d3b" : "#3a6ea5",
      "stroke-width": isTvSel ? 1.15 : 0.75
    }));
    tvG.appendChild(screenG);

    const tiltDeg = tv.tilt_angle_deg || 0;
    const pillY = tvWall === "back" ? tvPivotY + 5.2 : tvPivotY;
    const pillX = tvWall === "right" ? tvPivotX - 21 : tvWall === "left" ? tvPivotX + 21 : tvPivotX;
    const tvLabel = tiltDeg !== 0 ? `55" Curved ${armExt}" · ${swivelDeg}° · ${tiltDeg}°` : `55" Curved ${armExt}" · ${swivelDeg}°`;
    const tvPillW = Math.max(42, tvLabel.length * 1.85 + 6);
    tvG.appendChild(rect(pillX - tvPillW / 2, pillY - 3.0, tvPillW, 6.0, { fill: isTvSel ? "#7a5131" : "#111214", stroke: "#ffffff", "stroke-width": 0.75, rx: 3.0 }));
    tvG.appendChild(txt(pillX, pillY + 1.0, tvLabel, { fill: "#ffffff", "font-size": 2.25, "font-weight": 700, "text-anchor": "middle" }));
    this.svg.appendChild(tvG);

    // Dedicated on-canvas Swivel Knob (↻) beside TV pill so Paul can aim/swivel directly in 2D!
    const knobX = pillX + tvPillW / 2 + 4.2;
    const knobY = pillY;
    const swG = el("g", { "data-tv-swivel": "1", style: "cursor: ew-resize;" });
    swG.appendChild(el("circle", { cx: knobX, cy: knobY, r: 4.5, fill: "transparent" }));
    swG.appendChild(el("circle", { cx: knobX, cy: knobY, r: 3.0, fill: "#2c5f9e", stroke: "#ffffff", "stroke-width": 0.75 }));
    swG.appendChild(txt(knobX, knobY + 0.95, "↻", { fill: "#ffffff", "font-size": 2.7, "font-weight": 700, "text-anchor": "middle" }));
    this.svg.appendChild(swG);

    // 9. Concealed Ceiling Sprinklers (pointer-events: none so they never block drags)
    if (this.layers.sprinklers) {
      for (const sp of room.sprinklers || []) {
        const spG = el("g", { style: "pointer-events:none;" });
        spG.appendChild(el("circle", { cx: sp.x, cy: sp.y, r: 2.8, fill: "rgba(180, 50, 40, 0.10)", stroke: "#b43228", "stroke-width": 0.55 }));
        spG.appendChild(el("circle", { cx: sp.x, cy: sp.y, r: 0.9, fill: "#b43228" }));
        this.svg.appendChild(spG);
      }
    }

    // 10. Painter's Tape Coordinates
    if (this.layers.tapeGrid) {
      for (const item of scenario.furniture) {
        if (!item.visible) continue;
        this.svg.appendChild(txt(item.x + 1, item.y + 3.2, `(${round1(item.x)},${round1(item.y)})`, {
          fill: "#2c5f9e", "font-size": 2.2, "font-family": "monospace", "font-weight": 700, style: "pointer-events:none;"
        }));
      }
    }

    // 11. Magnetic Smart-Snap Guides (when actively dragging!)
    for (const guide of this.snapGuides) {
      if (guide.axis === "x") {
        this.svg.appendChild(el("line", { x1: guide.val, y1: -8, x2: guide.val, y2: room.depth_to_cutoff + 28, stroke: "#c47d3b", "stroke-width": 0.7, "stroke-dasharray": "2.5 1.5", style: "pointer-events:none;" }));
      } else {
        this.svg.appendChild(el("line", { x1: -8, y1: guide.val, x2: room.back_wall_width + 8, y2: guide.val, stroke: "#c47d3b", "stroke-width": 0.7, "stroke-dasharray": "2.5 1.5", style: "pointer-events:none;" }));
      }
    }

    // 12. Clean Architectural Dimension Callouts (pointer-events: none)
    if (this.layers.clearances) {
      this._drawDimLine(0, -10.5, room.back_wall_width, -10.5, `${room.back_wall_width}" (12' 2")`, "neutral");
      this._drawDimLine(-14, 0, -14, room.depth_to_cutoff, `${room.depth_to_cutoff}"`, "neutral", true);

      const mById = Object.fromEntries(audit.metrics.map((m) => [m.id, m]));
      if (f.sofa_regular && f.kallax && audit.raw.sofa_to_shelf > 0 && audit.raw.sofa_to_shelf < 95) {
        this._drawDimLine(f.sofa_regular.x + f.sofa_regular.size_x, 34, f.kallax.x, 34, `${round1(audit.raw.sofa_to_shelf)}"`, mById.sofa_to_shelf.status);
      }
      if (f.kallax && f.crib && audit.raw.shelf_to_crib > 2 && audit.raw.shelf_to_crib < 90) {
        this._drawDimLine(f.kallax.x + f.kallax.size_x, 22, f.crib.x, 22, `${round1(audit.raw.shelf_to_crib)}"`, mById.shelf_to_crib.status);
      }
      if (f.hemnes) {
        const hx = f.hemnes.x + f.hemnes.size_x;
        if (room.back_wall_width - hx > 10) {
          this._drawDimLine(hx, room.depth_to_cutoff + 11, room.back_wall_width, room.depth_to_cutoff + 11, `${round1(audit.raw.nominal_entrance)}" entry`, mById.nominal_entrance.status);
        }
      }
    }

    // 13. TOP LAYER: Relocatable Ceiling Curtain Track (Back-Right / By Window Left / Window U-Nook / Straight Across)
    const r = Math.min(cs.cornerRadius, Math.max(2, (cs.frontY - (cs.backY || 0)) * 0.35));
    const isCurtainSel = this.selectedId === "__curtain__";
    const endX = (cs.side === "left" || cs.side === "window_u") ? 0 : room.back_wall_width;
    let trackPath;
    if (cs.side === "straight") {
      trackPath = `M 0,${cs.frontY} L ${room.back_wall_width},${cs.frontY}`;
    } else if (cs.side === "window_u") {
      trackPath = `M 0,${cs.backY} L ${cs.trackX - r},${cs.backY} Q ${cs.trackX},${cs.backY} ${cs.trackX},${cs.backY + r} L ${cs.trackX},${cs.frontY - r} Q ${cs.trackX},${cs.frontY} ${cs.trackX - r},${cs.frontY} L 0,${cs.frontY}`;
    } else if (cs.side === "left") {
      trackPath = `M ${cs.trackX},0 L ${cs.trackX},${cs.frontY - r} Q ${cs.trackX},${cs.frontY} ${cs.trackX - r},${cs.frontY} L 0,${cs.frontY}`;
    } else {
      trackPath = `M ${cs.trackX},0 L ${cs.trackX},${cs.frontY - r} Q ${cs.trackX},${cs.frontY} ${cs.trackX + r},${cs.frontY} L ${room.back_wall_width},${cs.frontY}`;
    }
    this.svg.appendChild(el("path", {
      d: trackPath, fill: "none",
      stroke: isCurtainSel ? "#7a5131" : "#9a6b46",
      "stroke-width": isCurtainSel ? 2.2 : 1.7,
      "stroke-dasharray": "3 1.8",
      style: "pointer-events:none;"
    }));

    if (cs.side !== "straight") {
      // Wide invisible grab rail along vertical curtain leg (drag left/right anywhere on line!)
      const yTop = cs.side === "window_u" ? cs.backY : 0;
      const hitVert = el("g", { "data-curtain-handle": "track_x", style: "cursor: ew-resize;" });
      hitVert.appendChild(el("line", { x1: cs.trackX, y1: yTop, x2: cs.trackX, y2: cs.frontY, stroke: "transparent", "stroke-width": 10 }));
      const handleYmid = yTop + (cs.frontY - yTop) * 0.48;
      hitVert.appendChild(rect(cs.trackX - 13, handleYmid - 3.4, 26, 6.8, { fill: "#9a6b46", stroke: "#ffffff", "stroke-width": 0.85, rx: 3.4 }));
      hitVert.appendChild(txt(cs.trackX, handleYmid + 1.0, `↔ x=${round1(cs.trackX)}"`, { fill: "#ffffff", "font-size": 2.35, "font-weight": 700, "text-anchor": "middle" }));
      this.svg.appendChild(hitVert);
    }

    if (cs.side === "window_u") {
      // Draggable Top Return leg for Window U-Nook
      const hitTop = el("g", { "data-curtain-handle": "back_y", style: "cursor: ns-resize;" });
      hitTop.appendChild(el("line", { x1: 0, y1: cs.backY, x2: cs.trackX, y2: cs.backY, stroke: "transparent", "stroke-width": 10 }));
      const topX = cs.trackX * 0.5;
      hitTop.appendChild(rect(topX - 13, cs.backY - 3.4, 26, 6.8, { fill: "#9a6b46", stroke: "#ffffff", "stroke-width": 0.85, rx: 3.4 }));
      hitTop.appendChild(txt(topX, cs.backY + 1.0, `↕ Top y=${round1(cs.backY)}"`, { fill: "#ffffff", "font-size": 2.3, "font-weight": 700, "text-anchor": "middle" }));
      this.svg.appendChild(hitTop);
    }

    // Wide invisible grab rail along horizontal front return leg (drag up/down anywhere on line!)
    const hitHoriz = el("g", { "data-curtain-handle": "front_y", style: "cursor: ns-resize;" });
    const hStartX = cs.side === "straight" ? 0 : cs.trackX;
    hitHoriz.appendChild(el("line", { x1: hStartX, y1: cs.frontY, x2: endX, y2: cs.frontY, stroke: "transparent", "stroke-width": 10 }));
    const handleX = cs.side === "straight"
      ? room.back_wall_width * 0.5
      : (cs.side === "left" || cs.side === "window_u") ? cs.trackX * 0.5 : cs.trackX + (room.back_wall_width - cs.trackX) * 0.48;
    hitHoriz.appendChild(rect(handleX - 16.5, cs.frontY - 3.4, 33, 6.8, { fill: "#9a6b46", stroke: "#ffffff", "stroke-width": 0.85, rx: 3.4 }));
    hitHoriz.appendChild(txt(handleX, cs.frontY + 1.0, `↕ Curtain y=${round1(cs.frontY)}"`, { fill: "#ffffff", "font-size": 2.35, "font-weight": 700, "text-anchor": "middle" }));
    this.svg.appendChild(hitHoriz);

    if (cs.side !== "straight") {
      // Free-form 2D Corner Handle (grab corner to move BOTH X and Y simultaneously!)
      const hitCorner = el("g", { "data-curtain-handle": "corner_xy", style: "cursor: move;" });
      hitCorner.appendChild(el("circle", { cx: cs.trackX, cy: cs.frontY, r: 5.2, fill: "transparent" }));
      hitCorner.appendChild(el("circle", { cx: cs.trackX, cy: cs.frontY, r: 3.3, fill: "#7a5131", stroke: "#ffffff", "stroke-width": 0.9 }));
      hitCorner.appendChild(txt(cs.trackX, cs.frontY + 0.95, "✥", { fill: "#ffffff", "font-size": 2.8, "font-weight": 700, "text-anchor": "middle" }));
      this.svg.appendChild(hitCorner);

      // 1-Click On-Canvas Relocate Pill ("⇄ Window" or "⇄ Right") right above the vertical handle!
      const flipY = Math.max(9, (cs.side === "window_u" ? cs.backY : 0) + 12);
      const flipG = el("g", { "data-curtain-flip-2d": "1", style: "cursor: pointer;" });
      const flipLbl = (cs.side === "left" || cs.side === "window_u") ? "⇄ Right Wall" : "⇄ To Window";
      flipG.appendChild(rect(cs.trackX - 14.5, flipY - 3.0, 29, 6.0, { fill: "#181614", stroke: "#ffffff", "stroke-width": 0.75, rx: 3.0 }));
      flipG.appendChild(txt(cs.trackX, flipY + 0.95, flipLbl, { fill: "#f6e7d4", "font-size": 2.25, "font-weight": 700, "text-anchor": "middle" }));
      this.svg.appendChild(flipG);
    }

    if (this.playerPose) this.updatePlayerMarker(this.playerPose);
  }

  _drawDimLine(x1, y1, x2, y2, label, status = "neutral", vertical = false) {
    const colorMap = { pass: "#466e56", tight: "#b36d12", conflict: "#b43228", neutral: "#5c564e" };
    const color = colorMap[status] || colorMap.neutral;
    const g = el("g", { style: "pointer-events:none;" });
    const attrs = { x1, y1, x2, y2, stroke: color, "stroke-width": 0.65 };
    if (status !== "neutral") {
      attrs["marker-start"] = `url(#arr-${status})`;
      attrs["marker-end"] = `url(#arr-${status})`;
    }
    g.appendChild(el("line", attrs));

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const pillW = Math.max(9.5, label.length * 2.05 + 3.4);
    const pillH = 4.9;
    const bg = rect(mx - pillW / 2, my - pillH / 2, pillW, pillH, { fill: "#ffffff", stroke: color, "stroke-width": 0.4, rx: 2.2 });
    const labelEl = txt(mx, my + 1.05, label, { fill: color, "font-size": 2.75, "font-weight": 700, "text-anchor": "middle" });
    if (vertical && Math.abs(y2 - y1) > Math.abs(x2 - x1)) {
      const rot = el("g", { transform: `rotate(-90, ${mx}, ${my})` });
      rot.appendChild(bg);
      rot.appendChild(labelEl);
      g.appendChild(rot);
    } else {
      g.appendChild(bg);
      g.appendChild(labelEl);
    }
    this.svg.appendChild(g);
  }
}

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}
function rect(x, y, w, h, attrs = {}) {
  return el("rect", { x, y, width: Math.max(0, w), height: Math.max(0, h), ...attrs });
}
function txt(x, y, text, attrs = {}) {
  const node = el("text", { x, y, ...attrs });
  node.textContent = text;
  return node;
}
function round1(n) { return Math.round(n * 10) / 10; }
function round2(n) { return Math.round(n * 100) / 100; }
