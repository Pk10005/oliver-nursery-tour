/**
 * viewer_3d.js — Enterprise Architectural PBR Walkthrough Engine
 * Features:
 *  - PMREM RoomEnvironment + EffectComposer + subtle UnrealBloomPass + OutputPass
 *  - Real PBR bump/roughness maps (oak planks, plaster walls, bouclé, linen, seagrass)
 *  - Live Finish Palettes (5 curtain fabrics, 4 rugs, 3 crib woods, 3 KALLAX finishes, 4 TV modes)
 *  - Shaker-paneled 8-drawer HEMNES, fluted oak lamp table + glowing gourd lamp,
 *    sculpted bouclé sectional + knit throw, contoured Babyletto changing pad + baby monitor,
 *    KALLAX warm LED gallery accents, under-cabinet kitchen LEDs, 100-seg S-fold curtains
 *  - Multi-wall folding dual-stage articulating TV mount (Back / Right / Left wall)
 *  - 5-Chapter Narrated Cinema Story Tour that live-animates curtains closing + Evening mood!
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { getActiveScenario, getFurnitureMap, getDrawerRect, ensureFinishes } from "./geometry_engine.js";
import { createTextureLibrary, FINISH_PALETTES } from "./textures.js";

const STORY_CHAPTERS = [
  {
    tStart: 0, tEnd: 5.5,
    title: "Chapter 1 · Kitchen Arrival",
    subtitle: "Stepping into the 146\" × 110\" space across the black HEMNES divider — warm oak floors, natural NYC daylight, and open sightlines.",
    light: "daytime", curtainTarget: 82
  },
  {
    tStart: 5.5, tEnd: 11.5,
    title: "Chapter 2 · Living Room Lounge",
    subtitle: "The full 106\" West Elm sectional stays completely intact along the high-rise window, facing a sleek articulating Frame-mode TV & KALLAX storage wall.",
    light: "golden", curtainTarget: 82
  },
  {
    tStart: 11.5, tEnd: 18.5,
    title: "Chapter 3 · Evening Privacy in Motion",
    subtitle: "Watch the ceiling-mounted oatmeal linen curtains glide smoothly closed as evening settles — sheltering Oliver's nook while parents enjoy the living room.",
    light: "evening", curtainTarget: 0
  },
  {
    tStart: 18.5, tEnd: 24.5,
    title: "Chapter 4 · Inside Oliver's Nursery",
    subtitle: "Stepping past the white 6-drawer Babyletto changing station right up to the bare, AAP safe-sleep oak crib — peaceful, breathable, and within easy reach.",
    light: "daytime", curtainTarget: 88
  },
  {
    tStart: 24.5, tEnd: 29.0,
    title: "Chapter 5 · Open Flow & Flexibility",
    subtitle: "Looking back toward the kitchen & living zone. Try the live finish swatches, drag the curtain slider, or explore every saved layout scenario.",
    light: "daytime", curtainTarget: 88
  }
];

export class Viewer3D {
  constructor(containerEl, onPlayerMove = null, onTourUpdate = null) {
    this.container = containerEl;
    this.onPlayerMove = onPlayerMove;
    this.onTourUpdate = onTourUpdate;

    this.mode = "walk";
    this.walkFov = 60; // 60° (1x), 78° (0.7x), 96° (0.5x ultra-wide iPhone POV)
    this.lightingMode = "daytime";
    this.showXray = false;
    this.carryingBaby = false;
    this.eyeHeight = 64;
    this.tourActive = false;
    this.tourT = 0;
    this._lastTourChapter = -1;
    this._lastAnimatedOpenPct = null;
    this._glide = null;
    this._useComposer = false;

    this.player = {
      x: 74,
      z: 162,
      yaw: 0.0,
      pitch: -0.06,
      bobPhase: 0,
      pinchAlert: null
    };

    this.keys = new Set();
    this.isPointerDragging = false;
    this.lastMouse = { x: 0, y: 0 };
    this.colliders = [];
    this._state = null;
    this._audit = null;
    this._clock = new THREE.Clock();

    this.sceneGroup = new THREE.Group();
    this.ceilingGroup = new THREE.Group();
    this.curtainGroup = new THREE.Group();
    this.xrayGroup = new THREE.Group();
    this.sunbeamGroup = new THREE.Group();

    this.tex = createTextureLibrary();
    this._initRenderer();
    this._initLights();

    this.scene.add(this.sceneGroup);
    this.scene.add(this.ceilingGroup);
    this.scene.add(this.curtainGroup);
    this.scene.add(this.sunbeamGroup);
    this.scene.add(this.xrayGroup);

    this._bindControls();
    this.setLightingMode("daytime");
    this.setMode("walk");
    this._animate();
    window.addEventListener("resize", () => this.resize());
  }

  _initRenderer() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xebe5dc);
    this.scene.fog = new THREE.Fog(0xebe5dc, 380, 760);

    const w = this.container.clientWidth || 640;
    const h = this.container.clientHeight || 480;
    this.camera = new THREE.PerspectiveCamera(60, w / h, 1.0, 1400);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this._envRT.texture;
    this.scene.environmentIntensity = 0.44;
    pmrem.dispose();

    // Subtle Architectural Post-Processing (Filmic Bloom for lamps, evening skyline, shelf LEDs)
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.14, 0.55, 0.91);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this._useComposer = true;
    } catch {
      this._useComposer = false;
    }

    this.container.innerHTML = "";
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 380;
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xfffcf6, 0xc7b79e, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.75);
    this.sunLight.position.set(-85, 112, 58);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 420;
    this.sunLight.shadow.camera.left = -165;
    this.sunLight.shadow.camera.right = 165;
    this.sunLight.shadow.camera.top = 165;
    this.sunLight.shadow.camera.bottom = -165;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);

    this.windowFill = new THREE.PointLight(0xeef5ff, 0.6, 230, 1.5);
    this.windowFill.position.set(16, 62, 50);
    this.scene.add(this.windowFill);

    this.lampLight = new THREE.PointLight(0xffc97d, 0.7, 200, 1.45);
    this.lampLight.position.set(27, 42, 120);
    this.scene.add(this.lampLight);

    this.kitchenLight = new THREE.PointLight(0xfff1dc, 0.48, 240, 1.5);
    this.kitchenLight.position.set(92, 92, 168);
    this.scene.add(this.kitchenLight);

    this.underCabLight = new THREE.PointLight(0xffd8a3, 0.35, 110, 1.7);
    this.underCabLight.position.set(148, 52, 182);
    this.scene.add(this.underCabLight);

    this.nurseryLight = new THREE.PointLight(0xffe1b8, 0.34, 130, 1.7);
    this.nurseryLight.position.set(126, 76, 36);
    this.scene.add(this.nurseryLight);

    this.shelfAccentLight = new THREE.PointLight(0xffcc88, 0.12, 105, 1.7);
    this.shelfAccentLight.position.set(70, 58, 38);
    this.scene.add(this.shelfAccentLight);

    this.tvLight = new THREE.PointLight(0x98bde6, 0.08, 115, 1.6);
    this.tvLight.position.set(38, 52, 14);
    this.scene.add(this.tvLight);
  }

  _bindControls() {
    const dom = this.renderer.domElement;

    window.addEventListener("keydown", (e) => {
      if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
        this.keys.add(k);
        if (this.mode === "walk" && k.startsWith("arrow")) e.preventDefault();
        if (this.tourActive) this.stopGuidedTour();
        this._glide = null;
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));

    dom.addEventListener("pointerdown", (e) => {
      if (this.mode !== "walk") return;
      if (this.tourActive) this.stopGuidedTour();
      this._glide = null;
      this.isPointerDragging = true;
      this.lastMouse = { x: e.clientX, y: e.clientY };
      dom.style.cursor = "grabbing";
    });
    window.addEventListener("pointermove", (e) => {
      if (this.mode !== "walk") return;
      if (document.pointerLockElement === dom) {
        this.player.yaw -= e.movementX * 0.0024;
        this.player.pitch = Math.max(-1.05, Math.min(0.85, this.player.pitch - e.movementY * 0.0022));
        return;
      }
      if (!this.isPointerDragging) return;
      const dx = e.clientX - this.lastMouse.x;
      const dy = e.clientY - this.lastMouse.y;
      this.lastMouse = { x: e.clientX, y: e.clientY };
      this.player.yaw += dx * 0.0044;
      this.player.pitch = Math.max(-1.05, Math.min(0.85, this.player.pitch + dy * 0.0036));
      this._emitPlayerPose();
    });
    window.addEventListener("pointerup", () => {
      this.isPointerDragging = false;
      if (this.mode === "walk") dom.style.cursor = "grab";
    });

    dom.addEventListener("dblclick", () => {
      if (this.mode === "walk" && dom.requestPointerLock) dom.requestPointerLock();
    });

    dom.addEventListener("wheel", (e) => {
      if (this.mode !== "walk") return;
      e.preventDefault();
      if (this.tourActive) this.stopGuidedTour();
      this._glide = null;
      const step = -Math.sign(e.deltaY) * 8;
      this._tryMovePlayer(-Math.sin(this.player.yaw) * step, -Math.cos(this.player.yaw) * step);
    }, { passive: false });
  }

  setMode(mode) {
    this.mode = mode;
    const isWalk = mode === "walk";
    this.controls.enabled = !isWalk;
    this.ceilingGroup.visible = isWalk;
    this.camera.fov = isWalk ? this.walkFov : 45;
    this.camera.updateProjectionMatrix();
    this.renderer.domElement.style.cursor = isWalk ? "grab" : "move";
    if (!isWalk && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    if (isWalk) {
      this._syncWalkCamera();
    } else {
      this.stopGuidedTour();
      this._glide = null;
      this.setCameraPreset("isometric");
    }
  }

  setCameraLens(lens) {
    const fovMap = { "1x": 60, "0.7x": 78, "0.5x": 96 };
    this.walkFov = fovMap[lens] || 60;
    if (this.mode === "walk") {
      this.camera.fov = this.walkFov;
      this.camera.updateProjectionMatrix();
    }
  }

  setEyeHeight(inches) {
    this.eyeHeight = inches;
    if (this.mode === "walk") this._syncWalkCamera();
  }

  setCarryingBaby(val) {
    this.carryingBaby = val;
  }

  requestPointerLock() {
    if (this.mode !== "walk") this.setMode("walk");
    this.renderer.domElement.requestPointerLock?.();
  }

  startGuidedTour(chapterIdx = 0) {
    this.setMode("walk");
    this.eyeHeight = 62;
    this._glide = null;
    this.player.pinchAlert = null;
    this.tourActive = true;
    const ch = STORY_CHAPTERS[Math.max(0, Math.min(STORY_CHAPTERS.length - 1, chapterIdx))] || STORY_CHAPTERS[0];
    this.tourT = ch.tStart;
    this._lastTourChapter = -1;
    this._emitTourUpdate();
  }

  jumpToStoryChapter(idx) {
    const clamped = Math.max(0, Math.min(STORY_CHAPTERS.length - 1, idx));
    if (!this.tourActive) {
      this.startGuidedTour(clamped);
    } else {
      this.tourT = STORY_CHAPTERS[clamped].tStart;
      this._lastTourChapter = -1;
      this._emitTourUpdate();
    }
  }

  stopGuidedTour() {
    if (!this.tourActive) return;
    this.tourActive = false;
    this._lastTourChapter = -1;
    this.onTourUpdate?.({ active: false });
  }

  stepDirection(forward, strafe) {
    if (this.mode !== "walk") this.setMode("walk");
    if (this.tourActive) this.stopGuidedTour();
    this._glide = null;
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const rx = Math.cos(this.player.yaw);
    const rz = -Math.sin(this.player.yaw);
    this._tryMovePlayer(fx * forward + rx * strafe, fz * forward + rz * strafe);
  }

  turnBy(deltaYaw) {
    if (this.mode !== "walk") this.setMode("walk");
    if (this.tourActive) this.stopGuidedTour();
    this._glide = null;
    this.player.yaw += deltaYaw;
    this._emitPlayerPose();
  }

  setLightingMode(mode) {
    this.lightingMode = mode;
    if (this.bloomPass) {
      this.bloomPass.strength = mode === "evening" ? 0.28 : mode === "golden" ? 0.19 : 0.10;
      this.bloomPass.threshold = mode === "evening" ? 0.85 : 0.91;
      this.bloomPass.radius = mode === "evening" ? 0.62 : 0.50;
    }
    if (mode === "daytime") {
      this.scene.background = new THREE.Color(0xe6dfd4);
      this.scene.fog.color.setHex(0xe6dfd4);
      this.scene.environmentIntensity = 0.42;
      this.hemiLight.intensity = 0.62;
      this.hemiLight.color.setHex(0xfffaf2);
      this.hemiLight.groundColor.setHex(0xbfa98b);
      this.sunLight.intensity = 1.48;
      this.sunLight.color.setHex(0xfff2dc);
      this.sunLight.position.set(-85, 115, 58);
      this.windowFill.intensity = 0.56;
      this.windowFill.color.setHex(0xe8f2ff);
      this.lampLight.intensity = 0.45;
      this.kitchenLight.intensity = 0.40;
      this.underCabLight.intensity = 0.25;
      this.nurseryLight.intensity = 0.30;
      this.shelfAccentLight.intensity = 0.14;
      this.tvLight.intensity = 0.06;
      this.renderer.toneMappingExposure = 0.98;
    } else if (mode === "golden") {
      this.scene.background = new THREE.Color(0xe4d1b8);
      this.scene.fog.color.setHex(0xe4d1b8);
      this.scene.environmentIntensity = 0.36;
      this.hemiLight.intensity = 0.50;
      this.hemiLight.color.setHex(0xffe0b2);
      this.hemiLight.groundColor.setHex(0xa8845e);
      this.sunLight.intensity = 2.25;
      this.sunLight.color.setHex(0xffaf58);
      this.sunLight.position.set(-112, 44, 62);
      this.windowFill.intensity = 0.68;
      this.windowFill.color.setHex(0xffcf94);
      this.lampLight.intensity = 1.75;
      this.kitchenLight.intensity = 0.42;
      this.underCabLight.intensity = 0.85;
      this.nurseryLight.intensity = 0.45;
      this.shelfAccentLight.intensity = 0.72;
      this.tvLight.intensity = 0.18;
      this.renderer.toneMappingExposure = 1.04;
    } else {
      // Rich, velvety Manhattan Cozy Evening (deep architectural shadows + warm amber lamp & nursery pools!)
      this.scene.background = new THREE.Color(0x0c1018);
      this.scene.fog.color.setHex(0x0c1018);
      this.scene.environmentIntensity = 0.065;
      this.hemiLight.intensity = 0.10;
      this.hemiLight.color.setHex(0x4b5d82);
      this.hemiLight.groundColor.setHex(0x241a14);
      this.sunLight.intensity = 0.08;
      this.sunLight.color.setHex(0x5a78b0);
      this.windowFill.intensity = 0.14;
      this.windowFill.color.setHex(0x3b588c);
      this.lampLight.intensity = 4.6;
      this.lampLight.distance = 240;
      this.lampLight.decay = 1.32;
      this.kitchenLight.intensity = 0.65;
      this.underCabLight.intensity = 1.55;
      this.nurseryLight.intensity = 1.15;
      this.nurseryLight.color.setHex(0xffc985);
      this.shelfAccentLight.intensity = 1.45;
      this.tvLight.intensity = 0.95;
      this.renderer.toneMappingExposure = 1.05;
    }
  }

  setXray(val) {
    this.showXray = val;
    this.xrayGroup.visible = val;
  }

  setCameraPreset(preset, instant = false) {
    this.stopGuidedTour();
    if (preset === "isometric") {
      this._glide = null;
      this.mode = "orbit";
      this.controls.enabled = true;
      this.ceilingGroup.visible = false;
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(215, 195, 215);
      this.controls.target.set(73, 24, 58);
      this.controls.update();
      return;
    }

    this.mode = "walk";
    this.controls.enabled = false;
    this.ceilingGroup.visible = true;
    this.camera.fov = this.walkFov;
    this.camera.updateProjectionMatrix();

    // Dynamically adapt camera presets to wherever the crib, sofa & TV actually sit in the active scenario!
    const f = this._state ? getFurnitureMap(getActiveScenario(this._state)) : {};
    const isLeftNursery = this._audit?.curtainSpec?.side === "left";
    const crib = f.crib;
    const sofa = f.sofa_regular;
    const tvX = this._state?.tv?.x_center ?? 43;

    const cribSpot = crib && crib.visible
      ? (isLeftNursery
          ? { x: Math.min(130, crib.x + crib.size_x + 14), z: crib.y + crib.size_y + 18, yaw: 0.65, pitch: -0.22, eye: 62 }
          : { x: Math.max(18, crib.x - 14), z: crib.y + crib.size_y + 6, yaw: -0.78, pitch: -0.24, eye: 62 })
      : { x: 105, z: 48, yaw: -0.82, pitch: -0.24, eye: 64 };

    const sofaSpot = sofa && sofa.visible
      ? (() => {
          const sx = sofa.x + sofa.size_x * 0.5;
          const sz = sofa.y + sofa.size_y * 0.5;
          const yaw = Math.atan2(-(tvX - sx), -(2 - sz));
          return { x: sx, z: sz, yaw, pitch: 0.04, eye: 40 };
        })()
      : { x: 24, z: 46, yaw: -0.34, pitch: 0.03, eye: 40 };

    const spots = {
      north_star: { x: 74, z: 162, yaw: 0.0, pitch: -0.06, eye: 64 },
      sofa_tv: sofaSpot,
      nursery_crib: cribSpot,
      entry_pinch: isLeftNursery
        ? { x: 86, z: 132, yaw: 0.18, pitch: -0.08, eye: 64 }
        : { x: 118, z: 132, yaw: 0.14, pitch: -0.09, eye: 64 },
      nursery_lookout: isLeftNursery
        ? { x: 34, z: 26, yaw: -2.85, pitch: -0.05, eye: 64 }
        : { x: 108, z: 26, yaw: 2.85, pitch: -0.05, eye: 64 }
    };
    const sp = spots[preset] || spots.north_star;
    this.player.pinchAlert = null;

    if (instant) {
      this._glide = null;
      this.player.x = sp.x;
      this.player.z = sp.z;
      this.player.yaw = sp.yaw;
      this.player.pitch = sp.pitch;
      this.eyeHeight = sp.eye;
      this._syncWalkCamera();
      this._emitPlayerPose();
    } else {
      this._glide = {
        t: 0,
        dur: 0.68,
        from: { x: this.player.x, z: this.player.z, yaw: this.player.yaw, pitch: this.player.pitch, eye: this.eyeHeight },
        to: sp
      };
    }
  }

  exportSnapshotPNG() {
    this._renderFrame();
    return this.renderer.domElement.toDataURL("image/png");
  }

  resize() {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this._useComposer && this.composer) {
      this.composer.setSize(w, h);
    }
  }

  renderState(state, audit) {
    this._state = state;
    this._audit = audit;
    const finishes = ensureFinishes(state);

    this._clearGroup(this.sceneGroup);
    this._clearGroup(this.ceilingGroup);
    this._clearGroup(this.curtainGroup);
    this._clearGroup(this.sunbeamGroup);
    this._clearGroup(this.xrayGroup);

    const room = state.room;
    const scenario = getActiveScenario(state);
    const f = getFurnitureMap(scenario);

    this.colliders = [];
    for (const item of scenario.furniture) {
      if (!item.visible) continue;
      this.colliders.push({
        id: item.id,
        label: item.label,
        minX: item.x,
        maxX: item.x + item.size_x,
        minZ: item.y,
        maxZ: item.y + item.size_y
      });
    }
    this.colliders.push({
      id: "beam",
      label: '12" Structural Column',
      minX: 0,
      maxX: room.beam_inward_projection,
      minZ: room.depth_to_cutoff,
      maxZ: room.depth_to_cutoff + room.beam_length_y
    });

    this._buildRoomShell(room, finishes, f, state.tv);
    this._buildSunbeams(room);
    this._buildTV(state.tv, room, finishes);

    for (const item of scenario.furniture) {
      if (!item.visible) continue;
      if (item.id === "sofa_regular" || item.id === "sofa_chaise") {
        this._buildSofaPiece(item);
      } else if (item.id === "kallax") {
        this._buildKallax(item, state.kallax_config, scenario.kallax_variant, finishes);
      } else if (item.id === "crib") {
        this._buildCrib(item, finishes);
      } else if (item.id === "babyletto") {
        this._buildBabyletto(item);
      } else if (item.id === "hemnes") {
        this._buildHemnes(item);
      } else if (item.id === "lamp_table") {
        this._buildLampTable(item);
      } else if (item.id === "coffee_table") {
        this._buildCoffeeTable(item);
      }
    }

    this._buildCurtainSystem(state, audit.curtainSpec, finishes);
    this._buildXrayOverlays(state, audit);
    this.xrayGroup.visible = this.showXray;
    this.ceilingGroup.visible = this.mode === "walk";

    if (f.lamp_table && f.lamp_table.visible) {
      this.lampLight.position.set(
        f.lamp_table.x + f.lamp_table.size_x / 2,
        f.lamp_table.height + 22,
        f.lamp_table.y + f.lamp_table.size_y / 2
      );
    }
    if (f.babyletto && f.babyletto.visible) {
      this.nurseryLight.position.set(
        f.babyletto.x + f.babyletto.size_x / 2,
        (f.babyletto.height || 34) + 18,
        f.babyletto.y + f.babyletto.size_y * 0.78
      );
    } else if (f.crib && f.crib.visible) {
      this.nurseryLight.position.set(f.crib.x + f.crib.size_x / 2, 74, f.crib.y + f.crib.size_y / 2);
    }
    if (f.kallax && f.kallax.visible) {
      this.shelfAccentLight.position.set(f.kallax.x - 6, f.kallax.height * 0.76, f.kallax.y + f.kallax.size_y * 0.5);
    }
    this.tvLight.position.set(state.tv.x_center, state.tv.mount_center_z, 12);
    this._lastAnimatedOpenPct = state.curtain.open_pct;
  }

  _tryMovePlayer(dx, dz) {
    if (!this._state) return;
    const room = this._state.room;
    const margin = 6;
    this.player.x = Math.max(margin, Math.min(room.back_wall_width - margin, this.player.x + dx));
    this.player.z = Math.max(margin, Math.min(room.depth_to_cutoff + 92, this.player.z + dz));

    const radius = this.carryingBaby ? 11.5 : 8.5;
    const tightHits = [];
    for (const c of this.colliders) {
      const closestX = Math.max(c.minX, Math.min(this.player.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(this.player.z, c.maxZ));
      if (Math.hypot(this.player.x - closestX, this.player.z - closestZ) < radius) {
        tightHits.push(c.label);
      }
    }
    if (tightHits.length >= 2) {
      this.player.pinchAlert = `Tight passage: ${tightHits[0]} ↔ ${tightHits[1]}${this.carryingBaby ? " (24\" carry envelope)" : ""}`;
    } else if (tightHits.length === 1) {
      this.player.pinchAlert = `Passing close to ${tightHits[0]}${this.carryingBaby ? " (24\" carry envelope)" : ""}`;
    } else {
      this.player.pinchAlert = null;
    }
    this._emitPlayerPose();
  }

  _syncWalkCamera() {
    const bob = Math.sin(this.player.bobPhase) * 0.36;
    this.camera.position.set(this.player.x, this.eyeHeight + bob, this.player.z);
    const euler = new THREE.Euler(this.player.pitch, this.player.yaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(euler);
  }

  _emitPlayerPose() {
    this.onPlayerMove?.({
      x: this.player.x,
      y: this.player.z,
      yaw: this.player.yaw,
      mode: this.mode,
      pinchAlert: this.player.pinchAlert
    });
  }

  _emitTourUpdate() {
    if (!this.onTourUpdate) return;
    const total = STORY_CHAPTERS[STORY_CHAPTERS.length - 1].tEnd;
    const idx = Math.max(0, STORY_CHAPTERS.findIndex((c) => this.tourT >= c.tStart && this.tourT < c.tEnd));
    const ch = STORY_CHAPTERS[idx] || STORY_CHAPTERS[0];
    this.onTourUpdate({
      active: this.tourActive,
      chapterIndex: idx,
      totalChapters: STORY_CHAPTERS.length,
      title: ch.title,
      subtitle: ch.subtitle,
      progress: Math.min(1, this.tourT / total),
      light: ch.light
    });
  }

  _updateGuidedTour(dt) {
    const keyframes = [
      { t: 0.0,  x: 74,  z: 164, yaw: 0.0,   pitch: -0.05, eye: 64 },
      { t: 5.5,  x: 56,  z: 96,  yaw: 0.42,  pitch: -0.04, eye: 60 },
      { t: 11.5, x: 32,  z: 56,  yaw: -0.35, pitch: 0.02,  eye: 44 },
      { t: 15.0, x: 64,  z: 144, yaw: -0.18, pitch: -0.06, eye: 62 },
      { t: 18.5, x: 112, z: 122, yaw: 0.08,  pitch: -0.07, eye: 62 },
      { t: 22.5, x: 105, z: 46,  yaw: -0.82, pitch: -0.24, eye: 62 },
      { t: 26.0, x: 108, z: 42,  yaw: 2.65,  pitch: -0.06, eye: 62 },
      { t: 29.0, x: 74,  z: 162, yaw: 0.0,   pitch: -0.06, eye: 64 }
    ];
    this.tourT += dt;
    const total = keyframes[keyframes.length - 1].t;
    if (this.tourT >= total) {
      this.stopGuidedTour();
      return;
    }

    // Check active story chapter: dynamically shift lighting & animate curtains!
    const chIdx = STORY_CHAPTERS.findIndex((c) => this.tourT >= c.tStart && this.tourT < c.tEnd);
    if (chIdx >= 0) {
      const ch = STORY_CHAPTERS[chIdx];
      if (chIdx !== this._lastTourChapter) {
        this._lastTourChapter = chIdx;
        if (this.lightingMode !== ch.light) {
          this.setLightingMode(ch.light);
          if (this._state && this._audit) this.renderState(this._state, this._audit);
        }
      }
      // Smoothly animate curtains during story chapters!
      if (this._state && this._audit) {
        const curPct = this._state.curtain.open_pct;
        const diff = ch.curtainTarget - curPct;
        if (Math.abs(diff) > 1.2) {
          this._state.curtain.open_pct = Math.round(curPct + Math.sign(diff) * Math.min(Math.abs(diff), dt * 42));
          if (Math.abs(this._state.curtain.open_pct - this._lastAnimatedOpenPct) >= 3) {
            this._clearGroup(this.curtainGroup);
            this._buildCurtainSystem(this._state, this._audit.curtainSpec, ensureFinishes(this._state));
            this._lastAnimatedOpenPct = this._state.curtain.open_pct;
          }
        }
      }
      this._emitTourUpdate();
    }

    let i = 0;
    while (i < keyframes.length - 2 && keyframes[i + 1].t < this.tourT) i++;
    const a = keyframes[i];
    const b = keyframes[i + 1];
    const u = Math.max(0, Math.min(1, (this.tourT - a.t) / (b.t - a.t)));
    const s = u * u * (3 - 2 * u);
    this.player.x = a.x + (b.x - a.x) * s;
    this.player.z = a.z + (b.z - a.z) * s;
    let dyaw = ((b.yaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.player.yaw = a.yaw + dyaw * s;
    this.player.pitch = a.pitch + (b.pitch - a.pitch) * s;
    this.eyeHeight = a.eye + (b.eye - a.eye) * s;
    this.player.bobPhase += dt * 4.8;
    this._syncWalkCamera();
    this._emitPlayerPose();
  }

  _buildRoomShell(room, finishes, f = {}, tv = null) {
    const W = room.back_wall_width;
    const D = room.depth_to_cutoff + 108;
    const H = room.ceiling_height;

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xebe3d7,
      bumpMap: this.tex.wallBump,
      bumpScale: 0.10,
      roughness: 0.90
    });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e9, roughness: 0.94 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xfcfaf6, roughness: 0.42 });
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: this.tex.oakColor,
      bumpMap: this.tex.oakBump,
      bumpScale: 0.35,
      roughness: 0.38,
      metalness: 0.02,
      clearcoat: 0.24,
      clearcoatRoughness: 0.30
    });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 44, D + 24), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(W / 2 + 12, 0, D / 2 - 6);
    floor.receiveShadow = true;
    this.sceneGroup.add(floor);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W + 44, D + 24), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(W / 2 + 12, H, D / 2 - 6);
    this.ceilingGroup.add(ceiling);

    // Live Selectable Designer Area Rug (dynamically tracks sofa/living lounge in both normal & flipped layouts!)
    if (finishes.rug !== "none" && this.tex.rugMaps[finishes.rug]) {
      const rugMat = new THREE.MeshStandardMaterial({
        map: this.tex.rugMaps[finishes.rug],
        bumpMap: this.tex.boucleBump,
        bumpScale: 0.25,
        roughness: 0.96
      });
      const borderCol = finishes.rug === "kilim" ? 0x6e3427 : finishes.rug === "wool" ? 0xe5dfd5 : 0xcab69b;
      const rugBorderMat = new THREE.MeshStandardMaterial({ color: borderCol, roughness: 0.95 });
      const sofaOnRight = f.sofa_regular && (f.sofa_regular.x + f.sofa_regular.size_x / 2) > W * 0.52;
      const rugX = sofaOnRight ? 105 : 42;
      const rug = new THREE.Mesh(new RoundedBoxGeometry(73, 0.55, 94, 2, 0.2), rugMat);
      rug.position.set(rugX, 0.25, 56);
      rug.receiveShadow = true;
      this.sceneGroup.add(rug);
      this._addBox(this.sceneGroup, rugX, 0.12, 56, 74.4, 0.24, 95.4, rugBorderMat);
    }

    // Back wall + baseboard + architectural shadow reveal at ceiling
    this._addBox(this.sceneGroup, W / 2, H / 2, -1.5, W + 6, H, 3, wallMat);
    this._addBox(this.sceneGroup, W / 2, 2.3, 0.38, W, 4.6, 0.75, trimMat);
    const revealMat = new THREE.MeshStandardMaterial({ color: 0xddd6cb, roughness: 0.9 });
    this._addBox(this.ceilingGroup, W / 2, H - 0.35, 0.2, W, 0.7, 0.4, revealMat);

    // Framed editorial gallery art on living-room back wall (STRICTLY on living side — never overlaps nursery art!)
    const frameOak = new THREE.MeshStandardMaterial({ color: 0xb99165, roughness: 0.44 });
    const artGlass = new THREE.MeshPhysicalMaterial({ map: this.tex.wallArt, roughness: 0.24, clearcoat: 0.45 });
    const tvCenter = tv?.x_center ?? 43;
    const tvHalf = (tv?.width ?? 48) / 2;
    const cribOnLeft = f.crib && f.crib.visible && (f.crib.x + f.crib.size_x / 2) < W * 0.5;
    let livingArtX = null;
    if (!cribOnLeft && tvCenter - tvHalf >= 20) {
      livingArtX = Math.max(9.5, (tvCenter - tvHalf) * 0.5);
    } else if (cribOnLeft && tvCenter + tvHalf <= W - 20) {
      livingArtX = Math.min(W - 9.5, tvCenter + tvHalf + (W - (tvCenter + tvHalf)) * 0.5);
    }
    const kallaxHitsLivingArt = f.kallax && livingArtX !== null && Math.abs(livingArtX - (f.kallax.x + f.kallax.size_x / 2)) < 16;
    const cribArtX = f.crib && f.crib.visible ? Math.max(12, Math.min(W - 12, f.crib.x + f.crib.size_x / 2)) : null;
    const artOverlapsCribArt = livingArtX !== null && cribArtX !== null && Math.abs(livingArtX - cribArtX) < 22;
    if (livingArtX !== null && !kallaxHitsLivingArt && !artOverlapsCribArt) {
      this._addRoundedBox(this.sceneGroup, livingArtX, 55, 0.48, 16.5, 22, 0.95, 0.18, frameOak, true);
      const artMesh = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 20), artGlass);
      artMesh.position.set(livingArtX, 55, 0.98);
      this.sceneGroup.add(artMesh);
    }

    // Framed Scandinavian Storybook Nursery Art centered cleanly above Oliver's crib (single piece, never stacked!)
    if (cribArtX !== null) {
      const tvConflict = tv && (tv.wall || "back") === "back" && Math.abs(cribArtX - tvCenter) < tvHalf + 11;
      if (!tvConflict) {
        const nurseryGlass = new THREE.MeshPhysicalMaterial({ map: this.tex.nurseryArt, roughness: 0.26, clearcoat: 0.4 });
        this._addRoundedBox(this.sceneGroup, cribArtX, 58, 0.48, 17, 21.5, 0.95, 0.18, frameOak, true);
        const nMesh = new THREE.Mesh(new THREE.PlaneGeometry(15, 19.5), nurseryGlass);
        nMesh.position.set(cribArtX, 58, 0.98);
        this.sceneGroup.add(nMesh);
      }
    }

    // Right wall + baseboard
    const rightLen = room.right_wall_to_fridge;
    this._addBox(this.sceneGroup, W + 1.5, H / 2, rightLen / 2 - 1.5, 3, H, rightLen + 3, wallMat);
    this._addBox(this.sceneGroup, W - 0.38, 2.3, rightLen / 2, 0.75, 4.6, rightLen, trimMat);

    // Left exterior wall with deep architectural window reveal
    const win = room.window;
    const leftDepth = room.depth_to_cutoff + room.beam_length_y;
    const wallThick = 6;
    this._addBox(this.sceneGroup, -wallThick / 2, win.sill_height / 2, leftDepth / 2, wallThick, win.sill_height, leftDepth, wallMat);
    const topH = H - win.top_height;
    this._addBox(this.sceneGroup, -wallThick / 2, win.top_height + topH / 2, leftDepth / 2, wallThick, topH, leftDepth, wallMat);
    this._addBox(this.sceneGroup, -wallThick / 2, H / 2, win.y_start / 2, wallThick, H, win.y_start, wallMat);
    const frontLen = leftDepth - win.y_end;
    this._addBox(this.sceneGroup, -wallThick / 2, H / 2, win.y_end + frontLen / 2, wallThick, H, frontLen, wallMat);

    const winW = win.y_end - win.y_start;
    const winH = win.top_height - win.sill_height;
    const skyTex = this.tex.skyline[this.lightingMode] || this.tex.skyline.daytime;
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex });
    const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(winW + 22, winH + 22), skyMat);
    skyPlane.rotation.y = Math.PI / 2;
    skyPlane.position.set(-14, win.sill_height + winH / 2, (win.y_start + win.y_end) / 2);
    this.sceneGroup.add(skyPlane);

    const mullionMat = new THREE.MeshStandardMaterial({ color: 0x262728, roughness: 0.30, metalness: 0.62 });
    const winMidZ = (win.y_start + win.y_end) / 2;
    this._addRoundedBox(this.sceneGroup, -2.5, win.sill_height + 0.6, winMidZ, 7.2, 1.5, winW + 2.8, 0.25, trimMat);
    this._addBox(this.sceneGroup, -4.5, win.sill_height + winH / 2, winMidZ, 1.4, 1.8, winW, mullionMat);
    this._addBox(this.sceneGroup, -4.5, win.sill_height + winH / 2, win.y_start + 1, 1.4, winH, 1.6, mullionMat);
    this._addBox(this.sceneGroup, -4.5, win.sill_height + winH / 2, win.y_end - 1, 1.4, winH, 1.6, mullionMat);

    // Woven Architectural Solar Roller Shade (opaque linen texture, cleanly raised to frame the Manhattan skyline)
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xdccdb8,
      map: this.tex.curtainMaps.oatmeal,
      bumpMap: this.tex.linenBump,
      bumpScale: 0.14,
      roughness: 0.92
    });
    const shadeDrop = this.lightingMode === "evening" ? winH * 0.42 : winH * 0.26;
    this._addBox(this.sceneGroup, -1.2, win.top_height - 1.2, winMidZ, 2.4, 2.4, winW - 0.5, trimMat);
    this._addBox(this.sceneGroup, -1.0, win.top_height - 2 - shadeDrop / 2, winMidZ, 0.5, shadeDrop, winW - 1.2, shadeMat);
    this._addBox(this.sceneGroup, -1.0, win.top_height - 2 - shadeDrop, winMidZ, 0.95, 1.15, winW - 1.2, trimMat);

    // Tailored Floor-to-Ceiling Linen Side Drapery Framing the Window (matches hero interior aesthetic!)
    const sideDrapeMat = new THREE.MeshStandardMaterial({
      map: this.tex.curtainMaps[finishes.curtains || "oatmeal"] || this.tex.curtainMaps.oatmeal,
      bumpMap: this.tex.linenBump,
      bumpScale: 0.22,
      roughness: 0.90
    });
    for (const wz of [win.y_start - 3.5, win.y_end + 3.5]) {
      for (let p = 0; p < 3; p++) {
        const fold = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.55, H - 4, 14), sideDrapeMat);
        fold.position.set(1.6 + (p % 2) * 0.5, (H - 3) / 2, wz + (p - 1) * 2.1);
        fold.castShadow = true;
        fold.receiveShadow = true;
        this.sceneGroup.add(fold);
      }
    }

    // 12" Structural Column + Baseboard Wrap
    this._addBox(this.sceneGroup, room.beam_inward_projection / 2, H / 2, room.depth_to_cutoff + room.beam_length_y / 2, room.beam_inward_projection, H, room.beam_length_y, wallMat, true);
    this._addBox(this.sceneGroup, room.beam_inward_projection / 2, 2.3, room.depth_to_cutoff + room.beam_length_y / 2, room.beam_inward_projection + 0.8, 4.6, room.beam_length_y + 0.8, trimMat);

    // Overhead Dropped Ceiling Soffit Beam (only rendered if soffit_drop > 0.5"; flat continuous ceiling by default!)
    if ((room.soffit_drop || 0) > 0.5) {
      this._addBox(this.ceilingGroup, W / 2, H - room.soffit_drop / 2, (room.soffit_y_start + room.soffit_y_end) / 2, W + 6, room.soffit_drop, room.soffit_y_end - room.soffit_y_start, ceilingMat);
    }

    // Concealed Ceiling Fire Sprinkler Escutcheons
    const discMat = new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.35 });
    const seamMat = new THREE.MeshStandardMaterial({ color: 0xc2bab0, roughness: 0.6 });
    for (const sp of room.sprinklers || []) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 0.3, 28), discMat);
      disc.position.set(sp.x, H - 0.2, sp.y);
      this.ceilingGroup.add(disc);
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.15, 2.45, 28), seamMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(sp.x, H - 0.36, sp.y);
      this.ceilingGroup.add(ring);
    }

    // === LUXURY NYC KITCHEN & DINING BACKDROP ===
    const fr = room.fridge;
    const stainlessMat = new THREE.MeshPhysicalMaterial({ color: 0xa6acb2, roughness: 0.24, metalness: 0.82, clearcoat: 0.28 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdce0e4, roughness: 0.16, metalness: 0.94 });
    const darkDispenserMat = new THREE.MeshStandardMaterial({ color: 0x26292c, roughness: 0.38 });
    const cabMat = new THREE.MeshStandardMaterial({ color: 0xf8f7f3, roughness: 0.28 });
    const quartzMat = new THREE.MeshPhysicalMaterial({ color: 0xf0eee9, roughness: 0.16, clearcoat: 0.4 });
    const ledStripMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d4,
      emissive: 0xffd596,
      emissiveIntensity: this.lightingMode === "evening" ? 1.8 : 0.6
    });

    this._addRoundedBox(this.sceneGroup, W + 14, fr.height / 2, fr.y + fr.size_y / 2, 28, fr.height, fr.size_y, 0.5, stainlessMat, true);
    this._addBox(this.sceneGroup, W - 0.2, fr.height * 0.65, fr.y + fr.size_y * 0.5, 0.5, fr.height * 0.62, 0.4, darkDispenserMat);
    this._addBox(this.sceneGroup, W - 0.2, fr.height * 0.62, fr.y + fr.size_y * 0.22, 0.8, 11, 7.5, darkDispenserMat);
    for (const fz of [0.42, 0.58]) {
      const hdl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 24, 14), chromeMat);
      hdl.position.set(W - 1.2, fr.height * 0.65, fr.y + fr.size_y * fz);
      this.sceneGroup.add(hdl);
    }
    this._addBox(this.sceneGroup, W + 14, fr.height + (H - fr.height) / 2, fr.y + fr.size_y / 2, 28, H - fr.height, fr.size_y, cabMat);

    // Kitchen cabinetry, quartz counter, stainless pulls & warm under-cabinet LED strip!
    const kitZ = fr.y + fr.size_y + 44;
    this._addBox(this.sceneGroup, W + 14, 18, kitZ, 26, 36, 88, cabMat);
    this._addBox(this.sceneGroup, W + 13, 36.8, kitZ, 28, 1.6, 88, quartzMat);
    this._addBox(this.sceneGroup, W + 18, 76, kitZ, 16, 32, 88, cabMat);
    this._addBox(this.sceneGroup, W + 13.5, 59.8, kitZ, 1.2, 0.5, 84, ledStripMat);
    for (let kz = kitZ - 32; kz <= kitZ + 32; kz += 21) {
      this._addBox(this.sceneGroup, W + 0.6, 31, kz, 0.7, 0.8, 7, chromeMat);
      this._addBox(this.sceneGroup, W + 9.6, 65, kz, 0.7, 6.5, 0.8, chromeMat);
    }
    this._addBox(this.sceneGroup, W + 28, H / 2, fr.y + 62, 3, H, 136, wallMat);

    const dinZ = room.depth_to_cutoff + room.beam_length_y;
    this._addBox(this.sceneGroup, -1.5, H / 2, dinZ + 44, 3, H, 88, wallMat);
    this._addRoundedBox(this.sceneGroup, 7, 13, dinZ + 42, 12, 24, 48, 0.8, cabMat, true);
    this._addBox(this.sceneGroup, 7, 25.3, dinZ + 42, 10, 0.8, 44, mullionMat);
    const dinSky = new THREE.Mesh(new THREE.PlaneGeometry(46, 56), skyMat);
    dinSky.rotation.y = Math.PI / 2;
    dinSky.position.set(0.3, 58, dinZ + 42);
    this.sceneGroup.add(dinSky);
    this._addBox(this.sceneGroup, W / 2 + 12, H / 2, D - 1, W + 40, H, 3, wallMat);
  }

  _buildSunbeams(room) {
    if (this.lightingMode === "evening") return;
    const win = room.window;
    const winMidZ = (win.y_start + win.y_end) / 2;
    const beamColor = this.lightingMode === "golden" ? 0xffcf88 : 0xfff8eb;
    const beamOpacity = this.lightingMode === "golden" ? 0.22 : 0.11;
    const beamMat = new THREE.MeshBasicMaterial({
      color: beamColor,
      alphaMap: this.tex.sunbeamAlpha,
      transparent: true,
      opacity: beamOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    for (const zOff of [-10, 10]) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(82, 54), beamMat);
      plane.position.set(34, 44, winMidZ + zOff);
      plane.rotation.z = -0.58;
      plane.rotation.y = 0.14;
      this.sunbeamGroup.add(plane);
    }
  }

  _buildSofaPiece(item) {
    const fabricMat = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, bumpMap: this.tex.boucleBump, bumpScale: 0.26, color: 0xe6dfd3, roughness: 0.94 });
    const cushionMat = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, bumpMap: this.tex.boucleBump, bumpScale: 0.28, color: 0xeee8dd, roughness: 0.95 });
    const pillowWarm = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, bumpMap: this.tex.boucleBump, bumpScale: 0.24, color: 0xc9a582, roughness: 0.92 });
    const pillowTaupe = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, bumpMap: this.tex.boucleBump, bumpScale: 0.24, color: 0xb7a695, roughness: 0.92 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x5d432c, roughness: 0.48 });

    const g = new THREE.Group();
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 8, item.size_y + 8, 0.35);

    const rotSteps = ((item.rot_steps || 0) % 4 + 4) % 4;
    const isSwapped = rotSteps % 2 === 1;
    const localW = isSwapped ? item.size_y : item.size_x;
    const localD = isSwapped ? item.size_x : item.size_y;

    const inner = new THREE.Group();
    inner.position.set(item.x + item.size_x / 2, 0, item.y + item.size_y / 2);
    inner.rotation.y = -rotSteps * (Math.PI / 2);
    const ox = -localW / 2;
    const oz = -localD / 2;

    this._addRoundedBox(inner, 0, 7.6, 0, localW, 9.8, localD, 1.5, fabricMat, true);
    this._addRoundedBox(inner, ox + 4.5, 16.5, 0, 9, 23.5, localD, 1.8, fabricMat, true);

    if (item.id === "sofa_regular") {
      const cLen = (localD - 7.5) / 2;
      for (let i = 0; i < 2; i++) {
        this._addRoundedBox(inner, ox + 9 + (localW - 9.4) / 2, 15.8, oz + 7 + cLen * (i + 0.5), localW - 9.8, 6.8, cLen - 0.8, 2.0, cushionMat, true);
        const backC = new THREE.Mesh(new RoundedBoxGeometry(7.2, 14.5, cLen - 1.2, 4, 2.2), cushionMat);
        backC.position.set(ox + 11.8, 24.5, oz + 7 + cLen * (i + 0.5));
        backC.rotation.z = -0.14;
        backC.castShadow = true;
        backC.receiveShadow = true;
        inner.add(backC);
      }
      this._addRoundedBox(inner, 0, 13.8, oz + 3.6, localW, 19.5, 7.2, 1.8, fabricMat, true);

      // Plush soft-cornered designer throw pillows nestled naturally against sofa back
      const addPillow = (px, py, pz, w, h, d, rx, ry, rz, mat) => {
        const pil = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(w, h, d) * 0.42), mat);
        pil.position.set(px, py, pz);
        pil.rotation.set(rx, ry, rz);
        pil.castShadow = true;
        pil.receiveShadow = true;
        inner.add(pil);
      };
      addPillow(ox + 15.5, 22.8, oz + 14.5, 4.6, 11.2, 13.5, 0.16, 0.48, -0.34, pillowWarm);
      addPillow(ox + 17.5, 22.0, oz + 23.5, 4.2, 10.2, 11.8, -0.08, 0.24, -0.38, pillowTaupe);
    } else {
      this._addRoundedBox(inner, ox + 9 + (localW - 9.4) / 2, 15.8, oz + (localD - 7) / 2, localW - 9.8, 6.8, localD - 7.8, 2.0, cushionMat, true);
      const backC = new THREE.Mesh(new RoundedBoxGeometry(7.2, 14.5, localD - 8.5, 4, 2.2), cushionMat);
      backC.position.set(ox + 11.8, 24.5, oz + (localD - 7) / 2);
      backC.rotation.z = -0.14;
      backC.castShadow = true;
      inner.add(backC);
      this._addRoundedBox(inner, 0, 13.8, oz + localD - 3.6, localW, 19.5, 7.2, 1.8, fabricMat, true);

      // Sculpted ribbed chunky-knit camel throw draped over the chaise foot (matches hero visual!)
      const throwMat = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, bumpMap: this.tex.boucleBump, bumpScale: 0.52, color: 0xdec29f, roughness: 0.96 });
      const throwZ = oz + (localD - 7) / 2;
      const throwLen = localD - 9.0;
      this._addRoundedBox(inner, ox + localW - 15.5, 19.5, throwZ, 19.5, 1.6, throwLen, 0.75, throwMat, true);
      this._addRoundedBox(inner, ox + localW - 5.9, 14.2, throwZ, 1.8, 10.8, throwLen - 0.8, 0.75, throwMat, true);
      for (let r = -3; r <= 3; r++) {
        this._addRoundedBox(inner, ox + localW - 15.5, 20.15, throwZ + r * 3.6, 18.8, 0.65, 1.7, 0.3, throwMat);
      }

      const p3 = new THREE.Mesh(new RoundedBoxGeometry(4.6, 11.2, 13.5, 4, 1.9), pillowWarm);
      p3.position.set(ox + 16.0, 22.8, oz + localD - 15.0);
      p3.rotation.set(-0.18, -0.46, -0.34);
      p3.castShadow = true;
      p3.receiveShadow = true;
      inner.add(p3);
    }

    for (const [lx, lz] of [[ox + 3.5, oz + 3.5], [ox + localW - 3.5, oz + 3.5], [ox + 3.5, oz + localD - 3.5], [ox + localW - 3.5, oz + localD - 3.5]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.75, 2.8, 12), legMat);
      leg.position.set(lx, 1.4, lz);
      inner.add(leg);
    }
    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildKallax(item, kallaxConfig, variant, finishes) {
    const pal = FINISH_PALETTES.kallax[finishes.kallax] || FINISH_PALETTES.kallax.white;
    const whiteMat = new THREE.MeshStandardMaterial({ color: pal.hex, roughness: 0.34, metalness: 0.02 });
    const innerMat = new THREE.MeshStandardMaterial({ color: pal.inner, roughness: 0.45 });
    const basketMat = new THREE.MeshStandardMaterial({ map: this.tex.basketColor, bumpMap: this.tex.basketBump, bumpScale: 0.38, roughness: 0.92 });
    const knobMat = new THREE.MeshStandardMaterial({ color: 0xd4d0c8, roughness: 0.25, metalness: 0.55 });
    const cutoutMat = new THREE.MeshStandardMaterial({ color: 0x4a3822, roughness: 0.9 });
    const ledPuckMat = new THREE.MeshStandardMaterial({
      color: 0xfff4df,
      emissive: 0xffce8a,
      emissiveIntensity: this.lightingMode === "evening" ? 2.2 : this.lightingMode === "golden" ? 1.1 : 0.2
    });

    const cols = variant === "kallax_3x4" ? 3 : variant === "kallax_4x4" ? 4 : 5;
    const rows = variant === "kallax_3x4" ? 4 : cols;
    const rotSteps = ((item.rot_steps || 0) % 4 + 4) % 4;
    const isSwapped = rotSteps % 2 === 1;
    const localW = isSwapped ? item.size_y : item.size_x;
    const localD = isSwapped ? item.size_x : item.size_y;

    const outer = 1.65;
    const div = 0.65;
    const innerW = (localD - outer * 2 - div * (cols - 1)) / cols;
    const innerH = (item.height - outer * 2 - div * (rows - 1)) / rows;

    const g = new THREE.Group();
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 7, item.size_y + 7, 0.38);

    const inner = new THREE.Group();
    inner.position.set(item.x + item.size_x / 2, 0, item.y + item.size_y / 2);
    inner.rotation.y = -rotSteps * (Math.PI / 2);
    const ox = -localW / 2;
    const oz = -localD / 2;

    this._addRoundedBox(inner, 0, outer / 2, 0, localW, outer, localD, 0.25, whiteMat, true);
    this._addRoundedBox(inner, 0, item.height - outer / 2, 0, localW, outer, localD, 0.25, whiteMat, true);
    this._addRoundedBox(inner, 0, item.height / 2, oz + outer / 2, localW, item.height, outer, 0.25, whiteMat, true);
    this._addRoundedBox(inner, 0, item.height / 2, oz + localD - outer / 2, localW, item.height, outer, 0.25, whiteMat, true);

    for (let r = 1; r < rows; r++) {
      const yPos = outer + r * innerH + (r - 0.5) * div;
      this._addBox(inner, 0, yPos, 0, localW - 0.15, div, localD - outer * 2, whiteMat, true);
    }
    for (let c = 1; c < cols; c++) {
      const zPos = oz + outer + c * innerW + (c - 0.5) * div;
      this._addBox(inner, 0, item.height / 2, zPos, localW - 0.15, item.height - outer * 2, div, whiteMat, true);
    }

    const ceramicCream = new THREE.MeshPhysicalMaterial({ color: 0xeee7dc, roughness: 0.32, clearcoat: 0.25 });
    const warmOak = new THREE.MeshStandardMaterial({ color: 0xc2996b, roughness: 0.45 });
    const bookSage = new THREE.MeshStandardMaterial({ color: 0x748578, roughness: 0.78 });
    const bookSand = new THREE.MeshStandardMaterial({ color: 0xba9f82, roughness: 0.78 });
    const bookCharcoal = new THREE.MeshStandardMaterial({ color: 0x454340, roughness: 0.78 });

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const type = kallaxConfig.cubbies[r * 5 + c] || "open";
        const cy = item.height - outer - (r + 0.5) * innerH - r * div;
        const cz = oz + outer + (c + 0.5) * innerW + c * div;

        if (type === "drawers_2") {
          this._addBox(inner, 0, cy, cz, localW - 1.2, innerH - 0.5, innerW - 0.5, innerMat, true);
          this._addRoundedBox(inner, ox + 0.45, cy + innerH * 0.24, cz, 0.8, innerH * 0.44, innerW - 0.8, 0.15, whiteMat);
          this._addRoundedBox(inner, ox + 0.45, cy - innerH * 0.24, cz, 0.8, innerH * 0.44, innerW - 0.8, 0.15, whiteMat);
          this._addRoundedBox(inner, ox - 0.15, cy + innerH * 0.24, cz, 0.6, 0.65, 3.2, 0.2, knobMat);
          this._addRoundedBox(inner, ox - 0.15, cy - innerH * 0.24, cz, 0.6, 0.65, 3.2, 0.2, knobMat);
        } else if (type === "door") {
          this._addBox(inner, 0, cy, cz, localW - 1.2, innerH - 0.5, innerW - 0.5, innerMat, true);
          this._addRoundedBox(inner, ox + 0.45, cy, cz, 0.8, innerH - 0.8, innerW - 0.8, 0.15, whiteMat);
          this._addRoundedBox(inner, ox - 0.15, cy, cz + innerW * 0.34, 0.6, 3.4, 0.65, 0.2, knobMat);
        } else if (type === "basket") {
          this._addRoundedBox(inner, 0, cy - 0.35, cz, localW - 1.5, innerH - 1.3, innerW - 1.1, 0.6, basketMat, true);
          this._addRoundedBox(inner, ox + 0.65, cy + innerH * 0.22, cz, 0.4, 1.3, 3.8, 0.4, cutoutMat);
        } else {
          // Subtle gallery LED puck under top ceiling of upper open cubes!
          if (r <= 1) {
            const puck = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.28, 14), ledPuckMat);
            puck.position.set(-1.5, cy + innerH / 2 - 0.2, cz);
            inner.add(puck);
          }
          const floorY = cy - innerH / 2;
          if (r === 1 && c === 1) {
            this._addBox(inner, -1, floorY + 3.8, cz - 1.8, 7.2, 7.6, 1.4, bookSage, true);
            this._addBox(inner, -1, floorY + 3.4, cz - 0.2, 6.8, 6.8, 1.3, bookSand, true);
            this._addBox(inner, -1, floorY + 3.1, cz + 1.3, 6.6, 6.2, 1.2, bookCharcoal, true);
          } else if (r === 0 && c === 2) {
            const vase = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.7, 7.2, 20), ceramicCream);
            vase.position.set(-1.2, floorY + 3.6, cz);
            vase.castShadow = true;
            inner.add(vase);
          } else if (r === 1 && c === 3) {
            this._addBox(inner, -1, floorY + 0.7, cz, 7.8, 1.3, 9.2, bookSand, true);
            this._addBox(inner, -1, floorY + 1.9, cz, 7.0, 1.1, 8.2, ceramicCream, true);
            const orb = new THREE.Mesh(new THREE.SphereGeometry(1.85, 18, 16), warmOak);
            orb.position.set(-1, floorY + 4.3, cz);
            orb.castShadow = true;
            inner.add(orb);
          }
        }
      }
    }

    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildCrib(item, finishes) {
    const pal = FINISH_PALETTES.crib[finishes.crib] || FINISH_PALETTES.crib.oak;
    const woodMat = new THREE.MeshStandardMaterial({ color: pal.hex, roughness: 0.44 });
    const mattressMat = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, bumpMap: this.tex.boucleBump, bumpScale: 0.16, color: 0xfdfcf9, roughness: 0.94 });
    const g = new THREE.Group();
    const h = item.height || 36;
    const post = 1.9;

    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 6, item.size_y + 6, 0.30);

    for (const [px, pz] of [
      [item.x + post / 2, item.y + post / 2],
      [item.x + item.size_x - post / 2, item.y + post / 2],
      [item.x + post / 2, item.y + item.size_y - post / 2],
      [item.x + item.size_x - post / 2, item.y + item.size_y - post / 2]
    ]) {
      this._addRoundedBox(g, px, h / 2, pz, post, h, post, 0.35, woodMat, true);
    }
    for (const ry of [10, h - 1.1]) {
      this._addRoundedBox(g, item.x + item.size_x / 2, ry, item.y + 0.95, item.size_x, 1.8, 1.5, 0.35, woodMat, true);
      this._addRoundedBox(g, item.x + item.size_x / 2, ry, item.y + item.size_y - 0.95, item.size_x, 1.8, 1.5, 0.35, woodMat, true);
      this._addRoundedBox(g, item.x + 0.95, ry, item.y + item.size_y / 2, 1.5, 1.8, item.size_y, 0.35, woodMat, true);
      this._addRoundedBox(g, item.x + item.size_x - 0.95, ry, item.y + item.size_y / 2, 1.5, 1.8, item.size_y, 0.35, woodMat, true);
    }

    const slatH = h - 12.2;
    const slatY = 10 + slatH / 2;
    const spindleGeo = new THREE.CylinderGeometry(0.42, 0.42, slatH, 12);
    for (let z = item.y + 4; z < item.y + item.size_y - 3; z += 3.1) {
      for (const sx of [item.x + 0.95, item.x + item.size_x - 0.95]) {
        const s = new THREE.Mesh(spindleGeo, woodMat);
        s.position.set(sx, slatY, z);
        s.castShadow = true;
        g.add(s);
      }
    }
    for (let x = item.x + 4; x < item.x + item.size_x - 3; x += 3.1) {
      for (const sz of [item.y + 0.95, item.y + item.size_y - 0.95]) {
        const s = new THREE.Mesh(spindleGeo, woodMat);
        s.position.set(x, slatY, sz);
        s.castShadow = true;
        g.add(s);
      }
    }
    this._addRoundedBox(g, item.x + item.size_x / 2, 15.2, item.y + item.size_y / 2, item.size_x - 2.4, 5.8, item.size_y - 2.4, 1.2, mattressMat, true);
    this.sceneGroup.add(g);
  }

  _buildBabyletto(item) {
    // Matches Paul's exact white Babyletto dresser photo (48.25" L × 19.25" D × 34" H):
    // crisp white body, splayed white rectangular legs + white plinth rail,
    // 3 rows × 2 columns of flush drawers with dark top-left notch cutouts!
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f3, roughness: 0.30 });
    const legWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f0ec, roughness: 0.34 });
    const pullMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.55 });
    const seamMat = new THREE.MeshStandardMaterial({ color: 0xdad6cf, roughness: 0.7 });
    const padMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.72 });
    const swaddleMat = new THREE.MeshStandardMaterial({ map: this.tex.boucleColor, color: 0xe4d7c4, roughness: 0.94 });
    const monitorMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 0.4 });
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.15, metalness: 0.4 });

    const g = new THREE.Group();
    const h = item.height || 34;
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 7, item.size_y + 7, 0.35);

    const rotSteps = ((item.rot_steps || 0) % 4 + 4) % 4;
    const isSwapped = rotSteps % 2 === 1;
    const localW = isSwapped ? item.size_y : item.size_x;
    const localD = isSwapped ? item.size_x : item.size_y;
    const inner = new THREE.Group();
    inner.position.set(item.x + item.size_x / 2, 0, item.y + item.size_y / 2);
    inner.rotation.y = -rotSteps * (Math.PI / 2);
    const ox = -localW / 2;
    const oz = -localD / 2;

    // White cabinet box sitting atop 5.2" splayed white base
    const baseH = 5.2;
    this._addRoundedBox(inner, 0, baseH + (h - baseH) / 2, 0, localW, h - baseH, localD, 0.32, whiteMat, true);

    // 3 rows × 2 columns of crisp flush drawers with dark top-left notch cutouts (matching product photo!)
    const dw = (localD - 2.4) / 2;
    const dh = (h - baseH - 2.2) / 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const dy = baseH + 1.1 + (r + 0.5) * dh;
        const dz = oz + 1.2 + (c + 0.5) * dw;
        this._addRoundedBox(inner, ox - 0.3, dy, dz, 0.65, dh - 0.55, dw - 0.65, 0.12, whiteMat);
        // Subtle crisp drawer divider reveal
        this._addBox(inner, ox - 0.04, dy - dh * 0.48, dz, 0.25, 0.14, dw - 0.4, seamMat);
        // Signature dark recessed top-left finger cutout notch on each drawer!
        const notchW = Math.min(6.4, dw * 0.29);
        this._addRoundedBox(inner, ox - 0.64, dy + dh * 0.41, dz - dw * 0.48 + notchW / 2 + 0.5, 0.26, 0.95, notchW, 0.22, pullMat);
      }
    }

    // White horizontal base plinth apron rail connecting the 4 splayed white rectangular legs
    this._addRoundedBox(inner, 0, baseH - 1.35, 0, localW - 2.0, 2.2, localD - 3.6, 0.2, legWhiteMat, true);
    for (const [lx, lz, rz, rx] of [
      [ox + 2.2, oz + 2.2, 0.14, -0.14],
      [ox + localW - 2.2, oz + 2.2, -0.14, -0.14],
      [ox + 2.2, oz + localD - 2.2, 0.14, 0.14],
      [ox + localW - 2.2, oz + localD - 2.2, -0.14, 0.14]
    ]) {
      const leg = new THREE.Mesh(new RoundedBoxGeometry(2.1, baseH + 0.4, 2.5, 2, 0.25), legWhiteMat);
      leg.position.set(lx, baseH / 2, lz);
      leg.rotation.set(rx, 0, rz);
      leg.castShadow = true;
      inner.add(leg);
    }

    // Contoured Changing Pad (Keekaroo-style sculpted bolsters on back half of 48.25" dresser top)
    const padZ = oz + localD * 0.30;
    this._addRoundedBox(inner, 0, h + 1.0, padZ, Math.min(15.5, localW - 2.5), 1.8, Math.min(24, localD * 0.50), 0.7, padMat, true);
    this._addRoundedBox(inner, -Math.min(6.4, localW * 0.34), h + 2.1, padZ, 2.2, 2.2, Math.min(22, localD * 0.46), 0.9, padMat, true);
    this._addRoundedBox(inner, Math.min(6.4, localW * 0.34), h + 2.1, padZ, 2.2, 2.2, Math.min(22, localD * 0.46), 0.9, padMat, true);

    // Paul's Actual Open-Ribbed Brushed-Gold Orb Table Lamp (4 intersecting brushed-gold ribbon hoops + tapered cream shade!)
    const isEve = this.lightingMode === "evening";
    const goldOrbMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4ae58,
      roughness: 0.25,
      metalness: 0.88,
      clearcoat: 0.22
    });
    const orbShadeMat = new THREE.MeshStandardMaterial({
      color: 0xfbf4e3,
      emissive: 0xffcd7a,
      emissiveIntensity: isEve ? 1.50 : this.lightingMode === "golden" ? 0.72 : 0.30,
      roughness: 0.90,
      side: THREE.DoubleSide
    });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff5db });
    const lampZ = oz + localD * 0.79;
    const lampX = 0.5;

    // Circular brushed-gold foot resting on dresser
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 0.9, 24), goldOrbMat);
    foot.position.set(lampX, h + 0.45, lampZ);
    foot.castShadow = true;
    inner.add(foot);

    // Sculptural open-caged gold sphere built from 4 intersecting flat ribbon hoops (exact match to photo!)
    const orbCenterY = h + 6.0;
    const ringGeo = new THREE.TorusGeometry(5.1, 0.55, 10, 40);
    ringGeo.scale(1.0, 1.04, 0.28); // flat metallic ribbon cross-section
    for (let i = 0; i < 4; i++) {
      const hoop = new THREE.Mesh(ringGeo, goldOrbMat);
      hoop.position.set(lampX, orbCenterY, lampZ);
      hoop.rotation.y = (i * Math.PI) / 4;
      hoop.castShadow = true;
      inner.add(hoop);
    }

    // Gold collar & socket stem rising from top of the open orb
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.1, 18), goldOrbMat);
    collar.position.set(lampX, h + 11.4, lampZ);
    inner.add(collar);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 2.2, 14), goldOrbMat);
    stem.position.set(lampX, h + 12.8, lampZ);
    inner.add(stem);

    // Glowing inner bulb + classic slightly tapered warm cream linen shade
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.35, 14, 12), bulbMat);
    bulb.position.set(lampX, h + 15.6, lampZ);
    inner.add(bulb);

    const orbShade = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 7.6, 8.8, 36, 1, true), orbShadeMat);
    orbShade.position.set(lampX, h + 16.6, lampZ);
    orbShade.castShadow = true;
    inner.add(orbShade);

    // Minimal sleek cordless baby monitor puck tucked cleanly between changing pad & lamp
    const mon = new THREE.Mesh(new THREE.SphereGeometry(1.45, 16, 14), monitorMat);
    mon.position.set(ox + 3.2, h + 1.45, oz + localD * 0.60);
    inner.add(mon);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.58, 14), lensMat);
    lens.position.set(ox + 1.72, h + 1.65, oz + localD * 0.60);
    lens.rotation.y = -Math.PI / 2;
    inner.add(lens);

    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildHemnes(item) {
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x222120, roughness: 0.42, metalness: 0.04 });
    const panelInnerMat = new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.48 });
    const knobMat = new THREE.MeshStandardMaterial({ color: 0x171615, roughness: 0.24, metalness: 0.68 });
    const g = new THREE.Group();
    const h = item.height || 37.75;

    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 8, item.size_y + 8, 0.42);

    const rotSteps = ((item.rot_steps || 0) % 4 + 4) % 4;
    const isSwapped = rotSteps % 2 === 1;
    const localW = isSwapped ? item.size_y : item.size_x;
    const localD = isSwapped ? item.size_x : item.size_y;
    const inner = new THREE.Group();
    inner.position.set(item.x + item.size_x / 2, 0, item.y + item.size_y / 2);
    inner.rotation.y = -rotSteps * (Math.PI / 2);
    const ox = -localW / 2;
    const oz = -localD / 2;

    this._addRoundedBox(inner, 0, 2.2 + (h - 3.8) / 2, 0, localW - 1.2, h - 3.8, localD - 0.8, 0.35, blackMat, true);
    this._addRoundedBox(inner, 0, h - 0.8, 0, localW + 1.4, 1.6, localD + 1.4, 0.35, blackMat, true);

    for (const lx of [ox + 1.6, ox + localW - 1.6]) {
      for (const lz of [oz + 1.6, oz + localD - 1.6]) {
        this._addBox(inner, lx, 1.2, lz, 2.2, 2.4, 2.2, blackMat);
      }
    }

    // Authentic Shaker-Paneled HEMNES Drawers (recessed inner frame on all 8 drawers!)
    const frontZ = oz + localD;
    const topW = (localW - 5.2) / 4;
    for (let i = 0; i < 4; i++) {
      const dx = ox + 2.6 + (i + 0.5) * topW;
      this._addRoundedBox(inner, dx, h - 6.6, frontZ, topW - 1.0, 6.8, 0.85, 0.16, blackMat);
      this._addBox(inner, dx, h - 6.6, frontZ + 0.32, topW - 3.4, 4.4, 0.25, panelInnerMat);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.7, 14, 14), knobMat);
      knob.position.set(dx, h - 6.6, frontZ + 0.85);
      inner.add(knob);
    }
    const wideW = (localW - 4.2) / 2;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const dx = ox + 2.1 + (c + 0.5) * wideW;
        const dy = 10.2 + r * 11.4;
        this._addRoundedBox(inner, dx, dy, frontZ, wideW - 1.2, 10.1, 0.85, 0.16, blackMat);
        this._addBox(inner, dx, dy, frontZ + 0.32, wideW - 4.0, 7.2, 0.25, panelInnerMat);
        for (const oxK of [-wideW * 0.25, wideW * 0.25]) {
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.7, 14, 14), knobMat);
          knob.position.set(dx + oxK, dy, frontZ + 0.85);
          inner.add(knob);
        }
      }
    }

    // Chic safe editorial tabletop styling (2 linen art books + fluted travertine catchall tray)
    const bookCover1 = new THREE.MeshStandardMaterial({ color: 0xeae3d7, roughness: 0.82 });
    const bookCover2 = new THREE.MeshStandardMaterial({ color: 0xbfa88e, roughness: 0.82 });
    const travMat = new THREE.MeshStandardMaterial({ color: 0xded5c8, roughness: 0.55 });
    this._addRoundedBox(inner, -14, h + 0.75, 0, 11.5, 1.3, 9.2, 0.15, bookCover1, true);
    this._addRoundedBox(inner, -13.6, h + 1.9, 0.2, 10.2, 1.1, 8.0, 0.15, bookCover2, true);
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.0, 0.8, 24), travMat);
    tray.position.set(14, h + 0.4, 0);
    tray.castShadow = true;
    inner.add(tray);

    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildLampTable(item) {
    // Paul's actual rectangular mirrored side table (antique champagne-pewter trim + reflective mirror panels)
    // topped with his tall sculpted brushed-gold pedestal lamp & large off-white linen drum shade!
    const trimMat = new THREE.MeshPhysicalMaterial({ color: 0x8e8070, roughness: 0.34, metalness: 0.58, clearcoat: 0.25 });
    const mirrorMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4d9dd,
      roughness: 0.06,
      metalness: 0.92,
      clearcoat: 0.95,
      clearcoatRoughness: 0.05
    });
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8b458,
      roughness: 0.26,
      metalness: 0.86,
      clearcoat: 0.2
    });
    const isEve = this.lightingMode === "evening";
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xf9f3e6,
      emissive: 0xffcf82,
      emissiveIntensity: isEve ? 1.50 : this.lightingMode === "golden" ? 0.72 : 0.28,
      roughness: 0.92,
      side: THREE.DoubleSide
    });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff5db });

    const g = new THREE.Group();
    const h = item.height || 24;
    const w = item.size_x;
    const d = item.size_y;
    const cx = item.x + w / 2;
    const cz = item.y + d / 2;
    this._addContactShadow(g, cx, cz, w + 6, d + 6, 0.36);

    // Outer beveled champagne-pewter rectangular cabinet frame
    this._addRoundedBox(g, cx, h / 2, cz, w, h, d, 0.45, trimMat, true);

    // Recessed reflective silver-glass mirror panels on top & all 4 vertical sides
    const inset = 2.0;
    this._addBox(g, cx, h + 0.05, cz, Math.max(4, w - inset * 2), 0.16, Math.max(4, d - inset * 2), mirrorMat);
    this._addBox(g, cx, h / 2, cz + d / 2 + 0.04, Math.max(4, w - inset * 2), Math.max(4, h - inset * 2), 0.14, mirrorMat);
    this._addBox(g, cx, h / 2, cz - d / 2 - 0.04, Math.max(4, w - inset * 2), Math.max(4, h - inset * 2), 0.14, mirrorMat);
    this._addBox(g, cx + w / 2 + 0.04, h / 2, cz, 0.14, Math.max(4, h - inset * 2), Math.max(4, d - inset * 2), mirrorMat);
    this._addBox(g, cx - w / 2 - 0.04, h / 2, cz, 0.14, Math.max(4, h - inset * 2), Math.max(4, d - inset * 2), mirrorMat);

    // Subtle crisp inner bevel trim lines framing the top mirror
    const bevelMat = new THREE.MeshStandardMaterial({ color: 0x6f6356, roughness: 0.4, metalness: 0.5 });
    this._addBox(g, cx, h + 0.02, cz + d / 2 - inset, w - inset * 2 + 0.4, 0.12, 0.35, bevelMat);
    this._addBox(g, cx, h + 0.02, cz - d / 2 + inset, w - inset * 2 + 0.4, 0.12, 0.35, bevelMat);
    this._addBox(g, cx + w / 2 - inset, h + 0.02, cz, 0.35, 0.12, d - inset * 2 + 0.4, bevelMat);
    this._addBox(g, cx - w / 2 + inset, h + 0.02, cz, 0.35, 0.12, d - inset * 2 + 0.4, bevelMat);

    // Tall Sculpted Brushed-Gold Pedestal Lamp (flared circular base + slender organic undulating gold stem!)
    const lx = cx;
    const lz = cz;
    const goldProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(4.4, 0.0),
      new THREE.Vector2(4.2, 0.55),
      new THREE.Vector2(2.3, 1.3),
      new THREE.Vector2(1.35, 2.8),
      new THREE.Vector2(1.15, 6.0),
      new THREE.Vector2(1.45, 9.2),
      new THREE.Vector2(1.1, 12.2),
      new THREE.Vector2(1.65, 15.2),
      new THREE.Vector2(1.8, 16.4),
      new THREE.Vector2(0.95, 17.2)
    ];
    const lampPedestal = new THREE.Mesh(new THREE.LatheGeometry(goldProfile, 32), goldMat);
    lampPedestal.position.set(lx, h + 0.1, lz);
    lampPedestal.castShadow = true;
    g.add(lampPedestal);

    // Warm glowing inner bulb core
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 12), bulbMat);
    bulb.position.set(lx, h + 21.2, lz);
    g.add(bulb);

    // Large straight-sided cylindrical off-white linen drum shade (matches uploaded photo!)
    const shadeH = 12.4;
    const shadeR = Math.min(8.8, Math.min(w, d) * 0.43);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(shadeR - 0.25, shadeR, shadeH, 36, 1, true), shadeMat);
    shade.position.set(lx, h + 16.8 + shadeH / 2, lz);
    shade.castShadow = true;
    g.add(shade);

    this.sceneGroup.add(g);
  }

  _buildCoffeeTable(item) {
    const walnutMat = new THREE.MeshStandardMaterial({ color: 0x593d2b, roughness: 0.36 });
    const g = new THREE.Group();
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 6, item.size_y + 6, 0.34);
    this._addRoundedBox(g, item.x + item.size_x / 2, item.height - 4.2, item.y + item.size_y / 2, item.size_x, 8.4, item.size_y, 0.6, walnutMat, true);
    for (const lx of [item.x + 2.8, item.x + item.size_x - 2.8]) {
      for (const lz of [item.y + 2.8, item.y + item.size_y - 2.8]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.55, item.height - 8.4, 12), walnutMat);
        leg.position.set(lx, (item.height - 8.4) / 2, lz);
        g.add(leg);
      }
    }
    this.sceneGroup.add(g);
  }

  _buildTV(tv, room, finishes) {
    // True 3D Curved Samsung 55" 4K Smart TV (UN55MU6500F):
    // 48.9" W × 28.3" H × 4.4" body depth (4200R = 165.35" curvature radius) + VESA 400×400mm spacer mount!
    const mode = finishes.tvMode || "off";
    const tvTex = this.tex.tvMaps[mode] || this.tex.tvMaps.off;
    const isFrameArt = mode === "frame_art";
    const isOff = mode === "off";

    const bezelMat = isFrameArt
      ? new THREE.MeshStandardMaterial({ color: 0xc29a6c, roughness: 0.45 })
      : new THREE.MeshPhysicalMaterial({ color: 0x0d0e11, roughness: 0.24, metalness: 0.38, clearcoat: 0.42 });
    const backShellMat = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.52, metalness: 0.22 });
    const chromeTrimMat = new THREE.MeshStandardMaterial({ color: 0x45484f, roughness: 0.22, metalness: 0.85 });
    const screenMat = new THREE.MeshPhysicalMaterial({
      map: tvTex,
      emissiveMap: isOff ? null : tvTex,
      emissive: isOff ? 0x000000 : 0xffffff,
      emissiveIntensity: isOff ? 0 : isFrameArt ? (this.lightingMode === "evening" ? 0.45 : 0.22) : (this.lightingMode === "evening" ? 0.92 : 0.34),
      roughness: isFrameArt ? 0.55 : isOff ? 0.13 : 0.12,
      metalness: isOff ? 0.08 : 0.0,
      clearcoat: isFrameArt ? 0.1 : 0.82,
      clearcoatRoughness: 0.12,
      side: THREE.FrontSide
    });
    const armMat = new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.35, metalness: 0.78 });
    const jointMat = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.28, metalness: 0.88 });

    // Realistic minimum projection: 4.4" curved chassis + ~2.1" folded full-motion VESA bracket = 6.5" min center depth!
    const ext = Math.max(6.5, Math.min(30, tv.arm_extension_in ?? 6.5));
    const swivelRad = -((tv.swivel_angle_deg || 0) * Math.PI) / 180;
    const tiltRad = -((tv.tilt_angle_deg || 0) * Math.PI) / 180;
    const yH = tv.mount_center_z || 52;
    const wall = tv.wall || "back";
    const tvW = tv.width || 48.9;
    const tvH = tv.height || 28.3;
    const curveR = tv.curve_radius_in || 165.35; // 4200R = 165.35" (subtle realistic 1.82" forward wing curve)

    const mountRoot = new THREE.Group();
    if (wall === "right") {
      mountRoot.position.set(room.back_wall_width, 0, tv.x_center);
      mountRoot.rotation.y = -Math.PI / 2;
    } else if (wall === "left") {
      mountRoot.position.set(0, 0, tv.x_center);
      mountRoot.rotation.y = Math.PI / 2;
    } else {
      mountRoot.position.set(tv.x_center, 0, 0);
    }

    // Heavy-duty steel wall mount plate anchored into studs/SnapToggles
    this._addRoundedBox(mountRoot, 0, yH, 0.75, 16, 10, 1.5, 0.25, armMat, true);

    // Dual-stage articulating arm behind the VESA spacer plate (VESA back sits at ext - 2.4")
    const vesaBackZ = Math.max(2.6, ext - 2.6);
    if (ext > 8.0) {
      const midZ = Math.max(2.0, 1.5 + (vesaBackZ - 1.5) * 0.48);
      const bendX = Math.max(2.5, Math.min(9.0, (28 - ext) * 0.34));
      const buildArmSeg = (x1, z1, x2, z2, yOff) => {
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        const seg = new THREE.Mesh(new RoundedBoxGeometry(1.3, 1.4, len, 2, 0.2), armMat);
        seg.position.set((x1 + x2) / 2, yH + yOff, (z1 + z2) / 2);
        seg.rotation.y = Math.atan2(dx, dz);
        seg.castShadow = true;
        mountRoot.add(seg);
      };
      for (const yOff of [-2.6, 2.6]) {
        buildArmSeg(-3.2, 1.5, -bendX, midZ, yOff);
        buildArmSeg(-bendX, midZ, -1.8, vesaBackZ, yOff);
        buildArmSeg(3.2, 1.5, bendX, midZ, yOff);
        buildArmSeg(bendX, midZ, 1.8, vesaBackZ, yOff);
      }
      for (const ex of [-bendX, bendX]) {
        const pinZ = Math.min(midZ, vesaBackZ - Math.abs(ex) * Math.abs(Math.sin(swivelRad)) - 0.8);
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 6.8, 14), jointMat);
        pin.position.set(ex, yH, Math.max(1.6, pinZ));
        mountRoot.add(pin);
      }
    } else {
      // Realistic folded full-motion bracket + Samsung curved VESA spacer depth behind TV
      this._addRoundedBox(mountRoot, 0, yH, 1.5 + (vesaBackZ - 1.5) * 0.5, 11, 8.5, Math.max(1.5, vesaBackZ - 1.2), 0.2, armMat, true);
    }

    const pivot = new THREE.Group();
    pivot.position.set(0, yH, ext);
    pivot.rotation.y = swivelRad;

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.x = tiltRad;

    // 400×400mm VESA mounting plate + curved Samsung spacer standoffs behind the TV back
    this._addRoundedBox(tiltGroup, 0, 0, -2.2, 16, 15.5, 0.85, 0.2, jointMat);
    for (const [sx, sy] of [[-7.2, -7.2], [7.2, -7.2], [-7.2, 7.2], [7.2, 7.2]]) {
      const spacer = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.4, 12), chromeTrimMat);
      spacer.rotation.x = Math.PI / 2;
      spacer.position.set(sx, sy, -1.5);
      tiltGroup.add(spacer);
    }

    // Build authentic 32-segment 4200R CURVED TV Body (front curved screen + curved bezel + curved rear chassis)
    const buildCurvedPanel = (w, h, zOffset, thickness, frontMat, rearMat) => {
      const segs = 32;
      const halfAngle = Math.asin(Math.min(0.95, (w / 2) / curveR));
      const group = new THREE.Group();

      // Front curved surface (concave toward +Z viewer: wingtips curve forward +1.82"!)
      const fPos = [];
      const fUv = [];
      const fIdx = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = -halfAngle + 2 * halfAngle * u;
        const px = Math.sin(a) * curveR;
        const pz = zOffset + (curveR - Math.cos(a) * curveR);
        fPos.push(px, h / 2, pz);
        fPos.push(px, -h / 2, pz);
        fUv.push(u, 1);
        fUv.push(u, 0);
        if (i < segs) {
          const k = i * 2;
          fIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      const fGeo = new THREE.BufferGeometry();
      fGeo.setAttribute("position", new THREE.Float32BufferAttribute(fPos, 3));
      fGeo.setAttribute("uv", new THREE.Float32BufferAttribute(fUv, 2));
      fGeo.setIndex(fIdx);
      fGeo.computeVertexNormals();
      const fMesh = new THREE.Mesh(fGeo, frontMat);
      fMesh.castShadow = true;
      fMesh.receiveShadow = true;
      group.add(fMesh);

      if (thickness > 0 && rearMat) {
        // Curved rear shell & top/bottom/side rim bands (tapers slightly thinner toward curved edges like real Samsung MU6500!)
        const bPos = [];
        const bIdx = [];
        const rimPos = [];
        const rimIdx = [];
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = -halfAngle + 2 * halfAngle * u;
          const edgeFactor = Math.abs(u - 0.5) * 2; // 0 at center, 1 at edges
          const localThick = thickness * (1.0 - 0.42 * edgeFactor);
          const px = Math.sin(a) * curveR;
          const pzFront = zOffset + (curveR - Math.cos(a) * curveR);
          const pzBack = pzFront - localThick;
          bPos.push(px, h / 2, pzBack);
          bPos.push(px, -h / 2, pzBack);
          if (i < segs) {
            const k = i * 2;
            bIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
          }
          // Top & bottom curved bezel edges
          rimPos.push(px, h / 2, pzFront, px, h / 2, pzBack, px, -h / 2, pzFront, px, -h / 2, pzBack);
          if (i < segs) {
            const r0 = i * 4;
            const r1 = (i + 1) * 4;
            // Top rim
            rimIdx.push(r0, r1, r0 + 1, r1, r1 + 1, r0 + 1);
            // Bottom rim
            rimIdx.push(r0 + 2, r0 + 3, r1 + 2, r1 + 2, r0 + 3, r1 + 3);
          }
        }
        // Left & right end caps
        const l0 = 0, rEnd = segs * 4;
        rimIdx.push(l0, l0 + 1, l0 + 2, l0 + 1, l0 + 3, l0 + 2);
        rimIdx.push(rEnd, rEnd + 2, rEnd + 1, rEnd + 1, rEnd + 2, rEnd + 3);

        const bGeo = new THREE.BufferGeometry();
        bGeo.setAttribute("position", new THREE.Float32BufferAttribute(bPos, 3));
        bGeo.setIndex(bIdx);
        bGeo.computeVertexNormals();
        const bMesh = new THREE.Mesh(bGeo, rearMat);
        bMesh.castShadow = true;
        group.add(bMesh);

        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute("position", new THREE.Float32BufferAttribute(rimPos, 3));
        rGeo.setIndex(rimIdx);
        rGeo.computeVertexNormals();
        group.add(new THREE.Mesh(rGeo, bezelMat));
      }
      return group;
    };

    // Outer curved bezel chassis (2.1" center thickness + 1.82" forward wing curve ≈ 4.0–4.4" true UN55MU6500F depth!)
    tiltGroup.add(buildCurvedPanel(tvW, tvH, 0.0, 2.2, bezelMat, backShellMat));
    // Inner curved OLED/4K glass display panel recessed 0.08" forward of bezel
    tiltGroup.add(buildCurvedPanel(tvW - 1.1, tvH - 1.1, 0.09, 0, screenMat, null));

    pivot.add(tiltGroup);
    mountRoot.add(pivot);
    this.sceneGroup.add(mountRoot);
  }

  _buildCurtainSystem(state, cs, finishes) {
    const H = state.room.ceiling_height;
    const trackY = H - 0.75;
    const trackMat = new THREE.MeshStandardMaterial({ color: 0xf1efea, roughness: 0.28, metalness: 0.42 });

    const r = Math.min(cs.cornerRadius, Math.max(2, (cs.frontY - (cs.backY || 0)) * 0.35));
    const W = state.room.back_wall_width;
    const pts = [];
    if (cs.side === "straight") {
      for (let i = 0; i <= 32; i++) pts.push(new THREE.Vector3(W * (i / 32), trackY, cs.frontY));
    } else if (cs.side === "window_u") {
      const bY = cs.backY || 0;
      for (let i = 0; i <= 14; i++) pts.push(new THREE.Vector3((cs.trackX - r) * (i / 14), trackY, bY));
      for (let i = 1; i <= 10; i++) {
        const a = -Math.PI / 2 + (Math.PI / 2) * (i / 10);
        pts.push(new THREE.Vector3(cs.trackX - r + Math.cos(a) * r, trackY, bY + r + Math.sin(a) * r));
      }
      for (let i = 1; i <= 16; i++) pts.push(new THREE.Vector3(cs.trackX, trackY, bY + r + (cs.frontY - bY - 2 * r) * (i / 16)));
      for (let i = 1; i <= 10; i++) {
        const a = (Math.PI / 2) * (i / 10);
        pts.push(new THREE.Vector3(cs.trackX - r + Math.cos(a) * r, trackY, cs.frontY - r + Math.sin(a) * r));
      }
      for (let i = 1; i <= 14; i++) pts.push(new THREE.Vector3((cs.trackX - r) * (1 - i / 14), trackY, cs.frontY));
    } else {
      for (let i = 0; i <= 20; i++) pts.push(new THREE.Vector3(cs.trackX, trackY, (cs.frontY - r) * (i / 20)));
      if (cs.side === "left") {
        for (let i = 1; i <= 14; i++) {
          const a = (Math.PI / 2) * (i / 14);
          pts.push(new THREE.Vector3(cs.trackX - r + Math.cos(a) * r, trackY, cs.frontY - r + Math.sin(a) * r));
        }
        for (let i = 1; i <= 18; i++) pts.push(new THREE.Vector3((cs.trackX - r) * (1 - i / 18), trackY, cs.frontY));
      } else {
        for (let i = 1; i <= 14; i++) {
          const a = Math.PI - (Math.PI / 2) * (i / 14);
          pts.push(new THREE.Vector3(cs.trackX + r + Math.cos(a) * r, trackY, cs.frontY - r + Math.sin(a) * r));
        }
        for (let i = 1; i <= 18; i++) pts.push(new THREE.Vector3(cs.trackX + r + (W - (cs.trackX + r)) * (i / 18), trackY, cs.frontY));
      }
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    this.curtainGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 84, 0.62, 10, false), trackMat));

    // Tiny architectural ceiling mounting brackets every ~20" along the track!
    for (let u = 0.06; u <= 0.96; u += 0.15) {
      const bp = curve.getPoint(u);
      this._addBox(this.curtainGroup, bp.x, H - 0.35, bp.z, 1.4, 0.7, 1.4, trackMat);
    }

    const openFrac = Math.max(0, Math.min(1, (state.curtain.open_pct || 0) / 100));
    const meshTop = state.curtain.mesh_header_in || 0;
    const bottomY = trackY - cs.dropLength;
    const fabricTopY = trackY - meshTop;

    const cKey = finishes.curtains || "oatmeal";
    const cMap = this.tex.curtainMaps[cKey] || this.tex.curtainMaps.oatmeal;
    const curtainMat = new THREE.MeshStandardMaterial({
      map: cMap,
      bumpMap: this.tex.linenBump,
      bumpScale: 0.24,
      roughness: 0.90,
      side: THREE.DoubleSide
    });
    const meshMat = new THREE.MeshStandardMaterial({
      color: 0xf2ede4,
      roughness: 0.9,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide
    });

    const cornerT = cs.side === "straight" || cs.side === "window_u"
      ? 0.50
      : Math.min(0.74, Math.max(0.55, cs.legA / Math.max(1, cs.legA + cs.legB)));
    const panelRanges = [
      [0.0, Math.max(0.16, cornerT * (1 - openFrac * 0.58))],
      [Math.min(0.95, cornerT + openFrac * (0.94 - cornerT)), 1.0]
    ];

    for (const [t0, t1] of panelRanges) {
      const segs = 96; // Silky high-res S-fold drapery!
      const buildRibbon = (yTop, yBot, mat) => {
        const positions = [];
        const uvs = [];
        const indices = [];
        const pleats = Math.max(12, Math.round((t1 - t0) * 38));
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const t = t0 + (t1 - t0) * u;
          const p = curve.getPoint(t);
          const tan = curve.getTangent(t).normalize();
          const norm = new THREE.Vector3(-tan.z, 0, tan.x);
          const pleat = Math.sin(u * Math.PI * pleats) * 1.72;
          positions.push(p.x + norm.x * pleat, yTop, p.z + norm.z * pleat);
          positions.push(p.x + norm.x * pleat, yBot, p.z + norm.z * pleat);
          uvs.push(u * 4.5, 1);
          uvs.push(u * 4.5, 0);
          if (i < segs) {
            const a = i * 2;
            indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        m.receiveShadow = true;
        this.curtainGroup.add(m);
      };
      buildRibbon(fabricTopY, bottomY, curtainMat);
      if (meshTop > 1) buildRibbon(trackY - 0.5, fabricTopY, meshMat);
    }
  }

  _buildXrayOverlays(state, audit) {
    const scenario = getActiveScenario(state);
    const f = getFurnitureMap(scenario);
    if (f.crib && f.crib.visible) {
      const c = f.crib;
      const sx = Math.max(0, c.x - 24);
      const sw = c.x + c.size_x - sx;
      const sh = c.size_y + 24;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(sw, sh),
        new THREE.MeshBasicMaterial({ color: 0x4d8a64, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(sx + sw / 2, 0.7, c.y + sh / 2);
      this.xrayGroup.add(m);
    }
    for (const item of scenario.furniture) {
      const dr = getDrawerRect(item);
      if (!dr) continue;
      const bad = audit.drawerConflicts.some((dc) => dc.owner === item.id);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(dr.size_x, dr.size_y),
        new THREE.MeshBasicMaterial({ color: bad ? 0xc8372d : 0xd69635, transparent: true, opacity: 0.30, side: THREE.DoubleSide })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(dr.x + dr.size_x / 2, 0.85, dr.y + dr.size_y / 2);
      this.xrayGroup.add(m);
    }
    for (const sp of state.room.sprinklers || []) {
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(18, 18, 18, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xc8372d, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
      );
      cyl.position.set(sp.x, state.room.ceiling_height - 9, sp.y);
      this.xrayGroup.add(cyl);
    }
  }

  _addBox(parent, x, y, z, w, h, d, mat, cast = false) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  _addRoundedBox(parent, x, y, z, w, h, d, radius, mat, cast = false) {
    const safeR = Math.min(radius, w * 0.45, h * 0.45, d * 0.45);
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, safeR), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  _addContactShadow(parent, x, z, w, d, opacity = 0.32) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.tex.shadowContact,
      transparent: true,
      opacity,
      depthWrite: false
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, 0.08, z);
    parent.add(plane);
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  _renderFrame() {
    if (this._useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this._clock.getDelta());

    if (this.mode === "walk") {
      if (this._glide) {
        this._glide.t += dt;
        const u = Math.min(1, this._glide.t / this._glide.dur);
        const s = u * u * (3 - 2 * u);
        const a = this._glide.from;
        const b = this._glide.to;
        this.player.x = a.x + (b.x - a.x) * s;
        this.player.z = a.z + (b.z - a.z) * s;
        let dyaw = ((b.yaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (dyaw < -Math.PI) dyaw += Math.PI * 2;
        this.player.yaw = a.yaw + dyaw * s;
        this.player.pitch = a.pitch + (b.pitch - a.pitch) * s;
        this.eyeHeight = a.eye + (b.eye - a.eye) * s;
        if (u >= 1) this._glide = null;
        this._syncWalkCamera();
        this._emitPlayerPose();
      } else if (this.tourActive) {
        this._updateGuidedTour(dt);
      } else {
        const speed = (this.keys.has("shift") ? 72 : 44) * dt;
        let fwd = 0;
        let strafe = 0;
        if (this.keys.has("w") || this.keys.has("arrowup")) fwd += 1;
        if (this.keys.has("s") || this.keys.has("arrowdown")) fwd -= 1;
        if (this.keys.has("d") || this.keys.has("arrowright")) strafe += 1;
        if (this.keys.has("a") || this.keys.has("arrowleft")) strafe -= 1;

        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          fwd /= len;
          strafe /= len;
          const fx = -Math.sin(this.player.yaw);
          const fz = -Math.cos(this.player.yaw);
          const rx = Math.cos(this.player.yaw);
          const rz = -Math.sin(this.player.yaw);
          this._tryMovePlayer((fx * fwd + rx * strafe) * speed, (fz * fwd + rz * strafe) * speed);
          this.player.bobPhase += dt * 8.5;
        }
        this._syncWalkCamera();
      }
    } else {
      this.controls.update();
    }

    this._renderFrame();
  }
}
