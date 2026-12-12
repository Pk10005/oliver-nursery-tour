/**
 * textures.js — High-Resolution Procedural PBR Texture & Bump/Roughness Engine
 * Generates photographic albedo + tactile bump/roughness maps for:
 *  - Natural white-oak hardwood planks (grain, knots, staggered plank seams + bump map)
 *  - Tactile plaster eggshell wall micro-texture
 *  - Plush bouclé cream linen upholstery (+ micro-weave bump)
 *  - Tailored linen drapery in 5 live designer palettes (+ vertical slub bump)
 *  - 3 designer rug styles (Woven Jute, Cream Plush Wool, Warm Terracotta Kilim)
 *  - Seagrass woven BRANÄS baskets (+ woven bump)
 *  - Dynamic Manhattan limestone skyline (Day / Golden Sunset / Twinkling Night)
 *  - 4 TV display modes (Samsung Frame Gallery Art / Mountain Sunset / Cozy Film / Screen Off)
 *  - Feathered volumetric sunbeams & soft AO contact shadows
 */
import * as THREE from "three";

export const FINISH_PALETTES = {
  curtains: {
    oatmeal: { name: "Warm Oatmeal", hex: "#e1d4c1", swatch: "#d9c8b0" },
    ivory: { name: "Ivory Linen", hex: "#f1ece4", swatch: "#efeae0" },
    sand: { name: "Warm Sand", hex: "#d6c0a4", swatch: "#cfb796" },
    sage: { name: "Soft Sage", hex: "#c9d4c7", swatch: "#b8c7b6" },
    dove: { name: "Dove Gray", hex: "#d6d5d2", swatch: "#c8c6c2" }
  },
  rugs: {
    jute: { name: "Natural Jute", swatch: "#d6c0a2" },
    wool: { name: "Cream Plush Wool", swatch: "#ece6dc" },
    kilim: { name: "Terracotta Kilim", swatch: "#9f4b38" },
    none: { name: "Bare Hardwood", swatch: "#d8bd96" }
  },
  crib: {
    oak: { name: "Natural White Oak", hex: "#caa06f", swatch: "#caa06f" },
    walnut: { name: "Warm Walnut", hex: "#7d5536", swatch: "#7d5536" },
    white: { name: "Matte White", hex: "#f4f2ee", swatch: "#f4f2ee" }
  },
  kallax: {
    white: { name: "Matte White", hex: "#f7f6f2", inner: "#efede8", swatch: "#f7f6f2" },
    white_oak: { name: "White-Stained Oak", hex: "#e3d6c2", inner: "#d7c8b2", swatch: "#e3d6c2" },
    birch: { name: "Warm Birch", hex: "#d8be9a", inner: "#cbb08a", swatch: "#d8be9a" }
  },
  tvMode: {
    off: { name: "Black Screen (Default)" },
    mountain: { name: "Sunset Mountain" },
    cinema: { name: "Cozy Cinema" },
    frame_art: { name: "Frame Gallery Art" }
  }
};

export function createTextureLibrary() {
  const oak = makeRichOakPair();
  const wallBump = makePlasterBump();
  const boucle = makeBouclePair();
  const linenBump = makeLinenBump();
  const basket = makeSeagrassPair();

  const curtainMaps = {};
  for (const [k, v] of Object.entries(FINISH_PALETTES.curtains)) {
    curtainMaps[k] = makeLinenColorMap(v.hex);
  }

  const rugMaps = {
    jute: makeJuteRugTexture(),
    wool: makePlushWoolRugTexture(),
    kilim: makeTerracottaKilimTexture()
  };

  const tvMaps = {
    frame_art: makeFrameArtTVTexture(),
    mountain: makeMountainTVTexture(),
    cinema: makeCinemaTVTexture(),
    off: makeOffTVTexture()
  };

  return {
    oakColor: oak.color,
    oakBump: oak.bump,
    wallBump,
    boucleColor: boucle.color,
    boucleBump: boucle.bump,
    linenBump,
    curtainMaps,
    rugMaps,
    basketColor: basket.color,
    basketBump: basket.bump,
    shadowContact: makeContactShadowTexture(),
    sunbeamAlpha: makeSunbeamTexture(),
    skyline: {
      daytime: makeSkylineTexture("daytime"),
      golden: makeSkylineTexture("golden"),
      evening: makeSkylineTexture("evening")
    },
    tvMaps,
    wallArt: makeEditorialWallArtTexture(),
    nurseryArt: makeNurseryArtTexture()
  };
}

function makeRichOakPair() {
  const w = 1024;
  const h = 1024;
  const cc = document.createElement("canvas");
  cc.width = w; cc.height = h;
  const ctx = cc.getContext("2d");

  const bc = document.createElement("canvas");
  bc.width = w; bc.height = h;
  const bctx = bc.getContext("2d");
  bctx.fillStyle = "#c0c0c0";
  bctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#d9be98";
  ctx.fillRect(0, 0, w, h);

  const planks = 16;
  const pw = w / planks;
  for (let i = 0; i < planks; i++) {
    const x = i * pw;
    const tone = ((i * 53) % 19) - 9;
    const baseR = 216 + tone;
    const baseG = 188 + Math.round(tone * 0.9);
    const baseB = 148 + Math.round(tone * 0.75);
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(x + 1, 0, pw - 2, h);

    // Organic fine wood grain & subtle cathedral rings
    for (let f = 0; f < 28; f++) {
      const fx = x + 2 + ((f * 7 + i * 11) % (pw - 4));
      ctx.fillStyle = f % 3 === 0 ? "rgba(132,96,56,0.085)" : "rgba(248,234,212,0.075)";
      ctx.fillRect(fx, 0, f % 5 === 0 ? 2 : 1, h);
      bctx.fillStyle = f % 3 === 0 ? "rgba(155,155,155,0.45)" : "rgba(210,210,210,0.35)";
      bctx.fillRect(fx, 0, 1, h);
    }

    // Occasional subtle warm wood knot
    if (i % 4 === 1) {
      const ky = ((i * 317) % 780) + 110;
      const kx = x + pw * 0.48;
      const kg = ctx.createRadialGradient(kx, ky, 1, kx, ky, 9);
      kg.addColorStop(0, "rgba(118,82,48,0.45)");
      kg.addColorStop(0.5, "rgba(145,106,66,0.2)");
      kg.addColorStop(1, "rgba(145,106,66,0)");
      ctx.fillStyle = kg;
      ctx.fillRect(kx - 10, ky - 14, 20, 28);
    }

    // Staggered horizontal plank end-joint & vertical bevel grooves
    const jointY = ((i * 227) % 740) + 120;
    ctx.fillStyle = "rgba(96,68,40,0.32)";
    ctx.fillRect(x, jointY, pw, 2);
    ctx.fillRect(x, 0, 1.5, h);

    bctx.fillStyle = "#3a3a3a";
    bctx.fillRect(x, jointY, pw, 2.5);
    bctx.fillRect(x, 0, 2, h);
  }

  const color = new THREE.CanvasTexture(cc);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(3.2, 4.4);
  color.anisotropy = 8;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3.2, 4.4);
  return { color, bump };
}

function makePlasterBump() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    const v = 114 + ((i * 29) % 28);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 4);
  return tex;
}

function makeBouclePair() {
  const cc = document.createElement("canvas");
  cc.width = 256; cc.height = 256;
  const ctx = cc.getContext("2d");
  const bc = document.createElement("canvas");
  bc.width = 256; bc.height = 256;
  const bctx = bc.getContext("2d");

  ctx.fillStyle = "#ede7dd";
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 3) {
    for (let x = 0; x < 256; x += 3) {
      const n = ((x * 17 + y * 31 + (x ^ y) * 7) % 23) - 11;
      ctx.fillStyle = n > 0 ? `rgba(255,252,247,${n * 0.025})` : `rgba(138,124,108,${-n * 0.022})`;
      ctx.fillRect(x, y, 2.5, 2.5);
      const bv = Math.max(40, Math.min(220, 128 + n * 7));
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }
  }
  const color = new THREE.CanvasTexture(cc);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(7, 7);

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(7, 7);
  return { color, bump };
}

function makeLinenColorMap(baseHex) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 2) {
    ctx.fillStyle = x % 4 === 0 ? "rgba(120,104,84,0.11)" : "rgba(255,250,242,0.10)";
    ctx.fillRect(x, 0, 1, 256);
  }
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = y % 9 === 0 ? "rgba(130,114,94,0.09)" : "rgba(255,252,246,0.05)";
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 6);
  return tex;
}

function makeLinenBump() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 2) {
    ctx.fillStyle = x % 4 === 0 ? "#9c9c9c" : "#6c6c6c";
    ctx.fillRect(x, 0, 1, 256);
  }
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = "rgba(165,165,165,0.4)";
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 6);
  return tex;
}

function makeJuteRugTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#c9ae89";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 6) {
    for (let x = 0; x < 256; x += 12) {
      ctx.fillStyle = "rgba(122,88,52,0.28)";
      ctx.fillRect(x + (y % 12 === 0 ? 0 : 6), y, 6, 3);
      ctx.fillStyle = "rgba(248,236,216,0.22)";
      ctx.fillRect(x + (y % 12 === 0 ? 6 : 0), y + 3, 6, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 12);
  return tex;
}

function makePlushWoolRugTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#eee8de";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const v = ((x * 19 + y * 37) % 15) - 7;
      ctx.fillStyle = v > 0 ? "rgba(255,254,250,0.35)" : "rgba(182,172,158,0.16)";
      ctx.fillRect(x, y, 3, 3);
    }
  }
  // Subtle geometric diamond cream tufting
  ctx.strokeStyle = "rgba(190,178,162,0.32)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(128, 0); ctx.lineTo(256, 128); ctx.lineTo(128, 256); ctx.lineTo(0, 128); ctx.closePath();
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 5);
  return tex;
}

function makeTerracottaKilimTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  const blocks = ["#8f3d2e", "#a9523b", "#6e3427", "#c07d59", "#4f2c23"];
  for (let r = 0; r < 4; r++) {
    for (let col = 0; col < 4; col++) {
      ctx.fillStyle = blocks[(r * 3 + col * 2) % blocks.length];
      ctx.fillRect(col * 64, r * 64, 64, 64);
    }
  }
  // Fine horizontal kilim weave lines
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(255,240,225,0.08)" : "rgba(30,15,10,0.08)";
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2.5);
  return tex;
}

function makeSeagrassPair() {
  const cc = document.createElement("canvas");
  cc.width = 128; cc.height = 128;
  const ctx = cc.getContext("2d");
  const bc = document.createElement("canvas");
  bc.width = 128; bc.height = 128;
  const bctx = bc.getContext("2d");

  ctx.fillStyle = "#c8a070";
  ctx.fillRect(0, 0, 128, 128);
  bctx.fillStyle = "#707070";
  bctx.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = "rgba(104,70,36,0.28)";
    ctx.fillRect(0, y, 128, 2);
    bctx.fillStyle = "#353535";
    bctx.fillRect(0, y, 128, 2);
    for (let x = 0; x < 128; x += 16) {
      const sx = x + (y % 16 === 0 ? 0 : 8);
      ctx.fillStyle = "rgba(248,226,192,0.24)";
      ctx.fillRect(sx, y + 2, 8, 5);
      bctx.fillStyle = "#cfcfcf";
      bctx.fillRect(sx, y + 2, 8, 5);
    }
  }
  const color = new THREE.CanvasTexture(cc);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(3, 3);
  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 3);
  return { color, bump };
}

function makeContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  g.addColorStop(0, "rgba(22, 16, 10, 0.86)");
  g.addColorStop(0.65, "rgba(22, 16, 10, 0.36)");
  g.addColorStop(1, "rgba(22, 16, 10, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeSunbeamTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(84, 128, 10, 128, 128, 122);
  g.addColorStop(0, "rgba(255, 255, 255, 0.92)");
  g.addColorStop(0.45, "rgba(255, 255, 255, 0.38)");
  g.addColorStop(0.8, "rgba(255, 255, 255, 0.08)");
  g.addColorStop(1, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function makeSkylineTexture(mode) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 1024;
  const ctx = c.getContext("2d");

  // Rich atmospheric Manhattan sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  if (mode === "evening") {
    grad.addColorStop(0, "#080e1d");
    grad.addColorStop(0.42, "#13203a");
    grad.addColorStop(0.78, "#223352");
    grad.addColorStop(1, "#324360");
  } else if (mode === "golden") {
    grad.addColorStop(0, "#5c7fa8");
    grad.addColorStop(0.38, "#c2927c");
    grad.addColorStop(0.72, "#ebb482");
    grad.addColorStop(1, "#fbe2be");
  } else {
    grad.addColorStop(0, "#9abce0");
    grad.addColorStop(0.55, "#d2e2f2");
    grad.addColorStop(1, "#f2f6fa");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle high-altitude clouds / twilight glow
  if (mode !== "evening") {
    for (let i = 0; i < 6; i++) {
      const cx = 140 + i * 165;
      const cy = 95 + (i % 3) * 48;
      const cg = ctx.createRadialGradient(cx, cy, 12, cx, cy, 150);
      cg.addColorStop(0, mode === "golden" ? "rgba(255,228,186,0.34)" : "rgba(255,255,255,0.42)");
      cg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = cg;
      ctx.fillRect(cx - 150, cy - 80, 300, 160);
    }
  } else {
    // Soft warm Midtown city horizon bounce glow
    const cityGlow = ctx.createRadialGradient(512, 960, 40, 512, 920, 540);
    cityGlow.addColorStop(0, "rgba(255,190,115,0.18)");
    cityGlow.addColorStop(1, "rgba(255,190,115,0)");
    ctx.fillStyle = cityGlow;
    ctx.fillRect(0, 380, 1024, 644);
  }

  // Far Art-Deco terraced skyscraper silhouettes (classic NYC depth)
  const farColor = mode === "evening" ? "#101829" : mode === "golden" ? "#b6988a" : "#c0cbd6";
  ctx.fillStyle = farColor;
  ctx.fillRect(365, 90, 165, 934);
  ctx.fillRect(395, 48, 105, 50);
  ctx.fillRect(435, 18, 25, 36);
  ctx.fillRect(446, 0, 3, 22);
  ctx.fillRect(548, 170, 140, 854);
  ctx.fillRect(572, 130, 92, 46);

  // Helper for classic Manhattan limestone / pre-war architectural facades (matches Paul's real window view!)
  const drawTower = (bx, by, bw, bh, cols, rows, baseCol, trimCol, seed) => {
    // Subtle sunlit / shadowed limestone facade gradient
    const fg = ctx.createLinearGradient(bx, by, bx + bw, by);
    fg.addColorStop(0, baseCol);
    fg.addColorStop(0.85, baseCol);
    fg.addColorStop(1, mode === "evening" ? "#111622" : "rgba(110,100,90,0.92)");
    ctx.fillStyle = fg;
    ctx.fillRect(bx, by, bw, bh);

    // Architectural stone cornice, pilasters, and belt courses
    ctx.fillStyle = trimCol;
    ctx.fillRect(bx - 6, by - 4, bw + 12, 14);
    ctx.fillRect(bx, by + 22, bw, 4);
    ctx.fillRect(bx, by + Math.round(bh * 0.34), bw, 8);
    ctx.fillRect(bx, by + Math.round(bh * 0.68), bw, 6);

    const padX = 24;
    const padY = 44;
    const colW = (bw - padX * 2) / cols;
    const rowH = (bh - padY - 20) / rows;
    const winW = Math.max(14, colW * 0.56);
    const winH = Math.max(22, rowH * 0.60);

    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const wx = bx + padX + col * colW + (colW - winW) * 0.5;
        const wy = by + padY + r * rowH;
        const hVal = Math.abs((r * 37 + col * 19 + seed * 13) % 17);

        // Recessed stone window frame shadow
        ctx.fillStyle = mode === "evening" ? "#0b0f18" : "rgba(65,60,56,0.28)";
        ctx.fillRect(wx - 2, wy - 2, winW + 4, winH + 4);

        if (mode === "evening") {
          const isLit = hVal < 7;
          if (isLit) {
            const warmTop = hVal % 3 === 0 ? "#f9cf8d" : hVal % 3 === 1 ? "#ffe5b8" : "#d9a96d";
            const wg = ctx.createLinearGradient(wx, wy, wx, wy + winH);
            wg.addColorStop(0, warmTop);
            wg.addColorStop(0.55, "#f5c47c");
            wg.addColorStop(1, "#9a6c3c");
            ctx.fillStyle = wg;
            ctx.fillRect(wx, wy, winW, winH);
            // Subtle warm atmospheric halo around lit office/apartment glass
            const glow = ctx.createRadialGradient(wx + winW / 2, wy + winH / 2, 2, wx + winW / 2, wy + winH / 2, winW * 1.1);
            glow.addColorStop(0, "rgba(255,214,148,0.16)");
            glow.addColorStop(1, "rgba(255,214,148,0)");
            ctx.fillStyle = glow;
            ctx.fillRect(wx - winW, wy - winW, winW * 3, winH + winW * 2);
          } else {
            const dg = ctx.createLinearGradient(wx, wy, wx, wy + winH);
            dg.addColorStop(0, "#172236");
            dg.addColorStop(1, "#0d131e");
            ctx.fillStyle = dg;
            ctx.fillRect(wx, wy, winW, winH);
          }
        } else {
          // Daytime / Golden reflective glass with sky reflection & subtle blind
          const dg = ctx.createLinearGradient(wx, wy, wx, wy + winH);
          if (mode === "golden") {
            dg.addColorStop(0, hVal < 5 ? "#d8a984" : "#6c7686");
            dg.addColorStop(1, "#3b434f");
          } else {
            dg.addColorStop(0, hVal < 4 ? "#a8bfd6" : "#6b7d90");
            dg.addColorStop(1, "#3f4e5e");
          }
          ctx.fillStyle = dg;
          ctx.fillRect(wx, wy, winW, winH);
          // Delicate diagonal sky specular streak
          ctx.fillStyle = mode === "golden" ? "rgba(255,226,184,0.22)" : "rgba(255,255,255,0.22)";
          ctx.fillRect(wx + 2, wy + 2, winW * 0.45, winH * 0.35);
        }

        // Authentic NYC double-hung window sash bar & stone sill
        ctx.fillStyle = mode === "evening" ? "rgba(18,22,30,0.72)" : "rgba(235,230,222,0.45)";
        ctx.fillRect(wx, wy + winH * 0.48, winW, 2);
        ctx.fillStyle = mode === "evening" ? "rgba(180,192,214,0.12)" : "rgba(255,252,246,0.58)";
        ctx.fillRect(wx - 2, wy + winH + 1, winW + 4, 3);
      }
    }
  };

  drawTower(
    18, 120, 390, 904, 6, 14,
    mode === "evening" ? "#1d2433" : mode === "golden" ? "#c8a386" : "#d8d0c5",
    mode === "evening" ? "#2a3245" : mode === "golden" ? "#dfc0a3" : "#e9e3da",
    1
  );
  drawTower(
    604, 195, 398, 829, 6, 12,
    mode === "evening" ? "#171d2a" : mode === "golden" ? "#b69076" : "#cac2b7",
    mode === "evening" ? "#252d3e" : mode === "golden" ? "#cfa98d" : "#ded7cd",
    2
  );

  // Subtle exterior atmospheric haze veil for photo depth
  const haze = ctx.createLinearGradient(0, 0, 0, 1024);
  haze.addColorStop(0, "rgba(255,255,255,0)");
  haze.addColorStop(1, mode === "evening" ? "rgba(22,32,52,0.24)" : mode === "golden" ? "rgba(255,214,168,0.18)" : "rgba(244,248,252,0.22)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, 1024, 1024);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFrameArtTVTexture() {
  // Samsung Frame Matte Art Gallery look (high-res archival linen mat + serene Hudson Valley landscape)
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 576;
  const ctx = c.getContext("2d");

  // Archival warm off-white museum mat board
  ctx.fillStyle = "#f4efe6";
  ctx.fillRect(0, 0, 1024, 576);
  // Crisp beveled mat cutout shadow
  ctx.fillStyle = "#d9d1c5";
  ctx.fillRect(62, 46, 900, 484);
  ctx.fillStyle = "#faf7f2";
  ctx.fillRect(66, 50, 892, 476);

  // Painterly sky wash
  const sky = ctx.createLinearGradient(0, 52, 0, 380);
  sky.addColorStop(0, "#dbe0e2");
  sky.addColorStop(0.5, "#ead9c4");
  sky.addColorStop(1, "#f2c89f");
  ctx.fillStyle = sky;
  ctx.fillRect(68, 52, 888, 472);

  // Warm setting sun glow
  const sunG = ctx.createRadialGradient(690, 192, 8, 690, 192, 120);
  sunG.addColorStop(0, "rgba(255,248,232,0.92)");
  sunG.addColorStop(0.35, "rgba(252,226,184,0.45)");
  sunG.addColorStop(1, "rgba(252,226,184,0)");
  ctx.fillStyle = sunG;
  ctx.fillRect(540, 62, 300, 260);

  // Layered misty Hudson Valley / Catskills mountain ridges
  ctx.fillStyle = "#b4a99d";
  ctx.beginPath();
  ctx.moveTo(68, 370); ctx.quadraticCurveTo(270, 232, 495, 294); ctx.quadraticCurveTo(720, 208, 956, 286); ctx.lineTo(956, 524); ctx.lineTo(68, 524);
  ctx.fill();

  ctx.fillStyle = "#829183";
  ctx.beginPath();
  ctx.moveTo(68, 420); ctx.quadraticCurveTo(250, 296, 520, 355); ctx.quadraticCurveTo(745, 295, 956, 368); ctx.lineTo(956, 524); ctx.lineTo(68, 524);
  ctx.fill();

  ctx.fillStyle = "#526358";
  ctx.beginPath();
  ctx.moveTo(68, 465); ctx.quadraticCurveTo(300, 368, 580, 418); ctx.quadraticCurveTo(780, 382, 956, 442); ctx.lineTo(956, 524); ctx.lineTo(68, 524);
  ctx.fill();

  // Serene reflective water ribbon in foreground
  const lake = ctx.createLinearGradient(0, 435, 0, 524);
  lake.addColorStop(0, "rgba(232,208,180,0.85)");
  lake.addColorStop(0.55, "rgba(128,142,138,0.85)");
  lake.addColorStop(1, "rgba(72,84,80,0.92)");
  ctx.fillStyle = lake;
  ctx.fillRect(68, 444, 888, 80);

  // Subtle canvas linen texture grain over painting
  ctx.fillStyle = "rgba(255,250,242,0.04)";
  for (let y = 52; y < 524; y += 4) ctx.fillRect(68, y, 888, 1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeMountainTVTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 288;
  const ctx = c.getContext("2d");
  const sky = ctx.createLinearGradient(0, 0, 0, 175);
  sky.addColorStop(0, "#233957");
  sky.addColorStop(0.55, "#c98355");
  sky.addColorStop(1, "#f7cf92");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 175);
  ctx.fillStyle = "#3c4b5c";
  ctx.beginPath();
  ctx.moveTo(0, 175); ctx.lineTo(120, 74); ctx.lineTo(245, 140); ctx.lineTo(385, 62); ctx.lineTo(512, 150); ctx.lineTo(512, 175);
  ctx.fill();
  ctx.fillStyle = "#222e3d";
  ctx.beginPath();
  ctx.moveTo(0, 175); ctx.lineTo(85, 115); ctx.lineTo(195, 162); ctx.lineTo(320, 96); ctx.lineTo(465, 160); ctx.lineTo(512, 175);
  ctx.fill();
  const lake = ctx.createLinearGradient(0, 175, 0, 288);
  lake.addColorStop(0, "#e6b482");
  lake.addColorStop(0.5, "#5c6878");
  lake.addColorStop(1, "#182433");
  ctx.fillStyle = lake;
  ctx.fillRect(0, 175, 512, 113);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCinemaTVTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 288;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#08090c";
  ctx.fillRect(0, 0, 512, 288);
  const grad = ctx.createLinearGradient(0, 32, 0, 256);
  grad.addColorStop(0, "#15253d");
  grad.addColorStop(0.52, "#355d80");
  grad.addColorStop(0.75, "#e09f6d");
  grad.addColorStop(1, "#132130");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 34, 512, 220);
  ctx.fillStyle = "rgba(255,214,162,0.55)";
  ctx.fillRect(210, 168, 92, 6);
  ctx.fillRect(228, 182, 56, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeOffTVTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 144;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 256, 144);
  g.addColorStop(0, "#0b0c0e");
  g.addColorStop(0.45, "#15171b");
  g.addColorStop(0.55, "#101216");
  g.addColorStop(1, "#08090b");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 144);
  // Subtle diagonal dark OLED glass sheen
  ctx.fillStyle = "rgba(255,255,255,0.025)";
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(140, 0); ctx.lineTo(65, 144); ctx.lineTo(0, 144);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEditorialWallArtTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#faf7f1";
  ctx.fillRect(0, 0, 512, 640);
  ctx.fillStyle = "#efe9de";
  ctx.fillRect(54, 60, 404, 520);
  // Warm Bauhaus organic sun arch & terracotta/sage botanical balance
  ctx.fillStyle = "#c9ab8b";
  ctx.beginPath();
  ctx.arc(256, 290, 118, Math.PI, 0);
  ctx.lineTo(374, 465); ctx.lineTo(138, 465); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e7d4bc";
  ctx.beginPath();
  ctx.arc(256, 232, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6c7f72";
  ctx.beginPath();
  ctx.moveTo(54, 448); ctx.quadraticCurveTo(200, 355, 336, 424); ctx.quadraticCurveTo(410, 394, 458, 430); ctx.lineTo(458, 580); ctx.lineTo(54, 580);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNurseryArtTexture() {
  // Warm Scandinavian storybook nursery print (gentle golden moon, floating clouds & soft sage hills)
  const c = document.createElement("canvas");
  c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#faf7f2";
  ctx.fillRect(0, 0, 512, 640);
  ctx.fillStyle = "#f2ece1";
  ctx.fillRect(52, 58, 408, 524);

  // Soft warm oatmeal-terracotta rainbow arches
  const drawArch = (r, col, w) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(256, 420, r, Math.PI, 0);
    ctx.stroke();
  };
  drawArch(126, "#d7b494", 24);
  drawArch(92, "#c2926e", 24);
  drawArch(58, "#93a594", 24);

  // Warm golden sun / moon + delicate tiny stars
  ctx.fillStyle = "#dfba7d";
  ctx.beginPath();
  ctx.arc(348, 165, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f2ece1";
  ctx.beginPath();
  ctx.arc(364, 155, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#d1b287";
  for (const [sx, sy, sr] of [[156, 152, 4], [198, 198, 3], [278, 134, 4], [134, 240, 3], [386, 232, 3.5]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft sage hill base
  ctx.fillStyle = "#b7c4b4";
  ctx.beginPath();
  ctx.moveTo(52, 468); ctx.quadraticCurveTo(256, 412, 460, 476); ctx.lineTo(460, 582); ctx.lineTo(52, 582);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
