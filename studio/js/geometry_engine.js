/**
 * geometry_engine.js
 * Pure spatial-math, collision, clearance, safe-sleep, TV viewing angle,
 * curtain track calculator, and KALLAX storage volume engine.
 * Single source of truth for both 2D and 3D views.
 */

export function getActiveScenario(state) {
  return state.scenarios[state.meta.active_scenario];
}

export function getFurnitureMap(scenario) {
  const map = {};
  for (const item of scenario.furniture) {
    map[item.id] = item;
  }
  return map;
}

export function rectsOverlap(a, b, eps = 0.001) {
  return (
    a.x < b.x + b.size_x - eps &&
    a.x + a.size_x > b.x + eps &&
    a.y < b.y + b.size_y - eps &&
    a.y + a.size_y > b.y + eps
  );
}

export function rectDistance(a, b) {
  const dx = Math.max(0, Math.max(b.x - (a.x + a.size_x), a.x - (b.x + b.size_x)));
  const dy = Math.max(0, Math.max(b.y - (a.y + a.size_y), a.y - (b.y + b.size_y)));
  return Math.hypot(dx, dy);
}

export function getDrawerRect(item) {
  if (!item.visible || !item.drawer_side || !item.drawer_pullout) return null;
  const p = item.drawer_pullout;
  if (item.drawer_side === "left") {
    return { x: item.x - p, y: item.y, size_x: p, size_y: item.size_y, owner: item.id, label: item.label };
  }
  if (item.drawer_side === "right") {
    return { x: item.x + item.size_x, y: item.y, size_x: p, size_y: item.size_y, owner: item.id, label: item.label };
  }
  if (item.drawer_side === "bottom") {
    return { x: item.x, y: item.y + item.size_y, size_x: item.size_x, size_y: p, owner: item.id, label: item.label };
  }
  if (item.drawer_side === "top") {
    return { x: item.x, y: item.y - p, size_x: item.size_x, size_y: p, owner: item.id, label: item.label };
  }
  return null;
}

export function computeCurtainSpec(state) {
  const scenario = getActiveScenario(state);
  const f = getFurnitureMap(scenario);
  const room = state.room;
  const curtain = state.curtain;
  const kallax = f.kallax;
  const crib = f.crib;

  // Support relocating the curtained nursery anywhere in the room:
  // "right" (Back-Right L), "left" (Back-Left By Window L), "window_u" (Window U-Nook), "straight" (Wall-to-Wall)
  let side = scenario.curtain_side;
  if (!side) {
    if (crib && crib.visible && kallax && kallax.visible) {
      side = (crib.x + crib.size_x / 2) < (kallax.x + kallax.size_x / 2) ? "left" : "right";
    } else if (crib && crib.visible) {
      side = (crib.x + crib.size_x / 2) < (room.back_wall_width / 2) ? "left" : "right";
    } else {
      side = "right";
    }
  }

  let trackX = scenario.curtain_track_x;
  if (typeof trackX !== "number" || isNaN(trackX)) {
    if (side === "window_u") {
      trackX = 56;
    } else if (kallax && kallax.visible) {
      trackX = side === "left"
        ? Math.max(12, kallax.x - (curtain.offset_from_kallax_right || 2.5))
        : Math.min(room.back_wall_width - 12, kallax.x + kallax.size_x + (curtain.offset_from_kallax_right || 2.5));
    } else {
      trackX = side === "left" ? 52 : 93.875;
    }
  }
  trackX = Math.max(12, Math.min(room.back_wall_width - 12, trackX));

  const frontY = scenario.curtain_front_y ?? curtain.front_return_y ?? 110;
  const backY = side === "window_u"
    ? Math.max(0, Math.min(frontY - 24, scenario.curtain_back_y ?? 16))
    : 0;
  const r = curtain.corner_radius || 6;

  let legA, legB, totalRun;
  if (side === "straight") {
    legA = 0;
    legB = room.back_wall_width;
    totalRun = room.back_wall_width;
  } else if (side === "window_u") {
    legA = Math.max(20, frontY - backY); // vertical depth parallel to window
    legB = Math.max(20, trackX);         // each horizontal return to x=0 window wall
    totalRun = (legA - 2 * r) + 2 * (legB - r) + Math.PI * r;
  } else {
    legA = Math.max(20, frontY); // back wall y=0 to corner y=frontY
    legB = side === "left"
      ? Math.max(20, trackX) // corner x=trackX to LEFT window wall (x=0)
      : Math.max(20, room.back_wall_width - trackX); // corner x=trackX to RIGHT wall (x=146)
    totalRun = (legA - r) + (legB - r) + (Math.PI * 0.5 * r);
  }

  const fullness = curtain.fullness_multiplier || 1.85;
  const flatFabricWidth = totalRun * fullness;
  const panelCount = flatFabricWidth <= 200 ? 4 : 5;
  const panelWidth = flatFabricWidth / panelCount;
  const estimatedStackback = Math.round(totalRun * 0.17 * 10) / 10;

  const dropLength = Math.max(
    60,
    room.ceiling_height - (curtain.ceiling_clearance_in || 1.25) - (curtain.floor_clearance_in || 0.75)
  );

  // Check distance from curtain track to crib perimeter across all 4 layouts
  let cribToTrackX = null;
  let cribToTrackFrontY = null;
  if (crib && crib.visible) {
    if (side === "left" || side === "window_u") {
      cribToTrackX = trackX - (crib.x + crib.size_x);
    } else if (side === "right") {
      cribToTrackX = crib.x - trackX;
    }
    cribToTrackFrontY = frontY - (crib.y + crib.size_y);
  }

  // Check sprinkler proximity to curtain track
  const sprinklerAlerts = [];
  for (const sp of room.sprinklers || []) {
    let minDist = 999;
    let insideNursery = false;
    if (side === "straight") {
      minDist = Math.abs(sp.y - frontY);
      insideNursery = sp.y < frontY;
    } else if (side === "window_u") {
      const dyA = sp.y < backY ? backY - sp.y : sp.y > frontY ? sp.y - frontY : 0;
      const distA = Math.hypot(sp.x - trackX, dyA);
      const dxTop = sp.x > trackX ? sp.x - trackX : 0;
      const distTop = Math.hypot(dxTop, sp.y - backY);
      const distBot = Math.hypot(dxTop, sp.y - frontY);
      minDist = Math.min(distA, distTop, distBot);
      insideNursery = sp.x < trackX && sp.y > backY && sp.y < frontY;
    } else {
      const dyA = sp.y < 0 ? -sp.y : sp.y > frontY ? sp.y - frontY : 0;
      const distA = Math.hypot(sp.x - trackX, dyA);
      const minBx = side === "left" ? 0 : trackX;
      const maxBx = side === "left" ? trackX : room.back_wall_width;
      const dxB = sp.x < minBx ? minBx - sp.x : sp.x > maxBx ? sp.x - maxBx : 0;
      const distB = Math.hypot(dxB, sp.y - frontY);
      minDist = Math.min(distA, distB);
      insideNursery = side === "left"
        ? (sp.x < trackX && sp.y < frontY)
        : (sp.x > trackX && sp.y < frontY);
    }
    sprinklerAlerts.push({
      id: sp.id,
      label: sp.label,
      minDist: round1(minDist),
      insideNursery,
      needsMeshWarning: minDist < 18 || insideNursery
    });
  }

  return {
    side,
    trackX: round2(trackX),
    backY: round2(backY),
    frontY: round2(frontY),
    legA: round2(legA),
    legB: round2(legB),
    cornerRadius: r,
    totalRun: round1(totalRun),
    flatFabricWidth: Math.round(flatFabricWidth),
    panelCount,
    panelWidth: Math.round(panelWidth),
    estimatedStackback,
    dropLength: round2(dropLength),
    cribToTrackX: cribToTrackX !== null ? round2(cribToTrackX) : null,
    cribToTrackFrontY: cribToTrackFrontY !== null ? round2(cribToTrackFrontY) : null,
    sprinklerAlerts
  };
}

export function computeStorageAudit(state) {
  const scenario = getActiveScenario(state);
  const f = getFurnitureMap(scenario);
  const cfg = state.kallax_config;
  const audit = state.storage_audit;
  const is3x4 = scenario.kallax_variant === "kallax_3x4";
  const is4x4 = scenario.kallax_variant === "kallax_4x4";
  const cols = is3x4 ? 3 : is4x4 ? 4 : 5;
  const rows = is3x4 ? 4 : is4x4 ? 4 : 5;
  const totalCubbies = cols * rows;

  const counts = { open: 0, drawers_2: 0, door: 0, basket: 0 };
  let totalUsableCuIn = 0;
  let closedUsableCuIn = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Map index into 5x5 array nicely
      const idx = r * 5 + c;
      const type = cfg.cubbies[idx] || "open";
      counts[type] = (counts[type] || 0) + 1;
      const vol = audit.insert_usable_cu_in[type] || 1350;
      totalUsableCuIn += vol;
      if (type !== "open") closedUsableCuIn += vol;
    }
  }

  const coffeeVisible = f.coffee_table && f.coffee_table.visible;
  const targetNeedCuIn =
    audit.retiring_tv_console_cu_in +
    (coffeeVisible ? 0 : audit.optional_coffee_table_cu_in) +
    audit.newborn_gear_needed_cu_in;

  // Live-verified IKEA US pricing (Dec 2026)
  const unitPrice = is3x4 ? 140 : is4x4 ? 180 : 249;
  const insertCost = counts.drawers_2 * 25 + counts.door * 20 + counts.basket * 25;

  return {
    variantLabel: is3x4 ? "KALLAX 3×4 (12 cubbies)" : is4x4 ? "KALLAX 4×4 (16 cubbies)" : "KALLAX 5×5 (25 cubbies)",
    cols,
    rows,
    totalCubbies,
    counts,
    totalUsableCuIn,
    closedUsableCuIn,
    targetNeedCuIn,
    coveragePct: Math.round((totalUsableCuIn / targetNeedCuIn) * 100),
    closedCoveragePct: Math.round((closedUsableCuIn / targetNeedCuIn) * 100),
    unitPrice,
    insertCost,
    totalKallaxEstCost: unitPrice + insertCost
  };
}

export function auditLayout(state) {
  const scenario = getActiveScenario(state);
  const f = getFurnitureMap(scenario);
  const room = state.room;
  const visibleItems = scenario.furniture.filter((i) => i.visible);

  // 1. Exact pair collisions
  const collisions = [];
  for (let i = 0; i < visibleItems.length; i++) {
    for (let j = i + 1; j < visibleItems.length; j++) {
      const a = visibleItems[i];
      const b = visibleItems[j];
      // Sofa regular and chaise touch by design
      if (a.group === "sectional" && b.group === "sectional") continue;
      if (rectsOverlap(a, b, 0.05)) {
        collisions.push({
          a: a.id,
          b: b.id,
          label: `${a.label} overlaps ${b.label}`
        });
      }
    }
  }

  // 2. Drawer interference checks
  const drawerConflicts = [];
  for (const item of visibleItems) {
    const dr = getDrawerRect(item);
    if (!dr) continue;
    for (const other of visibleItems) {
      if (other.id === item.id) continue;
      if (rectsOverlap(dr, other, 0.1)) {
        drawerConflicts.push({
          owner: item.id,
          blocker: other.id,
          label: `${item.label} drawers collide with ${other.label}`
        });
      }
    }
  }

  // 3. Audited key clearances (matching PROJECT_CONTEXT.md Section 7)
  const sofa = f.sofa_regular;
  const chaise = f.sofa_chaise;
  const kallax = f.kallax;
  const crib = f.crib;
  const babyletto = f.babyletto;
  const lamp = f.lamp_table;
  const hemnes = f.hemnes;
  const coffee = f.coffee_table;

  const sectionalLen = sofa && chaise
    ? Math.max((chaise.y + chaise.size_y) - Math.min(sofa.y, chaise.y), (sofa.y + sofa.size_y) - Math.min(sofa.y, chaise.y))
    : 106;
  const sofaLengthSpare = round3(room.depth_to_cutoff - sectionalLen);

  // Direction-aware horizontal aisles (handles BOTH classic right-nursery AND flipped left-window-nursery layouts!)
  const sofaIsRightOfShelf = sofa && kallax && (sofa.x + sofa.size_x / 2) > (kallax.x + kallax.size_x / 2);
  const cribIsLeftOfShelf = crib && kallax && (crib.x + crib.size_x / 2) < (kallax.x + kallax.size_x / 2);

  const sofaToShelf = sofa && kallax
    ? round3(sofaIsRightOfShelf ? (sofa.x - (kallax.x + kallax.size_x)) : (kallax.x - (sofa.x + sofa.size_x)))
    : null;
  const chaiseToShelf = chaise && kallax
    ? round3(sofaIsRightOfShelf ? (chaise.x - (kallax.x + kallax.size_x)) : (kallax.x - (chaise.x + chaise.size_x)))
    : null;
  const chaiseShelfYOverlap = chaise && kallax
    ? round3(Math.min(kallax.y + kallax.size_y, chaise.y + chaise.size_y) - Math.max(kallax.y, chaise.y))
    : 0;
  const shelfToCrib = kallax && crib
    ? round3(cribIsLeftOfShelf ? (kallax.x - (crib.x + crib.size_x)) : (crib.x - (kallax.x + kallax.size_x)))
    : null;
  const cribEndToBabyletto = crib && babyletto ? round3(babyletto.y - (crib.y + crib.size_y)) : null;
  const shelfEndToCutoff = kallax ? round3(room.depth_to_cutoff - (kallax.y + kallax.size_y)) : null;

  // Nominal entrance at boundary: right wall minus (HEMNES right edge)
  const hemnesRight = hemnes ? hemnes.x + hemnes.size_x : 105;
  const nominalEntrance = round3(room.back_wall_width - hemnesRight);
  const babylettoOnRight = babyletto && babyletto.visible && (babyletto.x + babyletto.size_x / 2) > room.back_wall_width * 0.5;
  const babylettoDepth = babylettoOnRight ? babyletto.size_x : 0;
  const modeledEntryPinch = round3(nominalEntrance - babylettoDepth);

  // Actual diagonal pinch between HEMNES top-right corner and Babyletto (or full nominal entrance when Babyletto is on left wall)
  let actualEntryDiagonal = modeledEntryPinch;
  if (hemnes && babylettoOnRight) {
    const dx = Math.max(0, babyletto.x - (hemnes.x + hemnes.size_x));
    const dy = Math.max(0, hemnes.y - (babyletto.y + babyletto.size_y));
    actualEntryDiagonal = round2(Math.hypot(dx, dy));
  } else {
    actualEntryDiagonal = nominalEntrance;
  }

  // Kitchen intrusion check relative to baseline living-face edge (y=110)
  // If cutoff_reference_edge === "kitchen_face", HEMNES extending past y=110 exceeds boundary by its depth!
  let kitchenIntrusion = 0;
  if (hemnes) {
    if (room.cutoff_reference_edge === "living_face") {
      kitchenIntrusion = round2(Math.max(0, hemnes.y - room.depth_to_cutoff));
    } else {
      kitchenIntrusion = round2(Math.max(0, (hemnes.y + hemnes.size_y) - room.depth_to_cutoff));
    }
  }

  // Coffee table clearance if visible
  let coffeeTotalSide = null;
  let coffeeSofaGap = null;
  let coffeeShelfGap = null;
  if (coffee && coffee.visible && sofa && kallax) {
    coffeeSofaGap = round2(coffee.x - (sofa.x + sofa.size_x));
    coffeeShelfGap = round2(kallax.x - (coffee.x + coffee.size_x));
    coffeeTotalSide = round2(sofaToShelf - coffee.size_x);
  }

  // TV viewing angle check from regular sofa center & chaise center (accounts for live arm pull-out & swivel!)
  const tv = state.tv;
  const tvX = tv.x_center;
  const tvY = Math.max(3, tv.arm_extension_in || 10);
  const swivelRad = ((tv.swivel_angle_deg || 0) * Math.PI) / 180;
  const halfTvProjX = (tv.width / 2) * Math.cos(swivelRad);
  const halfTvProjY = (tv.width / 2) * Math.abs(Math.sin(swivelRad));
  const tvBackClear = round1(tvY - halfTvProjY);
  const sofaEyeX = sofa ? sofa.x + 22 : 22;
  const sofaEyeY = sofa ? sofa.y + sofa.size_y / 2 : 35;
  const chaiseEyeX = chaise ? chaise.x + 38 : 38;
  const chaiseEyeY = chaise ? chaise.y + chaise.size_y / 2 : 88;
  const sofaViewAngle = round1((Math.atan2(Math.abs(sofaEyeX - tvX), Math.max(1, sofaEyeY - tvY)) * 180) / Math.PI);
  const chaiseViewAngle = round1((Math.atan2(Math.abs(chaiseEyeX - tvX), Math.max(1, chaiseEyeY - tvY)) * 180) / Math.PI);
  const tvHitsKallax = kallax && (tvX + halfTvProjX > kallax.x - 1.5);
  const tvHitsBackWall = tvBackClear < 0.5;

  // Curtain & Safe Sleep Check
  const curtainSpec = computeCurtainSpec(state);
  const cribReachIssues = [];
  if (curtainSpec.cribToTrackX !== null && curtainSpec.cribToTrackX < 24) {
    cribReachIssues.push(`Curtain side track is ${curtainSpec.cribToTrackX}" from crib (target ≥24–36" to prevent infant pulling fabric).`);
  }
  if (curtainSpec.cribToTrackFrontY !== null && curtainSpec.cribToTrackFrontY < 18) {
    cribReachIssues.push(`Front curtain return is ${curtainSpec.cribToTrackFrontY}" from crib foot (tight; verify out of reach).`);
  }
  if (shelfToCrib !== null && shelfToCrib < 24) {
    cribReachIssues.push(`KALLAX is ${shelfToCrib}" from crib (<24" adult access aisle).`);
  }

  // Structured checklist metrics for UI
  const metrics = [
    {
      id: "sofa_length_spare",
      label: "Sofa Fit (Front-to-Back)",
      value: sofaLengthSpare,
      unit: '"',
      formula: `${room.depth_to_cutoff} − ${sectionalLen}`,
      status: sofaLengthSpare >= 2 ? "pass" : sofaLengthSpare >= 0 ? "tight" : "conflict",
      note: sofaLengthSpare >= 2 ? "Fits with ~2\" margin each end; check baseboards." : "Tight against cutoff; verify real wall depth."
    },
    {
      id: "sofa_to_shelf",
      label: "Sofa to KALLAX Aisle",
      value: sofaToShelf,
      unit: '"',
      formula: `${kallax.x} − ${sofa.x + sofa.size_x}`,
      status: sofaToShelf >= 32 ? "pass" : sofaToShelf >= 24 ? "tight" : "conflict",
      note: coffee && coffee.visible
        ? `Coffee table consumes ${coffee.size_x}\" (leaves only ${coffeeSofaGap}\" + ${coffeeShelfGap}\").`
        : "Good seating & KALLAX drawer-opening clearance."
    },
    {
      id: "chaise_to_shelf",
      label: "Chaise to KALLAX Gap",
      value: chaiseShelfYOverlap > 0 ? chaiseToShelf : round2(Math.hypot(Math.max(0, chaiseToShelf), Math.abs(chaiseShelfYOverlap))),
      rawGap: chaiseToShelf,
      overlapY: chaiseShelfYOverlap,
      unit: '"',
      formula: chaiseShelfYOverlap > 0
        ? `Overlap ${chaiseShelfYOverlap}" in Y → ${chaiseToShelf}" gap`
        : `Zero Y-overlap (+${round2(-chaiseShelfYOverlap)}" clear ahead of chaise!)`,
      status: chaiseShelfYOverlap <= 0 ? "pass" : chaiseToShelf >= 24 ? "pass" : "conflict",
      note: chaiseShelfYOverlap <= 0
        ? "Zero chaise-to-shelf pinch — clean open transition!"
        : `Pinch point (${chaiseShelfYOverlap}\" longitudinal overlap). Not a primary walkway.`
    },
    {
      id: "shelf_to_crib",
      label: "KALLAX to Crib Aisle",
      value: shelfToCrib,
      unit: '"',
      formula: `${crib.x} − ${round3(kallax.x + kallax.size_x)}`,
      status: shelfToCrib >= 28 ? "pass" : shelfToCrib >= 24 ? "tight" : "conflict",
      note: "Adult crib-access zone (subtract ~2.5\" for curtain track & fabric)."
    },
    {
      id: "crib_end_to_babyletto",
      label: "Crib End to Babyletto",
      value: cribEndToBabyletto,
      unit: '"',
      formula: `${babyletto.y} − ${crib.y + crib.size_y}`,
      status: cribEndToBabyletto >= 18 ? "pass" : cribEndToBabyletto >= 12 ? "tight" : "conflict",
      note: "Separation between crib foot and white dresser along right wall."
    },
    {
      id: "shelf_end_to_cutoff",
      label: "KALLAX End to Cutoff",
      value: shelfEndToCutoff,
      unit: '"',
      formula: `${room.depth_to_cutoff} − ${round3(kallax.y + kallax.size_y)}`,
      status: shelfEndToCutoff >= 42 ? "pass" : shelfEndToCutoff >= 34 ? "tight" : "conflict",
      note: "Foyer turning depth between KALLAX front and HEMNES."
    },
    {
      id: "nominal_entrance",
      label: "Nominal Entry (HEMNES → Wall)",
      value: nominalEntrance,
      unit: '"',
      formula: `${room.back_wall_width} − ${hemnesRight}`,
      status: nominalEntrance >= 36 ? "pass" : nominalEntrance >= 30 ? "tight" : "conflict",
      note: "Clear opening at y=110 before Babyletto projection."
    },
    {
      id: "entry_pinch",
      label: "Entry Pinch (HEMNES ↔ Babyletto)",
      value: actualEntryDiagonal,
      modeledFlat: modeledEntryPinch,
      unit: '"',
      formula: actualEntryDiagonal > modeledEntryPinch + 0.5
        ? `Staggered diagonal ${actualEntryDiagonal}" (flat ${modeledEntryPinch}")`
        : `${nominalEntrance} − ${babylettoDepth} = ${modeledEntryPinch}"`,
      status: actualEntryDiagonal >= 30 ? "pass" : actualEntryDiagonal >= 25 ? "tight" : "conflict",
      note: actualEntryDiagonal >= 30
        ? "Comfortable carrying width for adult holding baby."
        : "Tight turn carrying infant; test with painter's tape or widen entry."
    },
    {
      id: "kitchen_intrusion",
      label: "Extra Kitchen Intrusion",
      value: kitchenIntrusion,
      unit: '"',
      formula: `Limit ≤ ${room.max_additional_kitchen_intrusion}" (${room.cutoff_reference_edge === "living_face" ? "living-face ref" : "kitchen-face ref"})`,
      status: kitchenIntrusion <= room.max_additional_kitchen_intrusion ? "pass" : "conflict",
      note: room.cutoff_reference_edge === "living_face"
        ? "Within 6\" cap IF y=110 is HEMNES living-facing edge. Confirm on site!"
        : "EXCEEDS 6\" cap if y=110 is kitchen-facing edge — must verify with tape!"
    }
  ];

  const summary = {
    pass: metrics.filter((m) => m.status === "pass").length,
    tight: metrics.filter((m) => m.status === "tight").length,
    conflict: metrics.filter((m) => m.status === "conflict").length + collisions.length + drawerConflicts.length
  };

  return {
    collisions,
    drawerConflicts,
    metrics,
    summary,
    raw: {
      sofa_length_spare: sofaLengthSpare,
      sofa_to_shelf: sofaToShelf,
      chaise_to_shelf: chaiseToShelf,
      chaise_shelf_y_overlap: chaiseShelfYOverlap,
      shelf_to_crib: shelfToCrib,
      crib_end_to_babyletto: cribEndToBabyletto,
      shelf_end_to_cutoff: shelfEndToCutoff,
      nominal_entrance: nominalEntrance,
      estimated_entrance_pinch: modeledEntryPinch,
      actual_entry_diagonal: actualEntryDiagonal,
      coffee_table_total_side_clearance: coffeeTotalSide ?? round3(sofaToShelf - 24),
      kitchen_intrusion: kitchenIntrusion
    },
    tvAudit: {
      sofaViewAngle,
      chaiseViewAngle,
      tvHitsKallax,
      tvHitsBackWall,
      tvBackClear,
      swivelCoversSofa: Math.abs(tv.swivel_angle_deg) >= Math.min(25, sofaViewAngle - 10)
    },
    curtainSpec,
    cribReachIssues
  };
}

export function ensureFinishes(state) {
  if (!state.finishes) {
    state.finishes = {
      curtains: "oatmeal",
      rug: "jute",
      crib: "oak",
      kallax: "white",
      tvMode: "off"
    };
  }
  if (state.tv) {
    if (!state.tv.wall) state.tv.wall = "back";
    if (typeof state.tv.tilt_angle_deg !== "number") state.tv.tilt_angle_deg = 0;
  }
  return state.finishes;
}

export function compareAllScenarios(state) {
  const savedActive = state.meta.active_scenario;
  const rows = [];
  for (const [id, sc] of Object.entries(state.scenarios)) {
    state.meta.active_scenario = id;
    const audit = auditLayout(state);
    const storage = computeStorageAudit(state);
    const f = getFurnitureMap(sc);
    const babylettoInside = f.babyletto && f.babyletto.visible
      ? (audit.curtainSpec.side === "left"
          ? (f.babyletto.x + f.babyletto.size_x <= audit.curtainSpec.trackX + 2 && f.babyletto.y + f.babyletto.size_y <= audit.curtainSpec.frontY + 2)
          : (f.babyletto.x >= audit.curtainSpec.trackX - 2 && f.babyletto.y + f.babyletto.size_y <= audit.curtainSpec.frontY + 2))
      : false;
    rows.push({
      id,
      name: sc.name,
      description: sc.description || "",
      active: id === savedActive,
      pass: audit.summary.pass,
      tight: audit.summary.tight,
      conflict: audit.summary.conflict,
      entryDiag: audit.raw.actual_entry_diagonal,
      chaiseOverlap: audit.raw.chaise_shelf_y_overlap,
      cribAisle: audit.raw.shelf_to_crib,
      kallaxLabel: storage.variantLabel,
      storagePct: storage.coveragePct,
      estKallaxCost: storage.totalKallaxEstCost,
      babylettoInside,
      coffeeKept: !!(f.coffee_table && f.coffee_table.visible),
      curtainSide: audit.curtainSpec.side
    });
  }
  state.meta.active_scenario = savedActive;
  return rows;
}

function round1(n) { return Math.round(n * 10) / 10; }
function round2(n) { return Math.round(n * 100) / 100; }
function round3(n) { return Math.round(n * 1000) / 1000; }
