/**
 * viewer_3d.js — Cinema-Grade PBR Architectural First-Person Walkthrough Engine
 * Driven 1:1 by data/nursery_state.json (1 Three.js unit = 1 inch).
 *
 * Upgrades:
 *  - PMREM RoomEnvironment realistic PBR reflections & soft bounce light
 *  - 2048x2048 PCFSoftShadowMap + baked radial ambient-occlusion contact shadows
 *  - Volumetric window daylight shafts + dynamic Day / Golden Hour / Evening NYC skyline
 *  - Sculpted furniture using RoundedBoxGeometry, LatheGeometry ceramic lamp, turned crib spindles
 *  - High-res procedural oak plank, bouclé linen, seagrass basket, woven rug & oatmeal drapery textures
 *  - Smooth camera-glide transitions, 24s cinematic Guided Tour, WASD + FPS Look + Touch-friendly mobile support
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { getActiveScenario, getFurnitureMap, getDrawerRect } from "./geometry_engine.js";

export class Viewer3D {
  constructor(containerEl, onPlayerMove = null) {
    this.container = containerEl;
    this.onPlayerMove = onPlayerMove;

    this.mode = "walk"; // "walk" | "orbit"
    this.lightingMode = "daytime"; // "daytime" | "golden" | "evening"
    this.showXray = false;
    this.carryingBaby = false;
    this.eyeHeight = 64;
    this.tourActive = false;
    this.tourT = 0;

    // Smooth camera glide target when clicking vantage presets
    this._glide = null;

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
    this._clock = new THREE.Clock();

    this.sceneGroup = new THREE.Group();
    this.ceilingGroup = new THREE.Group();
    this.curtainGroup = new THREE.Group();
    this.xrayGroup = new THREE.Group();
    this.sunbeamGroup = new THREE.Group();

    this._initTextures();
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

  _initTextures() {
    this._woodTex = this._makeRichOakTexture();
    this._boucleTex = this._makeBoucleFabricTexture();
    this._linenCurtainTex = this._makeOatmealLinenTexture();
    this._rugTex = this._makeJuteRugTexture();
    this._basketTex = this._makeSeagrassTexture();
    this._shadowTex = this._makeContactShadowTexture();
    this._sunbeamTex = this._makeSunbeamTexture();
    this._skylineDay = this._makeSkylineTexture("daytime");
    this._skylineGolden = this._makeSkylineTexture("golden");
    this._skylineNight = this._makeSkylineTexture("evening");
    this._tvTex = this._makeTVScreenTexture();
    this._artTex = this._makeMountainArtTexture();
  }

  _initRenderer() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xebe5dc);
    this.scene.fog = new THREE.Fog(0xebe5dc, 380, 740);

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
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Studio PBR environment map for subtle natural reflections & GI bounce!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this._envRT.texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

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

    // Primary NYC window sunlight with crisp 2048x2048 soft shadows
    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.65);
    this.sunLight.position.set(-85, 110, 58);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 420;
    this.sunLight.shadow.camera.left = -160;
    this.sunLight.shadow.camera.right = 160;
    this.sunLight.shadow.camera.top = 160;
    this.sunLight.shadow.camera.bottom = -160;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);

    // Soft architectural window bounce fill (no harsh dark undersides)
    this.windowFill = new THREE.PointLight(0xeef5ff, 0.55, 220, 1.5);
    this.windowFill.position.set(16, 62, 50);
    this.scene.add(this.windowFill);

    // Foreground ceramic table lamp warm glow
    this.lampLight = new THREE.PointLight(0xffc97d, 0.7, 195, 1.45);
    this.lampLight.position.set(27, 42, 120);
    this.lampLight.castShadow = false;
    this.scene.add(this.lampLight);

    // Kitchen overhead soft warm ambient fill
    this.kitchenLight = new THREE.PointLight(0xfff1dc, 0.45, 240, 1.5);
    this.kitchenLight.position.set(92, 92, 168);
    this.scene.add(this.kitchenLight);

    // Nursery gentle warm fill (dims nicely at night!)
    this.nurseryLight = new THREE.PointLight(0xffe1b8, 0.35, 130, 1.7);
    this.nurseryLight.position.set(126, 76, 36);
    this.scene.add(this.nurseryLight);

    // Subtle KALLAX shelf ambient warmth (living-room side in evening!)
    this.shelfAccentLight = new THREE.PointLight(0xffcf91, 0.0, 95, 1.8);
    this.shelfAccentLight.position.set(70, 56, 38);
    this.scene.add(this.shelfAccentLight);

    // TV screen ambient glow
    this.tvLight = new THREE.PointLight(0x98bde6, 0.08, 110, 1.6);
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
        if (this.tourActive) this.tourActive = false;
        this._glide = null;
      }
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    // Pointer / Touch look (works effortlessly on desktop mouse, trackpad, iPad & iPhone!)
    dom.addEventListener("pointerdown", (e) => {
      if (this.mode !== "walk") return;
      if (this.tourActive) this.tourActive = false;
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
      if (this.mode === "walk" && dom.requestPointerLock) {
        dom.requestPointerLock();
      }
    });

    // Smooth wheel stroll forward/back in Walk Mode
    dom.addEventListener("wheel", (e) => {
      if (this.mode !== "walk") return;
      e.preventDefault();
      if (this.tourActive) this.tourActive = false;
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
    this.camera.fov = isWalk ? 60 : 45;
    this.camera.updateProjectionMatrix();
    this.renderer.domElement.style.cursor = isWalk ? "grab" : "move";

    if (!isWalk && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    if (isWalk) {
      this._syncWalkCamera();
    } else {
      this.tourActive = false;
      this._glide = null;
      this.setCameraPreset("isometric");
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

  startGuidedTour() {
    this.setMode("walk");
    this.eyeHeight = 62;
    this._glide = null;
    this.player.pinchAlert = null;
    this.tourActive = true;
    this.tourT = 0;
  }

  stopGuidedTour() {
    this.tourActive = false;
  }

  stepDirection(forward, strafe) {
    if (this.mode !== "walk") this.setMode("walk");
    if (this.tourActive) this.tourActive = false;
    this._glide = null;
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const rx = Math.cos(this.player.yaw);
    const rz = -Math.sin(this.player.yaw);
    this._tryMovePlayer(fx * forward + rx * strafe, fz * forward + rz * strafe);
  }

  turnBy(deltaYaw) {
    if (this.mode !== "walk") this.setMode("walk");
    if (this.tourActive) this.tourActive = false;
    this._glide = null;
    this.player.yaw += deltaYaw;
    this._emitPlayerPose();
  }

  setLightingMode(mode) {
    this.lightingMode = mode;
    if (mode === "daytime") {
      this.scene.background = new THREE.Color(0xede7de);
      this.scene.fog.color.setHex(0xede7de);
      this.scene.environmentIntensity = 0.45;
      this.hemiLight.intensity = 0.75;
      this.hemiLight.color.setHex(0xfffdf8);
      this.sunLight.intensity = 1.75;
      this.sunLight.color.setHex(0xfff5e4);
      this.sunLight.position.set(-85, 115, 58);
      this.windowFill.intensity = 0.65;
      this.windowFill.color.setHex(0xeaf3ff);
      this.lampLight.intensity = 0.55;
      this.kitchenLight.intensity = 0.48;
      this.nurseryLight.intensity = 0.35;
      this.shelfAccentLight.intensity = 0.08;
      this.tvLight.intensity = 0.08;
      this.renderer.toneMappingExposure = 1.08;
    } else if (mode === "golden") {
      this.scene.background = new THREE.Color(0xe5d4be);
      this.scene.fog.color.setHex(0xe5d4be);
      this.scene.environmentIntensity = 0.36;
      this.hemiLight.intensity = 0.55;
      this.hemiLight.color.setHex(0xffe4bc);
      this.sunLight.intensity = 2.15;
      this.sunLight.color.setHex(0xffb463);
      this.sunLight.position.set(-110, 48, 62);
      this.windowFill.intensity = 0.6;
      this.windowFill.color.setHex(0xffd29e);
      this.lampLight.intensity = 1.45;
      this.kitchenLight.intensity = 0.42;
      this.nurseryLight.intensity = 0.22;
      this.shelfAccentLight.intensity = 0.45;
      this.tvLight.intensity = 0.18;
      this.renderer.toneMappingExposure = 1.04;
    } else {
      // Cozy Evening / Naptime: warm living room, peaceful darkened nursery
      this.scene.background = new THREE.Color(0x161922);
      this.scene.fog.color.setHex(0x161922);
      this.scene.environmentIntensity = 0.11;
      this.hemiLight.intensity = 0.18;
      this.hemiLight.color.setHex(0x637396);
      this.sunLight.intensity = 0.14;
      this.sunLight.color.setHex(0x6c88bd);
      this.windowFill.intensity = 0.18;
      this.windowFill.color.setHex(0x4b6a9c);
      this.lampLight.intensity = 3.1;
      this.kitchenLight.intensity = 0.72;
      this.nurseryLight.intensity = 0.05;
      this.shelfAccentLight.intensity = 0.95;
      this.tvLight.intensity = 1.25;
      this.renderer.toneMappingExposure = 1.0;
    }
  }

  setXray(val) {
    this.showXray = val;
    this.xrayGroup.visible = val;
  }

  setCameraPreset(preset, instant = false) {
    this.tourActive = false;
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
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();

    const spots = {
      north_star: { x: 74, z: 162, yaw: 0.0, pitch: -0.06, eye: 64 },
      sofa_tv: { x: 24, z: 46, yaw: -0.34, pitch: 0.03, eye: 40 },
      nursery_crib: { x: 105, z: 48, yaw: -0.82, pitch: -0.24, eye: 64 },
      entry_pinch: { x: 118, z: 132, yaw: 0.14, pitch: -0.09, eye: 64 },
      nursery_lookout: { x: 108, z: 26, yaw: 2.85, pitch: -0.05, eye: 64 }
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
      // Smooth 0.65s cinema glide to vantage point!
      this._glide = {
        t: 0,
        dur: 0.65,
        from: { x: this.player.x, z: this.player.z, yaw: this.player.yaw, pitch: this.player.pitch, eye: this.eyeHeight },
        to: sp
      };
    }
  }

  exportSnapshotPNG() {
    this.renderer.render(this.scene, this.camera);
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
  }

  renderState(state, audit) {
    this._state = state;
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

    this._buildRoomShell(room);
    this._buildSunbeams(room);
    this._buildTV(state.tv);

    for (const item of scenario.furniture) {
      if (!item.visible) continue;
      if (item.id === "sofa_regular" || item.id === "sofa_chaise") {
        this._buildSofaPiece(item);
      } else if (item.id === "kallax") {
        this._buildKallax(item, state.kallax_config, scenario.kallax_variant);
      } else if (item.id === "crib") {
        this._buildCrib(item);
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

    this._buildCurtainSystem(state, audit.curtainSpec);
    this._buildXrayOverlays(state, audit);
    this.xrayGroup.visible = this.showXray;
    this.ceilingGroup.visible = this.mode === "walk";

    if (f.lamp_table && f.lamp_table.visible) {
      this.lampLight.position.set(
        f.lamp_table.x + f.lamp_table.size_x / 2,
        f.lamp_table.height + 16,
        f.lamp_table.y + f.lamp_table.size_y / 2
      );
    }
    if (f.kallax && f.kallax.visible) {
      this.shelfAccentLight.position.set(f.kallax.x - 6, f.kallax.height * 0.72, f.kallax.y + f.kallax.size_y * 0.5);
    }
    this.tvLight.position.set(state.tv.x_center, state.tv.mount_center_z, 12);
  }

  _tryMovePlayer(dx, dz) {
    if (!this._state) return;
    const room = this._state.room;
    const margin = 6;
    const minX = margin;
    const maxX = room.back_wall_width - margin;
    const minZ = margin;
    const maxZ = room.depth_to_cutoff + 92;

    // FREE WALK: Never trap or block the user from exploring inside the room!
    // Clamp gently to outer apartment walls, and report non-blocking pinch awareness if brushing tight furniture.
    this.player.x = Math.max(minX, Math.min(maxX, this.player.x + dx));
    this.player.z = Math.max(minZ, Math.min(maxZ, this.player.z + dz));

    const radius = this.carryingBaby ? 11.5 : 8.5;
    let tightHits = [];
    for (const c of this.colliders) {
      const closestX = Math.max(c.minX, Math.min(this.player.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(this.player.z, c.maxZ));
      if (Math.hypot(this.player.x - closestX, this.player.z - closestZ) < radius) {
        tightHits.push(c.label);
      }
    }

    if (tightHits.length >= 2) {
      this.player.pinchAlert = `Tight squeeze: ${tightHits[0]} ↔ ${tightHits[1]}${this.carryingBaby ? " (Carrying Baby)" : ""}`;
    } else if (tightHits.length === 1) {
      this.player.pinchAlert = `Passing close to ${tightHits[0]}${this.carryingBaby ? " (24\" carry width)" : ""}`;
    } else {
      this.player.pinchAlert = null;
    }
    this._emitPlayerPose();
  }

  _syncWalkCamera() {
    const bob = Math.sin(this.player.bobPhase) * 0.42;
    this.camera.position.set(this.player.x, this.eyeHeight + bob, this.player.z);
    const euler = new THREE.Euler(this.player.pitch, this.player.yaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(euler);
  }

  _emitPlayerPose() {
    if (this.onPlayerMove) {
      this.onPlayerMove({
        x: this.player.x,
        y: this.player.z,
        yaw: this.player.yaw,
        mode: this.mode,
        pinchAlert: this.player.pinchAlert
      });
    }
  }

  _updateGuidedTour(dt) {
    const keyframes = [
      { t: 0.0, x: 74, z: 164, yaw: 0.0, pitch: -0.05 },     // Grand opening view from kitchen
      { t: 4.0, x: 118, z: 138, yaw: 0.14, pitch: -0.08 },   // Walking toward fridge/Babyletto entry
      { t: 8.0, x: 113, z: 90, yaw: 0.08, pitch: -0.08 },    // Stepping through nursery threshold
      { t: 12.0, x: 105, z: 42, yaw: -0.84, pitch: -0.24 },  // Standing beside Oliver's oak crib
      { t: 15.0, x: 108, z: 68, yaw: 0.95, pitch: -0.05 },   // Looking back out across living space
      { t: 19.0, x: 56, z: 76, yaw: 0.38, pitch: -0.03 },    // Gliding past chaise into living area
      { t: 23.0, x: 46, z: 54, yaw: 0.16, pitch: 0.01 }      // Settling in front of swiveled TV & KALLAX
    ];
    this.tourT += dt;
    const total = keyframes[keyframes.length - 1].t;
    if (this.tourT >= total) {
      this.tourActive = false;
      this._emitPlayerPose();
      return;
    }
    let i = 0;
    while (i < keyframes.length - 2 && keyframes[i + 1].t < this.tourT) i++;
    const a = keyframes[i];
    const b = keyframes[i + 1];
    const u = Math.max(0, Math.min(1, (this.tourT - a.t) / (b.t - a.t)));
    const s = u * u * (3 - 2 * u);
    this.player.x = a.x + (b.x - a.x) * s;
    this.player.z = a.z + (b.z - a.z) * s;
    this.player.yaw = a.yaw + (b.yaw - a.yaw) * s;
    this.player.pitch = a.pitch + (b.pitch - a.pitch) * s;
    this.player.bobPhase += dt * 5.8;
    this._syncWalkCamera();
    this._emitPlayerPose();
  }

  _buildRoomShell(room) {
    const W = room.back_wall_width;
    const D = room.depth_to_cutoff + 108;
    const H = room.ceiling_height;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.88, metalness: 0.0 });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xf8f5f0, roughness: 0.95 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xfbf9f5, roughness: 0.45 });
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: this._woodTex,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.18,
      clearcoatRoughness: 0.35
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

    // Woven textured warm jute rug with soft border trim
    const rugMat = new THREE.MeshStandardMaterial({ map: this._rugTex, roughness: 0.96 });
    const rugBorderMat = new THREE.MeshStandardMaterial({ color: 0xcab69b, roughness: 0.95 });
    const rug = new THREE.Mesh(new RoundedBoxGeometry(73, 0.55, 94, 2, 0.2), rugMat);
    rug.position.set(40, 0.25, 56);
    rug.receiveShadow = true;
    this.sceneGroup.add(rug);
    this._addBox(this.sceneGroup, 40, 0.12, 56, 74.2, 0.24, 95.2, rugBorderMat);

    // Back wall + crisp baseboard
    this._addBox(this.sceneGroup, W / 2, H / 2, -1.5, W + 6, H, 3, wallMat);
    this._addBox(this.sceneGroup, W / 2, 2.2, 0.35, W, 4.4, 0.7, trimMat);

    // Framed fine-art mountain landscape on living-room back wall (with matte & oak frame)
    const frameOak = new THREE.MeshStandardMaterial({ color: 0xb99165, roughness: 0.48 });
    const artGlass = new THREE.MeshPhysicalMaterial({ map: this._artTex, roughness: 0.28, clearcoat: 0.45 });
    this._addBox(this.sceneGroup, 10, 56, 0.45, 16.5, 22, 0.9, frameOak, true);
    const artMesh = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 20), artGlass);
    artMesh.position.set(10, 56, 0.95);
    this.sceneGroup.add(artMesh);

    // Right wall + baseboard
    const rightLen = room.right_wall_to_fridge;
    this._addBox(this.sceneGroup, W + 1.5, H / 2, rightLen / 2 - 1.5, 3, H, rightLen + 3, wallMat);
    this._addBox(this.sceneGroup, W - 0.35, 2.2, rightLen / 2, 0.7, 4.4, rightLen, trimMat);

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

    // Dynamic Manhattan skyline outside window (Day / Golden / Night!)
    const winW = win.y_end - win.y_start;
    const winH = win.top_height - win.sill_height;
    const skyTex = this.lightingMode === "evening"
      ? this._skylineNight
      : this.lightingMode === "golden"
      ? this._skylineGolden
      : this._skylineDay;
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex });
    const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(winW + 18, winH + 18), skyMat);
    skyPlane.rotation.y = Math.PI / 2;
    skyPlane.position.set(-14, win.sill_height + winH / 2, (win.y_start + win.y_end) / 2);
    this.sceneGroup.add(skyPlane);

    // Realistic double-hung dark aluminum NYC mullions + deep sill + cordless roller shade
    const mullionMat = new THREE.MeshStandardMaterial({ color: 0x2c2c2b, roughness: 0.35, metalness: 0.55 });
    const winMidZ = (win.y_start + win.y_end) / 2;
    this._addBox(this.sceneGroup, -2.5, win.sill_height + 0.6, winMidZ, 6.8, 1.4, winW + 2, trimMat);
    this._addBox(this.sceneGroup, -4.5, win.sill_height + winH / 2, winMidZ, 1.4, 1.8, winW, mullionMat); // horizontal meeting rail
    this._addBox(this.sceneGroup, -4.5, win.sill_height + winH / 2, win.y_start + 1, 1.4, winH, 1.6, mullionMat);
    this._addBox(this.sceneGroup, -4.5, win.sill_height + winH / 2, win.y_end - 1, 1.4, winH, 1.6, mullionMat);

    // Roller shade cassette + translucent beige shade + weighted cordless bottom bar
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xd9cbb6,
      roughness: 0.9,
      transparent: true,
      opacity: this.lightingMode === "evening" ? 0.94 : 0.84
    });
    const shadeDrop = this.lightingMode === "evening" ? winH * 0.55 : winH * 0.36;
    this._addBox(this.sceneGroup, -1.2, win.top_height - 1.2, winMidZ, 2.4, 2.4, winW - 0.5, trimMat);
    this._addBox(this.sceneGroup, -1.0, win.top_height - 2 - shadeDrop / 2, winMidZ, 0.4, shadeDrop, winW - 1.2, shadeMat);
    this._addBox(this.sceneGroup, -1.0, win.top_height - 2 - shadeDrop, winMidZ, 0.9, 1.1, winW - 1.2, trimMat);

    // 12" Structural Column + Baseboard Wrap
    this._addBox(
      this.sceneGroup,
      room.beam_inward_projection / 2,
      H / 2,
      room.depth_to_cutoff + room.beam_length_y / 2,
      room.beam_inward_projection,
      H,
      room.beam_length_y,
      wallMat,
      true
    );
    this._addBox(
      this.sceneGroup,
      room.beam_inward_projection / 2,
      2.2,
      room.depth_to_cutoff + room.beam_length_y / 2,
      room.beam_inward_projection + 0.8,
      4.4,
      room.beam_length_y + 0.8,
      trimMat
    );

    // Overhead Dropped Ceiling Soffit Beam
    this._addBox(
      this.ceilingGroup,
      W / 2,
      H - room.soffit_drop / 2,
      (room.soffit_y_start + room.soffit_y_end) / 2,
      W + 6,
      room.soffit_drop,
      room.soffit_y_end - room.soffit_y_start,
      ceilingMat
    );

    // Realistic Flush Concealed Fire Sprinkler Escutcheons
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

    // === KITCHEN & DINING BACKDROP (360° Full Apartment Feel) ===
    const fr = room.fridge;
    const stainlessMat = new THREE.MeshPhysicalMaterial({
      color: 0xa4aaaf,
      roughness: 0.26,
      metalness: 0.78,
      clearcoat: 0.25
    });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.18, metalness: 0.92 });
    const darkDispenserMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.4 });
    const cabMat = new THREE.MeshStandardMaterial({ color: 0xf8f7f3, roughness: 0.32 });
    const quartzMat = new THREE.MeshPhysicalMaterial({ color: 0xefede8, roughness: 0.18, clearcoat: 0.35 });

    // Detailed French-Door Stainless Fridge
    this._addBox(this.sceneGroup, W + 14, fr.height / 2, fr.y + fr.size_y / 2, 28, fr.height, fr.size_y, stainlessMat, true);
    // Door seam & water dispenser recess on kitchen-facing/left edge
    this._addBox(this.sceneGroup, W - 0.2, fr.height * 0.65, fr.y + fr.size_y * 0.5, 0.5, fr.height * 0.62, 0.4, darkDispenserMat);
    this._addBox(this.sceneGroup, W - 0.2, fr.height * 0.62, fr.y + fr.size_y * 0.22, 0.8, 11, 7.5, darkDispenserMat);
    // Brushed cylindrical handles
    const h1 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 24, 14), chromeMat);
    h1.position.set(W - 1.2, fr.height * 0.65, fr.y + fr.size_y * 0.42);
    this.sceneGroup.add(h1);
    const h2 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 24, 14), chromeMat);
    h2.position.set(W - 1.2, fr.height * 0.65, fr.y + fr.size_y * 0.58);
    this.sceneGroup.add(h2);
    // Upper white cabinet above fridge
    this._addBox(this.sceneGroup, W + 14, fr.height + (H - fr.height) / 2, fr.y + fr.size_y / 2, 28, H - fr.height, fr.size_y, cabMat);

    // Kitchen cabinetry & quartz countertop continuing back
    const kitZ = fr.y + fr.size_y + 44;
    this._addBox(this.sceneGroup, W + 14, 18, kitZ, 26, 36, 88, cabMat);
    this._addBox(this.sceneGroup, W + 13, 36.8, kitZ, 28, 1.6, 88, quartzMat);
    this._addBox(this.sceneGroup, W + 18, 76, kitZ, 16, 32, 88, cabMat);
    this._addBox(this.sceneGroup, W + 28, H / 2, fr.y + 62, 3, H, 136, wallMat);

    // Dining left wall + PTAC unit + second city window
    const dinZ = room.depth_to_cutoff + room.beam_length_y;
    this._addBox(this.sceneGroup, -1.5, H / 2, dinZ + 44, 3, H, 88, wallMat);
    this._addBox(this.sceneGroup, 7, 13, dinZ + 42, 12, 24, 48, cabMat, true);
    this._addBox(this.sceneGroup, 7, 25.3, dinZ + 42, 10, 0.8, 44, mullionMat);
    const dinSky = new THREE.Mesh(new THREE.PlaneGeometry(46, 56), skyMat);
    dinSky.rotation.y = Math.PI / 2;
    dinSky.position.set(0.3, 58, dinZ + 42);
    this.sceneGroup.add(dinSky);

    // Far background wall so no void ever appears
    this._addBox(this.sceneGroup, W / 2 + 12, H / 2, D - 1, W + 40, H, 3, wallMat);
  }

  _buildSunbeams(room) {
    if (this.lightingMode === "evening") return;
    const win = room.window;
    const winMidZ = (win.y_start + win.y_end) / 2;
    const beamColor = this.lightingMode === "golden" ? 0xffcf88 : 0xfff8eb;
    const beamOpacity = this.lightingMode === "golden" ? 0.24 : 0.12;
    const beamMat = new THREE.MeshBasicMaterial({
      color: beamColor,
      alphaMap: this._sunbeamTex,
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
    const fabricMat = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xe6dfd3, roughness: 0.94 });
    const cushionMat = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xede7dc, roughness: 0.96 });
    const pillowWarm = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xc9a989, roughness: 0.92 });
    const pillowTaupe = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xb7a695, roughness: 0.92 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x5d432c, roughness: 0.5 });

    const g = new THREE.Group();
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 8, item.size_y + 8, 0.34);

    // Build sofa piece in local standard orientation (back on -X), then rotate if user rotated sectional!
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
        this._addRoundedBox(
          inner,
          ox + 9 + (localW - 9.4) / 2,
          15.8,
          oz + 7 + cLen * (i + 0.5),
          localW - 9.8,
          6.8,
          cLen - 0.8,
          2.0,
          cushionMat,
          true
        );
        const backC = new THREE.Mesh(new RoundedBoxGeometry(7.2, 14.5, cLen - 1.2, 4, 2.2), cushionMat);
        backC.position.set(ox + 11.8, 24.5, oz + 7 + cLen * (i + 0.5));
        backC.rotation.z = -0.14;
        backC.castShadow = true;
        backC.receiveShadow = true;
        inner.add(backC);
      }
      this._addRoundedBox(inner, 0, 13.8, oz + 3.6, localW, 19.5, 7.2, 1.8, fabricMat, true);

      const p1 = new THREE.Mesh(new RoundedBoxGeometry(4.5, 12.5, 13.5, 4, 1.8), pillowWarm);
      p1.position.set(ox + 17, 23.5, oz + 13);
      p1.rotation.set(0.18, 0.45, -0.22);
      p1.castShadow = true;
      inner.add(p1);

      const p2 = new THREE.Mesh(new RoundedBoxGeometry(4.2, 11, 11.5, 4, 1.7), pillowTaupe);
      p2.position.set(ox + 19, 22.8, oz + 21);
      p2.rotation.set(-0.1, 0.25, -0.26);
      p2.castShadow = true;
      inner.add(p2);
    } else {
      this._addRoundedBox(inner, ox + 9 + (localW - 9.4) / 2, 15.8, oz + (localD - 7) / 2, localW - 9.8, 6.8, localD - 7.8, 2.0, cushionMat, true);
      const backC = new THREE.Mesh(new RoundedBoxGeometry(7.2, 14.5, localD - 8.5, 4, 2.2), cushionMat);
      backC.position.set(ox + 11.8, 24.5, oz + (localD - 7) / 2);
      backC.rotation.z = -0.14;
      backC.castShadow = true;
      inner.add(backC);
      this._addRoundedBox(inner, 0, 13.8, oz + localD - 3.6, localW, 19.5, 7.2, 1.8, fabricMat, true);

      const throwMat = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xd6b896, roughness: 0.96 });
      this._addRoundedBox(inner, ox + localW - 16, 19.4, oz + (localD - 7) / 2, 19, 1.5, localD - 8.2, 0.6, throwMat, true);
      this._addRoundedBox(inner, ox + localW - 6.6, 14.2, oz + (localD - 7) / 2, 1.6, 10.5, localD - 9.2, 0.6, throwMat, true);

      const p3 = new THREE.Mesh(new RoundedBoxGeometry(4.5, 12.5, 13.5, 4, 1.8), pillowTaupe);
      p3.position.set(ox + 17.5, 23.5, oz + localD - 14);
      p3.rotation.set(-0.2, -0.45, -0.22);
      p3.castShadow = true;
      inner.add(p3);
    }

    for (const [lx, lz] of [
      [ox + 3.5, oz + 3.5],
      [ox + localW - 3.5, oz + 3.5],
      [ox + 3.5, oz + localD - 3.5],
      [ox + localW - 3.5, oz + localD - 3.5]
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.75, 2.8, 12), legMat);
      leg.position.set(lx, 1.4, lz);
      inner.add(leg);
    }
    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildKallax(item, kallaxConfig, variant) {
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8f7f3, roughness: 0.34, metalness: 0.02 });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0xf1efea, roughness: 0.45 });
    const basketMat = new THREE.MeshStandardMaterial({ map: this._basketTex, roughness: 0.92 });
    const knobMat = new THREE.MeshStandardMaterial({ color: 0xd4d0c8, roughness: 0.25, metalness: 0.55 });
    const cutoutMat = new THREE.MeshStandardMaterial({ color: 0x4a3822, roughness: 0.9 });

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
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 7, item.size_y + 7, 0.36);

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

    const ceramicCream = new THREE.MeshStandardMaterial({ color: 0xece5da, roughness: 0.4 });
    const warmOak = new THREE.MeshStandardMaterial({ color: 0xc2996b, roughness: 0.5 });
    const bookSage = new THREE.MeshStandardMaterial({ color: 0x748578, roughness: 0.8 });
    const bookSand = new THREE.MeshStandardMaterial({ color: 0xba9f82, roughness: 0.8 });
    const bookCharcoal = new THREE.MeshStandardMaterial({ color: 0x454340, roughness: 0.8 });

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
          const floorY = cy - innerH / 2;
          if (r === 1 && c === 1) {
            this._addBox(inner, -1, floorY + 3.8, cz - 1.8, 7.2, 7.6, 1.4, bookSage, true);
            this._addBox(inner, -1, floorY + 3.4, cz - 0.2, 6.8, 6.8, 1.3, bookSand, true);
            this._addBox(inner, -1, floorY + 3.1, cz + 1.3, 6.6, 6.2, 1.2, bookCharcoal, true);
          } else if (r === 0 && c === 2) {
            const vase = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.6, 6.8, 18), ceramicCream);
            vase.position.set(-1.2, floorY + 3.4, cz);
            vase.castShadow = true;
            inner.add(vase);
          } else if (r === 1 && c === 3) {
            this._addBox(inner, -1, floorY + 0.7, cz, 7.8, 1.3, 9.2, bookSand, true);
            this._addBox(inner, -1, floorY + 1.9, cz, 7.0, 1.1, 8.2, ceramicCream, true);
            const orb = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 14), warmOak);
            orb.position.set(-1, floorY + 4.2, cz);
            orb.castShadow = true;
            inner.add(orb);
          }
        }
      }
    }
    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildCrib(item) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc89d6b, roughness: 0.46 });
    const mattressMat = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xfcfbf8, roughness: 0.94 });
    const g = new THREE.Group();
    const h = item.height || 36;
    const post = 1.9;

    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 6, item.size_y + 6, 0.30);

    // Chamfered corner posts
    for (const [px, pz] of [
      [item.x + post / 2, item.y + post / 2],
      [item.x + item.size_x - post / 2, item.y + post / 2],
      [item.x + post / 2, item.y + item.size_y - post / 2],
      [item.x + item.size_x - post / 2, item.y + item.size_y - post / 2]
    ]) {
      this._addRoundedBox(g, px, h / 2, pz, post, h, post, 0.35, woodMat, true);
    }
    // Rounded top & bottom rails
    for (const ry of [10, h - 1.1]) {
      this._addRoundedBox(g, item.x + item.size_x / 2, ry, item.y + 0.95, item.size_x, 1.8, 1.5, 0.35, woodMat, true);
      this._addRoundedBox(g, item.x + item.size_x / 2, ry, item.y + item.size_y - 0.95, item.size_x, 1.8, 1.5, 0.35, woodMat, true);
      this._addRoundedBox(g, item.x + 0.95, ry, item.y + item.size_y / 2, 1.5, 1.8, item.size_y, 0.35, woodMat, true);
      this._addRoundedBox(g, item.x + item.size_x - 0.95, ry, item.y + item.size_y / 2, 1.5, 1.8, item.size_y, 0.35, woodMat, true);
    }

    // Turned round oak spindles!
    const slatH = h - 12.2;
    const slatY = 10 + slatH / 2;
    const spindleGeo = new THREE.CylinderGeometry(0.42, 0.42, slatH, 10);
    for (let z = item.y + 4; z < item.y + item.size_y - 3; z += 3.1) {
      const s1 = new THREE.Mesh(spindleGeo, woodMat);
      s1.position.set(item.x + 0.95, slatY, z);
      s1.castShadow = true;
      g.add(s1);
      const s2 = new THREE.Mesh(spindleGeo, woodMat);
      s2.position.set(item.x + item.size_x - 0.95, slatY, z);
      s2.castShadow = true;
      g.add(s2);
    }
    for (let x = item.x + 4; x < item.x + item.size_x - 3; x += 3.1) {
      const s3 = new THREE.Mesh(spindleGeo, woodMat);
      s3.position.set(x, slatY, item.y + 0.95);
      s3.castShadow = true;
      g.add(s3);
      const s4 = new THREE.Mesh(spindleGeo, woodMat);
      s4.position.set(x, slatY, item.y + item.size_y - 0.95);
      s4.castShadow = true;
      g.add(s4);
    }

    // Plush rounded firm organic crib mattress (100% AAP Safe Sleep — bare!)
    this._addRoundedBox(g, item.x + item.size_x / 2, 15.2, item.y + item.size_y / 2, item.size_x - 2.4, 5.8, item.size_y - 2.4, 1.2, mattressMat, true);
    this.sceneGroup.add(g);
  }

  _buildBabyletto(item) {
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f5f1, roughness: 0.34 });
    const pullMat = new THREE.MeshStandardMaterial({ color: 0x242321, roughness: 0.5 });
    const legOak = new THREE.MeshStandardMaterial({ color: 0xdccbb2, roughness: 0.48 });
    const linenFold = new THREE.MeshStandardMaterial({ map: this._boucleTex, color: 0xe6dac7, roughness: 0.95 });
    const g = new THREE.Group();
    const h = item.height || 34;

    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 7, item.size_y + 7, 0.34);

    const rotSteps = ((item.rot_steps || 0) % 4 + 4) % 4;
    const isSwapped = rotSteps % 2 === 1;
    const localW = isSwapped ? item.size_y : item.size_x;
    const localD = isSwapped ? item.size_x : item.size_y;
    const inner = new THREE.Group();
    inner.position.set(item.x + item.size_x / 2, 0, item.y + item.size_y / 2);
    inner.rotation.y = -rotSteps * (Math.PI / 2);
    const ox = -localW / 2;
    const oz = -localD / 2;

    this._addRoundedBox(inner, 0, 4.5 + (h - 4.5) / 2, 0, localW, h - 4.5, localD, 0.4, whiteMat, true);

    const dw = (localD - 3.2) / 2;
    const dh = (h - 7.5) / 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const dy = 6.0 + (r + 0.5) * dh;
        const dz = oz + 1.6 + (c + 0.5) * dw;
        this._addRoundedBox(inner, ox - 0.35, dy, dz, 0.75, dh - 1.1, dw - 1.1, 0.18, whiteMat);
        this._addRoundedBox(inner, ox - 0.72, dy + dh * 0.25, dz, 0.3, 1.35, 5.6, 0.25, pullMat);
      }
    }

    const legGeo = new THREE.CylinderGeometry(0.95, 0.55, 5.0, 12);
    for (const [lx, lz, rz] of [
      [ox + 2.5, oz + 2.5, 0.14],
      [ox + localW - 2.5, oz + 2.5, -0.14],
      [ox + 2.5, oz + localD - 2.5, 0.14],
      [ox + localW - 2.5, oz + localD - 2.5, -0.14]
    ]) {
      const leg = new THREE.Mesh(legGeo, legOak);
      leg.position.set(lx, 2.3, lz);
      leg.rotation.z = rz;
      inner.add(leg);
    }

    this._addRoundedBox(inner, 0, h + 1.1, oz + localD * 0.35, 11, 2.1, 14, 0.7, linenFold, true);
    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildHemnes(item) {
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x222120, roughness: 0.44, metalness: 0.05 });
    const knobMat = new THREE.MeshStandardMaterial({ color: 0x161514, roughness: 0.25, metalness: 0.65 });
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
    this._addRoundedBox(inner, 0, h - 0.8, 0, localW + 1.2, 1.6, localD + 1.2, 0.35, blackMat, true);

    for (const lx of [ox + 1.6, ox + localW - 1.6]) {
      for (const lz of [oz + 1.6, oz + localD - 1.6]) {
        this._addBox(inner, lx, 1.2, lz, 2.2, 2.4, 2.2, blackMat);
      }
    }

    const frontZ = oz + localD;
    const topW = (localW - 5.2) / 4;
    for (let i = 0; i < 4; i++) {
      const dx = ox + 2.6 + (i + 0.5) * topW;
      this._addRoundedBox(inner, dx, h - 6.6, frontZ, topW - 1.0, 6.8, 0.8, 0.18, blackMat);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.7, 14, 14), knobMat);
      knob.position.set(dx, h - 6.6, frontZ + 0.8);
      inner.add(knob);
    }
    const wideW = (localW - 4.2) / 2;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const dx = ox + 2.1 + (c + 0.5) * wideW;
        const dy = 10.2 + r * 11.4;
        this._addRoundedBox(inner, dx, dy, frontZ, wideW - 1.2, 10.1, 0.8, 0.18, blackMat);
        for (const oxK of [-wideW * 0.25, wideW * 0.25]) {
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.7, 14, 14), knobMat);
          knob.position.set(dx + oxK, dy, frontZ + 0.8);
          inner.add(knob);
        }
      }
    }
    g.add(inner);
    this.sceneGroup.add(g);
  }

  _buildLampTable(item) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xb58a5c, roughness: 0.45 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x997046, roughness: 0.55 });
    const ceramicMat = new THREE.MeshPhysicalMaterial({ color: 0xe9e1d4, roughness: 0.32, clearcoat: 0.25 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc5a25b, roughness: 0.25, metalness: 0.85 });
    const isEve = this.lightingMode === "evening";
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xfdf5e4,
      emissive: 0xffc97a,
      emissiveIntensity: isEve ? 1.05 : this.lightingMode === "golden" ? 0.55 : 0.22,
      roughness: 0.9,
      side: THREE.DoubleSide
    });

    const g = new THREE.Group();
    const h = item.height || 24;
    const cx = item.x + item.size_x / 2;
    const cz = item.y + item.size_y / 2;

    this._addContactShadow(g, cx, cz, item.size_x + 6, item.size_y + 6, 0.32);

    // Sculpted beveled oak side table
    this._addRoundedBox(g, cx, h - 0.9, cz, item.size_x, 1.8, item.size_y, 0.45, woodMat, true);
    this._addRoundedBox(g, cx, 4.5, cz, item.size_x - 3.6, 1.0, item.size_y - 3.6, 0.3, darkWoodMat);
    for (const lx of [item.x + 2.2, item.x + item.size_x - 2.2]) {
      for (const lz of [item.y + 2.2, item.y + item.size_y - 2.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.72, h - 1.8, 12), woodMat);
        leg.position.set(lx, (h - 1.8) / 2, lz);
        leg.castShadow = true;
        g.add(leg);
      }
    }

    // Lathed Sculpted Ceramic Gourd Lamp!
    const profile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(4.2, 0.0),
      new THREE.Vector2(5.4, 3.2),
      new THREE.Vector2(5.2, 6.2),
      new THREE.Vector2(3.2, 8.8),
      new THREE.Vector2(1.4, 10.2),
      new THREE.Vector2(1.4, 11.2)
    ];
    const lampBase = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), ceramicMat);
    lampBase.position.set(cx, h, cz);
    lampBase.castShadow = true;
    g.add(lampBase);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 2.2, 16), brassMat);
    neck.position.set(cx, h + 11.6, cz);
    g.add(neck);

    const shade = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 8.6, 10.8, 32, 1, true), shadeMat);
    shade.position.set(cx, h + 16.5, cz);
    g.add(shade);

    // Subtle soft white floral bud vase beside lamp (far from crib!)
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xeef5f7, roughness: 0.1, transmission: 0.65, transparent: true, opacity: 0.55 });
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xfbf8f2, roughness: 0.85 });
    const vx = cx + Math.min(8, item.size_x * 0.28);
    const vz = cz + Math.min(4, item.size_y * 0.2);
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.0, 3.6, 18), glassMat);
    vase.position.set(vx, h + 1.8, vz);
    g.add(vase);
    for (const [ox, oy, oz] of [[0, 4.4, 0], [-1.1, 3.9, 0.8], [1.1, 4.0, -0.6], [0.2, 4.1, 1.1]]) {
      const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 1), petalMat);
      bloom.position.set(vx + ox, h + oy, vz + oz);
      g.add(bloom);
    }

    this.sceneGroup.add(g);
  }

  _buildCoffeeTable(item) {
    const walnutMat = new THREE.MeshStandardMaterial({ color: 0x593d2b, roughness: 0.38 });
    const g = new THREE.Group();
    this._addContactShadow(g, item.x + item.size_x / 2, item.y + item.size_y / 2, item.size_x + 6, item.size_y + 6, 0.32);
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

  _buildTV(tv) {
    const bezelMat = new THREE.MeshPhysicalMaterial({ color: 0x141415, roughness: 0.25, clearcoat: 0.35 });
    const screenMat = new THREE.MeshPhysicalMaterial({
      map: this._tvTex,
      emissiveMap: this._tvTex,
      emissive: 0xffffff,
      emissiveIntensity: this.lightingMode === "evening" ? 0.85 : 0.32,
      roughness: 0.14,
      clearcoat: 0.6
    });
    const armMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.35, metalness: 0.75 });
    const jointMat = new THREE.MeshStandardMaterial({ color: 0x45474a, roughness: 0.28, metalness: 0.85 });

    const ext = Math.max(3, Math.min(30, tv.arm_extension_in ?? 12));
    const swivelRad = -((tv.swivel_angle_deg || 0) * Math.PI) / 180;
    const yH = tv.mount_center_z || 52;

    // Wall mounting plate anchored cleanly on back wall (z=0.7)
    this._addRoundedBox(this.sceneGroup, tv.x_center, yH, 0.7, 14, 9, 1.4, 0.25, armMat, true);

    // Dual-stage folding scissor articulating arm from wall (z=1.4) to TV back (z=ext)
    const midZ = 1.4 + (ext - 1.4) * 0.5;
    const bendX = Math.max(2.5, (28 - ext) * 0.38); // arms fold outward when tucked close, straighten as pulled out!
    const buildArmSeg = (x1, z1, x2, z2, yOff) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const seg = new THREE.Mesh(new RoundedBoxGeometry(1.4, 1.5, len, 2, 0.2), armMat);
      seg.position.set((x1 + x2) / 2, yH + yOff, (z1 + z2) / 2);
      seg.rotation.y = Math.atan2(dx, dz);
      seg.castShadow = true;
      this.sceneGroup.add(seg);
    };
    for (const yOff of [-2.4, 2.4]) {
      buildArmSeg(tv.x_center - 3.2, 1.4, tv.x_center - bendX, midZ, yOff);
      buildArmSeg(tv.x_center - bendX, midZ, tv.x_center - 1.6, ext - 1.2, yOff);
      buildArmSeg(tv.x_center + 3.2, 1.4, tv.x_center + bendX, midZ, yOff);
      buildArmSeg(tv.x_center + bendX, midZ, tv.x_center + 1.6, ext - 1.2, yOff);
    }
    // Pivot elbow pins
    for (const ex of [tv.x_center - bendX, tv.x_center + bendX]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 6.8, 14), jointMat);
      pin.position.set(ex, yH, midZ);
      this.sceneGroup.add(pin);
    }

    // Swiveling TV head & VESA bracket at exact arm_extension_in!
    const pivot = new THREE.Group();
    pivot.position.set(tv.x_center, yH, ext);
    pivot.rotation.y = swivelRad;

    this._addRoundedBox(pivot, 0, 0, -1.1, 10, 9, 1.0, 0.2, jointMat);
    this._addRoundedBox(pivot, 0, 0, 0, tv.width, tv.height, 1.5, 0.35, bezelMat, true);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(tv.width - 1.8, tv.height - 1.8), screenMat);
    screen.position.set(0, 0, 0.78);
    pivot.add(screen);

    this.sceneGroup.add(pivot);
  }

  _buildCurtainSystem(state, cs) {
    const H = state.room.ceiling_height;
    const trackY = H - 0.75;
    const trackMat = new THREE.MeshStandardMaterial({ color: 0xeeece7, roughness: 0.3, metalness: 0.38 });

    const r = cs.cornerRadius;
    const W = state.room.back_wall_width;
    const pts = [];
    for (let i = 0; i <= 18; i++) pts.push(new THREE.Vector3(cs.trackX, trackY, (cs.frontY - r) * (i / 18)));
    if (cs.side === "left") {
      // Curves 90° LEFT toward window wall (x=0)!
      for (let i = 1; i <= 12; i++) {
        const a = (Math.PI / 2) * (i / 12);
        pts.push(new THREE.Vector3(cs.trackX - r + Math.cos(a) * r, trackY, cs.frontY - r + Math.sin(a) * r));
      }
      for (let i = 1; i <= 16; i++) {
        pts.push(new THREE.Vector3((cs.trackX - r) * (1 - i / 16), trackY, cs.frontY));
      }
    } else {
      // Curves 90° RIGHT toward right wall (x=146)!
      for (let i = 1; i <= 12; i++) {
        const a = Math.PI - (Math.PI / 2) * (i / 12);
        pts.push(new THREE.Vector3(cs.trackX + r + Math.cos(a) * r, trackY, cs.frontY - r + Math.sin(a) * r));
      }
      for (let i = 1; i <= 16; i++) {
        pts.push(new THREE.Vector3(cs.trackX + r + (W - (cs.trackX + r)) * (i / 16), trackY, cs.frontY));
      }
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    this.curtainGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.62, 10, false), trackMat));

    const openFrac = Math.max(0, Math.min(1, (state.curtain.open_pct || 0) / 100));
    const meshTop = state.curtain.mesh_header_in || 0;
    const bottomY = trackY - cs.dropLength;
    const fabricTopY = trackY - meshTop;

    const curtainMat = new THREE.MeshStandardMaterial({
      map: this._linenCurtainTex,
      color: 0xe3d6c3,
      roughness: 0.92,
      side: THREE.DoubleSide
    });
    const meshMat = new THREE.MeshStandardMaterial({
      color: 0xf0ebe2,
      roughness: 0.9,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide
    });

    // Split right at the front doorway corner (~68% along curve when extended to y=110)
    // so opening the curtain slides the front panel wide open to reveal BOTH Babyletto & crib!
    const cornerT = Math.min(0.74, Math.max(0.55, cs.legA / (cs.legA + cs.legB)));
    const panelRanges = [
      [0.0, Math.max(0.16, cornerT * (1 - openFrac * 0.58))],
      [Math.min(0.95, cornerT + openFrac * (0.94 - cornerT)), 1.0]
    ];

    for (const [t0, t1] of panelRanges) {
      const segs = 72;
      const buildRibbon = (yTop, yBot, mat) => {
        const positions = [];
        const uvs = [];
        const indices = [];
        const pleats = Math.max(10, Math.round((t1 - t0) * 34));
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const t = t0 + (t1 - t0) * u;
          const p = curve.getPoint(t);
          const tan = curve.getTangent(t).normalize();
          const norm = new THREE.Vector3(-tan.z, 0, tan.x);
          const pleat = Math.sin(u * Math.PI * pleats) * 1.65;
          positions.push(p.x + norm.x * pleat, yTop, p.z + norm.z * pleat);
          positions.push(p.x + norm.x * pleat, yBot, p.z + norm.z * pleat);
          uvs.push(u * 4, 1);
          uvs.push(u * 4, 0);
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
      map: this._shadowTex,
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

  // === HIGH-RES PROCEDURAL ARCHITECTURAL TEXTURES ===
  _makeRichOakTexture() {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#d9bf9a";
    ctx.fillRect(0, 0, 1024, 1024);
    const planks = 16;
    const pw = 1024 / planks;
    for (let i = 0; i < planks; i++) {
      const x = i * pw;
      const shade = (i * 37 % 17) - 8;
      ctx.fillStyle = `rgb(${216 + shade}, ${188 + shade}, ${149 + shade})`;
      ctx.fillRect(x, 0, pw - 1.5, 1024);
      // Subtle wood grain fibers
      for (let f = 0; f < 22; f++) {
        ctx.fillStyle = f % 2 === 0 ? "rgba(145,108,68,0.08)" : "rgba(246,230,206,0.08)";
        ctx.fillRect(x + (f * 3) % pw, 0, 1.5, 1024);
      }
      // Staggered horizontal plank end joint
      const jointY = ((i * 211) % 720) + 120;
      ctx.fillStyle = "rgba(110,80,48,0.28)";
      ctx.fillRect(x, jointY, pw, 2);
      ctx.fillRect(x, 0, 1.5, 1024);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 4);
    return tex;
  }

  _makeBoucleFabricTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ebe5db";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 3) {
      for (let x = 0; x < 256; x += 3) {
        const v = ((x * 13 + y * 29) % 19) - 9;
        ctx.fillStyle = v > 0 ? `rgba(255,252,246,${v * 0.025})` : `rgba(140,128,112,${-v * 0.022})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 6);
    return tex;
  }

  _makeOatmealLinenTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#e1d4c1";
    ctx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 2) {
      ctx.fillStyle = x % 4 === 0 ? "rgba(155,134,108,0.12)" : "rgba(255,248,238,0.1)";
      ctx.fillRect(x, 0, 1, 256);
    }
    for (let y = 0; y < 256; y += 4) {
      ctx.fillStyle = "rgba(145,126,102,0.06)";
      ctx.fillRect(0, y, 256, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 6);
    return tex;
  }

  _makeJuteRugTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#d9c6ab";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 6) {
      for (let x = 0; x < 256; x += 12) {
        ctx.fillStyle = "rgba(148,116,78,0.18)";
        ctx.fillRect(x + (y % 12 === 0 ? 0 : 6), y, 6, 3);
        ctx.fillStyle = "rgba(248,236,216,0.16)";
        ctx.fillRect(x + (y % 12 === 0 ? 6 : 0), y + 3, 6, 3);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 12);
    return tex;
  }

  _makeSeagrassTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#c9a374";
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 8) {
      ctx.fillStyle = "rgba(110,78,42,0.22)";
      ctx.fillRect(0, y, 128, 2);
      for (let x = 0; x < 128; x += 16) {
        ctx.fillStyle = "rgba(245,222,188,0.18)";
        ctx.fillRect(x + (y % 16 === 0 ? 0 : 8), y + 2, 8, 5);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    return tex;
  }

  _makeContactShadowTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    g.addColorStop(0, "rgba(24, 18, 12, 0.85)");
    g.addColorStop(0.65, "rgba(24, 18, 12, 0.35)");
    g.addColorStop(1, "rgba(24, 18, 12, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  _makeSunbeamTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 256, 256);
    // Silky radial-feathered soft light beam (zero hard polygonal edges!)
    const g = ctx.createRadialGradient(78, 128, 8, 128, 128, 124);
    g.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    g.addColorStop(0.45, "rgba(255, 255, 255, 0.42)");
    g.addColorStop(0.8, "rgba(255, 255, 255, 0.1)");
    g.addColorStop(1, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }

  _makeSkylineTexture(mode) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    if (mode === "evening") {
      grad.addColorStop(0, "#0e172a");
      grad.addColorStop(0.6, "#1e3254");
      grad.addColorStop(1, "#35496b");
    } else if (mode === "golden") {
      grad.addColorStop(0, "#7595bd");
      grad.addColorStop(0.55, "#e8b482");
      grad.addColorStop(1, "#f7d9b0");
    } else {
      grad.addColorStop(0, "#b8d2ea");
      grad.addColorStop(1, "#eef3f8");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Classic Manhattan limestone tower facades (matches real apartment window photos!)
    const b1 = mode === "evening" ? "#262c3a" : mode === "golden" ? "#c9a88b" : "#d3cbc0";
    const b2 = mode === "evening" ? "#1e2430" : mode === "golden" ? "#b8967c" : "#c4bdb3";
    ctx.fillStyle = b1;
    ctx.fillRect(18, 36, 224, 476);
    ctx.fillStyle = b2;
    ctx.fillRect(262, 84, 218, 428);

    // Architectural limestone cornice ledges
    ctx.fillStyle = mode === "evening" ? "#343b4d" : "#e3dcd2";
    ctx.fillRect(14, 34, 232, 10);
    ctx.fillRect(258, 82, 226, 10);

    // Multi-row NYC windows (warm lit apartments at night!)
    for (let row = 0; row < 14; row++) {
      const y = 66 + row * 31;
      for (let col = 0; col < 6; col++) {
        const x = 36 + col * 32;
        const lit = mode === "evening" && ((row * 7 + col * 11) % 3 !== 0);
        ctx.fillStyle = lit ? "#ffdca0" : mode === "evening" ? "#161c26" : "#6c7b8c";
        ctx.fillRect(x, y, 16, 20);
      }
      for (let col = 0; col < 5; col++) {
        const x = 282 + col * 36;
        const lit = mode === "evening" && ((row * 5 + col * 13) % 4 === 0);
        ctx.fillStyle = lit ? "#ffcf87" : mode === "evening" ? "#141923" : "#778696";
        ctx.fillRect(x, y + 48, 18, 21);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _makeTVScreenTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 288;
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

  _makeMountainArtTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 320;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#faf7f2";
    ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = "#e6dfd4";
    ctx.fillRect(28, 32, 200, 256);
    ctx.fillStyle = "#9aa79c";
    ctx.beginPath();
    ctx.moveTo(28, 220); ctx.lineTo(105, 132); ctx.lineTo(175, 185); ctx.lineTo(228, 128); ctx.lineTo(228, 288); ctx.lineTo(28, 288);
    ctx.fill();
    ctx.fillStyle = "#6e7d72";
    ctx.beginPath();
    ctx.moveTo(28, 252); ctx.lineTo(88, 194); ctx.lineTo(162, 240); ctx.lineTo(228, 184); ctx.lineTo(228, 288); ctx.lineTo(28, 288);
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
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
        // Shortest angular interpolation for yaw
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

    this.renderer.render(this.scene, this.camera);
  }
}
