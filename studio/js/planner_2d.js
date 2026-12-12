/**
 * planner_2d.js
 * Interactive high-DPI SVG 2D precision floor planner with drag-and-drop,
 * live clearance callouts, drawer pullout zones, safe-sleep reach zone,
 * TV swivel viewing cone, ceiling sprinklers, and painter's tape coordinates.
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
    this.playerPose = null;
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

  updatePlayerMarker(pose) {
    this.playerPose = pose;
    const existing = this.svg.querySelector("#player-minimap-marker");
    if (existing) existing.remove();
    if (!pose || pose.mode !== "walk") return;

    const g = el("g", { id: "player-minimap-marker", style: "pointer-events:none;" });
    // Field of view cone (~62 deg) pointing along (-sin(yaw), -cos(yaw))
    const dirX = -Math.sin(pose.yaw);
    const dirY = -Math.cos(pose.yaw);
    const coneLen = 28;
    const halfFov = 0.52;
    const lx = pose.x + (-Math.sin(pose.yaw + halfFov)) * coneLen;
    const ly = pose.y + (-Math.cos(pose.yaw + halfFov)) * coneLen;
    const rx = pose.x + (-Math.sin(pose.yaw - halfFov)) * coneLen;
    const ry = pose.y + (-Math.cos(pose.yaw - halfFov)) * coneLen;

    g.appendChild(el("polygon", {
      points: `${pose.x},${pose.y} ${lx},${ly} ${rx},${ry}`,
      fill: "#8b5e3c",
      "fill-opacity": "0.24",
      stroke: "#8b5e3c",
      "stroke-width": 0.6
    }));
    g.appendChild(el("circle", {
      cx: pose.x, cy: pose.y, r: 4.5,
      fill: "#8b5e3c",
      stroke: "#ffffff",
      "stroke-width": 1.3
    }));
    g.appendChild(el("line", {
      x1: pose.x, y1: pose.y,
      x2: pose.x + dirX * 9, y2: pose.y + dirY * 9,
      stroke: "#ffffff",
      "stroke-width": 1.4,
      "stroke-linecap": "round"
    }));
    this.svg.appendChild(g);
  }

  _bindEvents() {
    this.svg.addEventListener("pointerdown", (e) => this._onPointerDown(e));
    window.addEventListener("pointermove", (e) => this._onPointerMove(e));
    window.addEventListener("pointerup", () => this._onPointerUp());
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
    // 1. Check draggable TV mount handle along back wall!
    const tvHandle = e.target.closest("[data-tv-handle]");
    if (tvHandle && this._state) {
      const pt = this._clientToRoom(e.clientX, e.clientY);
      this.dragState = {
        type: "tv_2d",
        startPt: pt,
        origX: this._state.tv.x_center,
        origExt: this._state.tv.arm_extension_in ?? 5
      };
      try { tvHandle.setPointerCapture?.(e.pointerId); } catch {}
      e.preventDefault();
      return;
    }

    // 2. Check draggable curtain handles (both X vertical track & Y horizontal return!)
    const curtainHandle = e.target.closest("[data-curtain-handle]");
    if (curtainHandle && this._state) {
      const axis = curtainHandle.getAttribute("data-curtain-handle");
      const pt = this._clientToRoom(e.clientX, e.clientY);
      const sc = getActiveScenario(this._state);
      this.dragState = {
        type: axis === "track_x" ? "curtain_x" : "curtain_y",
        startPt: pt,
        origTrackX: this._lastCurtainSpec?.trackX ?? 93.875,
        origFrontY: sc.curtain_front_y ?? this._state.curtain.front_return_y ?? 110
      };
      try { curtainHandle.setPointerCapture?.(e.pointerId); } catch {}
      e.preventDefault();
      return;
    }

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
    try { target.setPointerCapture?.(e.pointerId); } catch {}
    e.preventDefault();
  }

  _onPointerMove(e) {
    if (!this.dragState || !this._state) return;
    const pt = this._clientToRoom(e.clientX, e.clientY);
    const room = this._state.room;

    if (this.dragState.type === "tv_2d") {
      const rawDx = pt.x - this.dragState.startPt.x;
      const rawDy = pt.y - this.dragState.startPt.y;
      const halfW = (this._state.tv.width || 48) / 2;
      const nextX = Math.max(halfW + 1, Math.min(room.back_wall_width - halfW - 1, Math.round((this.dragState.origX + rawDx) / 0.5) * 0.5));
      const nextExt = Math.max(3, Math.min(28, Math.round((this.dragState.origExt + rawDy) / 0.5) * 0.5));
      if (this._state.tv.x_center !== nextX || this._state.tv.arm_extension_in !== nextExt) {
        this._state.tv.x_center = nextX;
        this._state.tv.arm_extension_in = nextExt;
        this.onChange();
      }
      return;
    }

    if (this.dragState.type === "curtain_x") {
      const rawDx = pt.x - this.dragState.startPt.x;
      const nextX = Math.max(18, Math.min(room.back_wall_width - 18, Math.round((this.dragState.origTrackX + rawDx) / 0.5) * 0.5));
      const sc = getActiveScenario(this._state);
      if (sc.curtain_track_x !== nextX) {
        sc.curtain_track_x = nextX;
        this.onChange();
      }
      return;
    }

    if (this.dragState.type === "curtain_y") {
      const rawDy = pt.y - this.dragState.startPt.y;
      const nextY = Math.max(38, Math.min(room.depth_to_cutoff + 16, Math.round((this.dragState.origFrontY + rawDy) / 0.5) * 0.5));
      const sc = getActiveScenario(this._state);
      if (sc.curtain_front_y !== nextY) {
        sc.curtain_front_y = nextY;
        this._state.curtain.front_return_y = nextY;
        this.onChange();
      }
      return;
    }

    // RIGID GROUP CLAMPING: clamp the entire L-sectional bounding box together so the 2 sofa pieces NEVER tear apart!
    const rawDx = pt.x - this.dragState.startPt.x;
    const rawDy = pt.y - this.dragState.startPt.y;
    let dx = Math.round(rawDx / this.snapInches) * this.snapInches;
    let dy = Math.round(rawDy / this.snapInches) * this.snapInches;

    const minOrigX = Math.min(...this.dragState.items.map((e) => e.origX));
    const maxOrigX = Math.max(...this.dragState.items.map((e) => e.origX + e.ref.size_x));
    const minOrigY = Math.min(...this.dragState.items.map((e) => e.origY));
    const maxOrigY = Math.max(...this.dragState.items.map((e) => e.origY + e.ref.size_y));

    const minDx = -minOrigX;
    const maxDx = room.back_wall_width - maxOrigX;
    const minDy = -minOrigY;
    const maxDy = (room.depth_to_cutoff + 30) - maxOrigY;

    dx = Math.max(minDx, Math.min(maxDx, dx));
    dy = Math.max(minDy, Math.min(maxDy, dy));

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
    if (moved) {
      this.onChange();
    }
  }

  _onPointerUp() {
    this.dragState = null;
  }

  render(state, audit) {
    this._state = state;
    const room = state.room;
    const scenario = getActiveScenario(state);
    const f = getFurnitureMap(scenario);
    const cs = audit.curtainSpec;
    this._lastCurtainSpec = cs;

    const padL = 22;
    const padT = 22;
    const padR = 38;
    const padB = 34;
    const vw = room.back_wall_width + padL + padR;
    const vh = room.depth_to_cutoff + 36 + padT + padB;

    this.svg.setAttribute("viewBox", `${-padL} ${-padT} ${vw} ${vh}`);
    this.svg.innerHTML = "";

    // Defs (hatch patterns & markers)
    const defs = el("defs");
    defs.innerHTML = `
      <pattern id="beamHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="#46423d"/>
        <line x1="0" y1="0" x2="0" y2="6" stroke="#635e57" stroke-width="2"/>
      </pattern>
      <pattern id="drawerHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <line x1="0" y1="0" x2="0" y2="5" stroke="#c89448" stroke-width="1" stroke-opacity="0.45"/>
      </pattern>
      <pattern id="floorGrid" width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M 12 0 L 0 0 0 12" fill="none" stroke="#e4ddd2" stroke-width="0.35"/>
      </pattern>
      <marker id="arr-pass" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
        <path d="M 1 1 L 7 4 L 1 7 z" fill="#4d7a5c"/>
      </marker>
      <marker id="arr-tight" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
        <path d="M 1 1 L 7 4 L 1 7 z" fill="#b87414"/>
      </marker>
      <marker id="arr-conflict" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
        <path d="M 1 1 L 7 4 L 1 7 z" fill="#b9382c"/>
      </marker>
    `;
    this.svg.appendChild(defs);

    // 1. Floor zones
    // Main living room wood floor
    this.svg.appendChild(rect(0, 0, room.back_wall_width, room.depth_to_cutoff, {
      fill: "#f3eadb",
      stroke: "none"
    }));
    // Kitchen transition strip
    this.svg.appendChild(rect(0, room.depth_to_cutoff, room.back_wall_width, 32, {
      fill: "#ede6da",
      stroke: "none"
    }));
    // 1-foot subtle grid
    this.svg.appendChild(rect(0, 0, room.back_wall_width, room.depth_to_cutoff + 32, {
      fill: "url(#floorGrid)",
      stroke: "none"
    }));
    // Nursery soft sage zone inside curtain (supports BOTH Left/Window side & Right side!)
    const nZoneX = cs.side === "left" ? 0 : cs.trackX;
    const nZoneW = cs.side === "left" ? cs.trackX : room.back_wall_width - cs.trackX;
    this.svg.appendChild(rect(nZoneX, 0, nZoneW, cs.frontY, {
      fill: "#dce7de",
      "fill-opacity": "0.72",
      stroke: "none"
    }));

    // Zone labels
    this.svg.appendChild(txt(34, room.depth_to_cutoff + 28, "KITCHEN / DINING BOUNDARY (MAX +6\" INTRUSION)", {
      fill: "#8a8278",
      "font-size": 3.4,
      "font-weight": 700,
      "letter-spacing": 0.4
    }));

    // 2. Overhead ceiling soffit band at cutoff
    this.svg.appendChild(rect(0, room.soffit_y_start, room.back_wall_width, room.soffit_y_end - room.soffit_y_start, {
      fill: "none",
      stroke: "#9a9288",
      "stroke-width": 0.5,
      "stroke-dasharray": "2.5 2"
    }));
    this.svg.appendChild(txt(room.back_wall_width - 2, room.soffit_y_start - 1.5, "OVERHEAD CEILING SOFFIT", {
      fill: "#9a9288",
      "font-size": 2.6,
      "text-anchor": "end",
      "font-weight": 600
    }));

    // 3. Crib 36" Safe-Sleep Reach Zone layer
    if (this.layers.safeSleep && f.crib && f.crib.visible) {
      const c = f.crib;
      const safeX = Math.max(0, c.x - 24);
      const safeW = c.x + c.size_x - safeX;
      const safeH = Math.min(room.depth_to_cutoff, c.y + c.size_y + 24) - c.y;
      this.svg.appendChild(rect(safeX, c.y, safeW, safeH, {
        fill: "#5c7a67",
        "fill-opacity": "0.10",
        stroke: "#5c7a67",
        "stroke-width": 0.6,
        "stroke-dasharray": "2 1.8",
        rx: 2
      }));
      this.svg.appendChild(txt(safeX + 2, c.y + safeH - 2, "24\" SAFE-SLEEP REACH BUFFER", {
        fill: "#4a6c56",
        "font-size": 2.5,
        "font-weight": 700
      }));
    }

    // 4. TV Viewing Cone layer (originates from live extended articulating arm pivot!)
    if (this.layers.tvCone) {
      const tv = state.tv;
      const rad = ((tv.swivel_angle_deg || 0) * Math.PI) / 180;
      const cx = tv.x_center;
      const cy = Math.max(3, tv.arm_extension_in || 10);
      const len = 85;
      const angLeft = Math.PI / 2 + rad + 0.28;
      const angRight = Math.PI / 2 + rad - 0.28;
      const p1x = cx + Math.cos(angLeft) * len;
      const p1y = cy + Math.sin(angLeft) * len;
      const p2x = cx + Math.cos(angRight) * len;
      const p2y = cy + Math.sin(angRight) * len;
      const cone = el("polygon", {
        points: `${cx},${cy} ${p1x},${p1y} ${p2x},${p2y}`,
        fill: "#3a6ea5",
        "fill-opacity": "0.10",
        stroke: "#3a6ea5",
        "stroke-width": 0.45,
        "stroke-dasharray": "2 2"
      });
      this.svg.appendChild(cone);
    }

    // 5. Structural walls & window
    // Back wall (y=0), Left wall (x=0), Right wall (x=146)
    this.svg.appendChild(el("polyline", {
      points: `0,${room.depth_to_cutoff} 0,0 ${room.back_wall_width},0 ${room.back_wall_width},${room.right_wall_to_fridge}`,
      fill: "none",
      stroke: "#262524",
      "stroke-width": 2.4,
      "stroke-linejoin": "miter"
    }));
    // Left window highlight
    this.svg.appendChild(el("line", {
      x1: 0, y1: room.window.y_start, x2: 0, y2: room.window.y_end,
      stroke: "#6ba6d6",
      "stroke-width": 3.4
    }));
    this.svg.appendChild(txt(-5.2, (room.window.y_start + room.window.y_end) / 2, "WINDOW", {
      fill: "#3e78a8",
      "font-size": 2.9,
      "font-weight": 700,
      "text-anchor": "middle",
      transform: `rotate(-90, -5.2, ${(room.window.y_start + room.window.y_end) / 2})`
    }));

    // Structural 12" inward beam at kitchen cutoff
    this.svg.appendChild(rect(0, room.depth_to_cutoff, room.beam_inward_projection, room.beam_length_y, {
      fill: "url(#beamHatch)",
      stroke: "#262524",
      "stroke-width": 0.9
    }));
    this.svg.appendChild(txt(room.beam_inward_projection / 2, room.depth_to_cutoff + room.beam_length_y / 2 + 1, '12"', {
      fill: "#ffffff",
      "font-size": 3.2,
      "font-weight": 700,
      "text-anchor": "middle"
    }));

    // Refrigerator + door swing arc
    const fr = room.fridge;
    this.svg.appendChild(rect(room.back_wall_width, fr.y, 16, fr.size_y, {
      fill: "#8f959a",
      stroke: "#464b4f",
      "stroke-width": 0.9,
      rx: 1
    }));
    this.svg.appendChild(txt(room.back_wall_width + 8, fr.y + fr.size_y / 2, "FRIDGE", {
      fill: "#fff",
      "font-size": 3.1,
      "font-weight": 700,
      "text-anchor": "middle",
      transform: `rotate(-90, ${room.back_wall_width + 8}, ${fr.y + fr.size_y / 2})`
    }));
    if (this.layers.drawers) {
      const rSwing = fr.door_swing_radius || 26;
      this.svg.appendChild(el("path", {
        d: `M ${room.back_wall_width},${fr.y} A ${rSwing},${rSwing} 0 0,0 ${room.back_wall_width - rSwing},${fr.y + rSwing}`,
        fill: "none",
        stroke: "#6f777d",
        "stroke-width": 0.65,
        "stroke-dasharray": "2 1.8"
      }));
    }

    // Draggable Wall-Mounted Articulating TV on back wall (shows live arm pull-out & swivel!)
    const tv = state.tv;
    const armExt = Math.max(3, tv.arm_extension_in || 10);
    const swivelDeg = tv.swivel_angle_deg || 0;
    const tvG = el("g", { "data-tv-handle": "tv_2d", style: "cursor: move;" });
    // Wall mount plate on back wall
    tvG.appendChild(rect(tv.x_center - 6, 0.2, 12, 1.8, { fill: "#525252", rx: 0.4 }));
    // Articulating arm line from wall plate to TV pivot
    tvG.appendChild(el("line", {
      x1: tv.x_center, y1: 1.5,
      x2: tv.x_center, y2: armExt,
      stroke: "#3a3a3a",
      "stroke-width": 1.6
    }));
    // Swiveled TV screen bar centered at (tv.x_center, armExt)
    const screenG = el("g", { transform: `translate(${tv.x_center}, ${armExt}) rotate(${swivelDeg})` });
    screenG.appendChild(rect(-tv.width / 2, -1.3, tv.width, 2.6, {
      fill: "#181818",
      stroke: "#3a6ea5",
      "stroke-width": 0.7,
      rx: 0.7
    }));
    tvG.appendChild(screenG);
    // Draggable badge pill
    tvG.appendChild(rect(tv.x_center - 19, armExt + 3.2, 38, 5.4, {
      fill: "#1f2937",
      stroke: "#ffffff",
      "stroke-width": 0.5,
      rx: 2.5
    }));
    tvG.appendChild(txt(tv.x_center, armExt + 6.9, `✥ TV ${tv.width}" • ${armExt}" out • ${swivelDeg}°`, {
      fill: "#ffffff",
      "font-size": 2.35,
      "font-weight": 700,
      "text-anchor": "middle"
    }));
    this.svg.appendChild(tvG);

    // 6. Drawer Pullout Zones
    if (this.layers.drawers) {
      for (const item of scenario.furniture) {
        const dr = getDrawerRect(item);
        if (!dr) continue;
        const isConflict = audit.drawerConflicts.some((dc) => dc.owner === item.id);
        this.svg.appendChild(rect(dr.x, dr.y, dr.size_x, dr.size_y, {
          fill: isConflict ? "rgba(185, 56, 44, 0.22)" : "url(#drawerHatch)",
          stroke: isConflict ? "#b9382c" : "#c89448",
          "stroke-width": isConflict ? 0.9 : 0.6,
          "stroke-dasharray": "2 1.5"
        }));
      }
    }

    // 7. Furniture Pieces (interactive draggable groups!)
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
        stroke: isColliding ? "#b9382c" : isSelected ? "#8b5e3c" : "#5e574f",
        "stroke-width": isSelected || isColliding ? 1.6 : 0.85,
        rx: item.id === "crib" ? 1.5 : 1
      }));

      // Special interior detailing for readability
      if (item.id === "crib") {
        g.appendChild(rect(item.x + 2.5, item.y + 2.5, item.size_x - 5, item.size_y - 5, {
          fill: "#fcfbf8",
          stroke: "#a87e4f",
          "stroke-width": 0.6,
          rx: 1
        }));
      } else if (item.id === "kallax") {
        const cols = scenario.kallax_variant === "kallax_3x4" ? 3 : scenario.kallax_variant === "kallax_4x4" ? 4 : 5;
        const stepY = item.size_y / cols;
        for (let i = 1; i < cols; i++) {
          g.appendChild(el("line", {
            x1: item.x, y1: item.y + i * stepY,
            x2: item.x + item.size_x, y2: item.y + i * stepY,
            stroke: "#d3ccc2", "stroke-width": 0.5
          }));
        }
      } else if (item.id === "sofa_regular" || item.id === "sofa_chaise") {
        // Rotation-aware sofa backrest bar (matches rot_steps 0=left, 1=top, 2=right, 3=bottom!)
        const rs = ((item.rot_steps || 0) % 4 + 4) % 4;
        if (rs === 0) g.appendChild(rect(item.x + 0.6, item.y + 0.6, 8, item.size_y - 1.2, { fill: "#cfc5b4", rx: 0.8 }));
        else if (rs === 1) g.appendChild(rect(item.x + 0.6, item.y + 0.6, item.size_x - 1.2, 8, { fill: "#cfc5b4", rx: 0.8 }));
        else if (rs === 2) g.appendChild(rect(item.x + item.size_x - 8.6, item.y + 0.6, 8, item.size_y - 1.2, { fill: "#cfc5b4", rx: 0.8 }));
        else g.appendChild(rect(item.x + 0.6, item.y + item.size_y - 8.6, item.size_x - 1.2, 8, { fill: "#cfc5b4", rx: 0.8 }));
      } else if (item.id === "lamp_table") {
        g.appendChild(el("circle", {
          cx: item.x + item.size_x / 2,
          cy: item.y + item.size_y / 2,
          r: Math.min(item.size_x, item.size_y) * 0.28,
          fill: "#f8e4b7",
          stroke: "#b5955a",
          "stroke-width": 0.7
        }));
      }

      // Labels
      const isDark = item.id === "hemnes" || item.id === "coffee_table";
      const cx = item.x + item.size_x / 2;
      const cy = item.y + item.size_y / 2;
      const vertical = item.size_y > item.size_x * 1.4 && item.size_x < 25;
      const labelG = el("g", vertical ? { transform: `rotate(-90, ${cx}, ${cy})` } : {});
      labelG.appendChild(txt(cx, cy - 1.2, item.label, {
        fill: isDark ? "#ffffff" : "#22201d",
        "font-size": 3.4,
        "font-weight": 700,
        "text-anchor": "middle"
      }));
      labelG.appendChild(txt(cx, cy + 3.1, `${round1(item.size_x)}×${round1(item.size_y)}"${item.status === "estimated" ? "*" : ""}`, {
        fill: isDark ? "#d6d1ca" : "#615b53",
        "font-size": 2.7,
        "font-weight": 600,
        "text-anchor": "middle"
      }));
      g.appendChild(labelG);
      this.svg.appendChild(g);
    }

    // 8. Curved L-Shaped Ceiling Curtain Track (Left OR Right side) + BOTH Draggable X & Y Handles!
    const r = cs.cornerRadius;
    const trackPath = cs.side === "left"
      ? `M ${cs.trackX},0 L ${cs.trackX},${cs.frontY - r} Q ${cs.trackX},${cs.frontY} ${cs.trackX - r},${cs.frontY} L 0,${cs.frontY}`
      : `M ${cs.trackX},0 L ${cs.trackX},${cs.frontY - r} Q ${cs.trackX},${cs.frontY} ${cs.trackX + r},${cs.frontY} L ${room.back_wall_width},${cs.frontY}`;
    this.svg.appendChild(el("path", {
      d: trackPath,
      fill: "none",
      stroke: "#8b5e3c",
      "stroke-width": 1.6,
      "stroke-dasharray": "3 1.8"
    }));
    // Draggable vertical-leg X handle (slide curtain left/right anywhere across room!)
    const handleYmid = Math.min(cs.frontY - 14, Math.max(18, cs.frontY * 0.48));
    const handleXG = el("g", { "data-curtain-handle": "track_x", style: "cursor: ew-resize;" });
    handleXG.appendChild(rect(cs.trackX - 11, handleYmid - 3.4, 22, 6.8, {
      fill: "#8b5e3c",
      stroke: "#ffffff",
      "stroke-width": 0.8,
      rx: 3.2
    }));
    handleXG.appendChild(txt(cs.trackX, handleYmid + 1.0, `↔ x=${round1(cs.trackX)}"`, {
      fill: "#ffffff",
      "font-size": 2.4,
      "font-weight": 700,
      "text-anchor": "middle"
    }));
    this.svg.appendChild(handleXG);

    // Draggable horizontal-leg Y handle (slide curtain front/back!)
    const handleX = cs.side === "left"
      ? cs.trackX * 0.5
      : cs.trackX + (room.back_wall_width - cs.trackX) * 0.48;
    const handleG = el("g", { "data-curtain-handle": "front_y", style: "cursor: ns-resize;" });
    handleG.appendChild(rect(handleX - 16, cs.frontY - 3.4, 32, 6.8, {
      fill: "#8b5e3c",
      stroke: "#ffffff",
      "stroke-width": 0.8,
      rx: 3.2
    }));
    handleG.appendChild(txt(handleX, cs.frontY + 1.0, `↕ y=${round1(cs.frontY)}"`, {
      fill: "#ffffff",
      "font-size": 2.5,
      "font-weight": 700,
      "text-anchor": "middle"
    }));
    this.svg.appendChild(handleG);

    // 9. Concealed Ceiling Sprinklers
    if (this.layers.sprinklers) {
      for (const sp of room.sprinklers || []) {
        const spG = el("g");
        spG.appendChild(el("circle", {
          cx: sp.x, cy: sp.y, r: 3.2,
          fill: "rgba(185, 56, 44, 0.12)",
          stroke: "#b9382c",
          "stroke-width": 0.65
        }));
        spG.appendChild(el("circle", { cx: sp.x, cy: sp.y, r: 1, fill: "#b9382c" }));
        spG.appendChild(txt(sp.x, sp.y - 4.4, "SPRINKLER*", {
          fill: "#b9382c",
          "font-size": 2.3,
          "font-weight": 700,
          "text-anchor": "middle"
        }));
        this.svg.appendChild(spG);
      }
    }

    // 10. Painter's Tape Floor Coordinates layer
    if (this.layers.tapeGrid) {
      for (const item of scenario.furniture) {
        if (!item.visible) continue;
        this.svg.appendChild(txt(item.x + 1, item.y + 3.2, `(${round1(item.x)},${round1(item.y)})`, {
          fill: "#2c5f9e",
          "font-size": 2.3,
          "font-family": "monospace",
          "font-weight": 700
        }));
      }
    }

    // 11. Live Dimension & Clearance Callouts
    if (this.layers.clearances) {
      // Room overall dimensions
      this._drawDimLine(0, -10, room.back_wall_width, -10, `${room.back_wall_width}" (12' 2")`, "neutral");
      this._drawDimLine(-12, 0, -12, room.depth_to_cutoff, `${room.depth_to_cutoff}"`, "neutral", true);

      const mById = Object.fromEntries(audit.metrics.map((m) => [m.id, m]));

      // Sofa to KALLAX
      if (f.sofa_regular && f.kallax) {
        const yMid = 34;
        this._drawDimLine(
          f.sofa_regular.x + f.sofa_regular.size_x, yMid,
          f.kallax.x, yMid,
          `${round1(audit.raw.sofa_to_shelf)}"`,
          mById.sofa_to_shelf.status
        );
      }
      // Chaise to KALLAX
      if (f.sofa_chaise && f.kallax) {
        if (audit.raw.chaise_shelf_y_overlap > 0) {
          this._drawDimLine(
            f.sofa_chaise.x + f.sofa_chaise.size_x, f.sofa_chaise.y + 1.5,
            f.kallax.x, f.sofa_chaise.y + 1.5,
            `${round1(audit.raw.chaise_to_shelf)}"`,
            mById.chaise_to_shelf.status
          );
        } else {
          const xMid = f.kallax.x + f.kallax.size_x / 2;
          this._drawDimLine(
            xMid, f.kallax.y + f.kallax.size_y,
            xMid, f.sofa_chaise.y,
            `+${round1(-audit.raw.chaise_shelf_y_overlap)}" clear`,
            "pass",
            true
          );
        }
      }
      // KALLAX to Crib
      if (f.kallax && f.crib) {
        this._drawDimLine(
          f.kallax.x + f.kallax.size_x, 25,
          f.crib.x, 25,
          `${round1(audit.raw.shelf_to_crib)}"`,
          mById.shelf_to_crib.status
        );
      }
      // Entry pinch
      if (f.hemnes && f.babyletto && f.babyletto.visible) {
        const x1 = f.hemnes.x + f.hemnes.size_x;
        const y1 = f.hemnes.y;
        const x2 = f.babyletto.x;
        const y2 = Math.min(f.hemnes.y, f.babyletto.y + f.babyletto.size_y);
        this._drawDimLine(x1, y1 - 3, x2, y2 - 3, `${round1(audit.raw.actual_entry_diagonal)}" entry`, mById.entry_pinch.status);
      }
      // Nominal entry at cutoff
      if (f.hemnes) {
        const hx = f.hemnes.x + f.hemnes.size_x;
        this._drawDimLine(hx, room.depth_to_cutoff + 10, room.back_wall_width, room.depth_to_cutoff + 10, `${round1(audit.raw.nominal_entrance)}" open`, mById.nominal_entrance.status);
      }
    }

    if (this.playerPose) {
      this.updatePlayerMarker(this.playerPose);
    }
  }

  _drawDimLine(x1, y1, x2, y2, label, status = "neutral", vertical = false) {
    const colorMap = {
      pass: "#4d7a5c",
      tight: "#b87414",
      conflict: "#b9382c",
      neutral: "#57524b"
    };
    const color = colorMap[status] || colorMap.neutral;
    const g = el("g");
    const attrs = {
      x1, y1, x2, y2,
      stroke: color,
      "stroke-width": 0.75
    };
    if (status !== "neutral") {
      attrs["marker-start"] = `url(#arr-${status})`;
      attrs["marker-end"] = `url(#arr-${status})`;
    }
    g.appendChild(el("line", attrs));

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const pillW = Math.max(10, label.length * 2.15 + 3.5);
    const pillH = 5.2;
    const bg = rect(mx - pillW / 2, my - pillH / 2, pillW, pillH, {
      fill: "#ffffff",
      stroke: color,
      "stroke-width": 0.45,
      rx: 1.8
    });
    const labelEl = txt(mx, my + 1.15, label, {
      fill: color,
      "font-size": 2.9,
      "font-weight": 700,
      "text-anchor": "middle"
    });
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
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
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
