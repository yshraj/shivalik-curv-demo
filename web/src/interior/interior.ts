/**
 * The walkthrough itself. This module is the lazy chunk: it is imported on the first Enter, never before.
 * It owns a separate scene and camera while the visitor is on a floor. The composer's render pass and the
 * GTAO pass are pointed at it, and pointed back on exit. Exit leaves the rig untouched, so the tower view
 * comes back exactly as it was.
 */
import {
  Camera, Color, CubeCamera, DirectionalLight, Group, HalfFloatType, HemisphereLight, LinearFilter, Matrix4, PerspectiveCamera,
  PMREMGenerator, Quaternion, Scene, Vector3, WebGLCubeRenderTarget, type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { InteriorDeps } from './index';
import type { InteriorUi } from '../floorPanel';
import type { TodState } from '../tod';
import { buildLayout } from './layout';
import type { InteriorLib } from './lib';
import { buildRoom, type RoomBuild } from './build';
import { distPtSeg, type Collider, type Seg } from './walk';
import type { Layout } from './layout';
import { hasOffice, loadOffice } from './offices';
import { VirtualJoystick } from './joystick';

const FLY_S = 1.1;     // camera ease from the tower view to the floor
const FADE_S = 0.35;   // fade to and from black
const WALK = 1.6, RUN = 2.8; // m/s (WALK is an estimate of a relaxed pace)
const BODY_R = 0.3;    // collision radius of the visitor (ESTIMATED)
const LOOK_K = 0.0022; // rad per pixel of mouse movement
const TOUCH_LOOK_K = 0.004; // rad per pixel of touch movement (more sensitive for smaller screens)
const DOOR_W = 0.9;
const DOOR_RATE = 3.5; // 1/s, exponential ease of the door
const KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift']);
/** Keys that main.ts would otherwise turn into rig changes (orbit, zoom, reset) while the walkthrough is on. */
const BLOCKED = new Set(['0', '+', '=', '-', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const HINT_DESKTOP = 'WASD walk · Mouse look · Shift run · E door · Esc frees the mouse, Esc again leaves';
const HINT_MOBILE = 'Joystick to move · Drag right side to look · Tap door to open';
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
/** Detect touch devices via media query */
const isCoarse = (): boolean => matchMedia('(pointer: coarse)').matches;

export class Room {
  state: 'idle' | 'flying' | 'inside' | 'leaving' = 'idle';
  level = 0;
  private readonly deps: InteriorDeps;
  private readonly lib: InteriorLib;
  private readonly ui: InteriorUi;
  private B: RoomBuild | null = null;
  private col: Collider | null = null;
  private plan: Layout | null = null;
  private readonly iScene = new Scene();
  private readonly iCam = new PerspectiveCamera(62, 1, 0.05, 600);
  private readonly hemi = new HemisphereLight('#ffffff', '#777777', 1);
  private readonly sun = new DirectionalLight('#ffffff', 1);
  private cubeRT: WebGLCubeRenderTarget | null = null;
  private cube: CubeCamera | null = null;
  private centre = new Vector3();
  /** Neutral indoor image-based light. The exterior sky map must not light a room through its ceiling. */
  private envRT: WebGLRenderTarget | null = null;
  private gtaoWas = false;
  private capKey = NaN; private lastKey = NaN; private keyChangedAt = 0;
  private yaw = 0; private pitch = 0; private x = 0; private z = 0; private eyeY = 0;
  private keys = new Set<string>();
  private locked = false; private armed = false; private dragging = false;
  private door: { hingeX: number; hingeZ: number; seg: Seg; pivot: Group; a: number; target: number; mid: { x: number; z: number } }[] = [];
  private flyT = 0;
  private fade = 0; private fadeTarget = 0;
  private from = new Vector3(); private fromQ = new Quaternion(); private to = new Vector3(); private toQ = new Quaternion();
  /** The tower view as it was when the visitor left it. Restored exactly on exit, so picking works in the same frame. */
  private tower = { p: new Vector3(), q: new Quaternion(), fov: 32 };
  private savedScroll = 0;
  private saved: { scene: Scene; camera: Camera; gScene: Scene | null; gCam: Camera | null } | null = null;
  private readonly reduce: boolean;
  private readonly lowQ: boolean;
  /** Virtual joystick for mobile touch control, only instantiated on touch devices */
  private joystick: VirtualJoystick | null = null;
  /** Touch ID for look gesture (right side of screen) */
  private lookTouchId: number | null = null;
  private lookTouchLastX = 0;
  private lookTouchLastY = 0;
  private readonly isMobile: boolean;
  private readonly onKeyDown = (e: KeyboardEvent) => this.keyDown(e);
  private readonly onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()); };
  private readonly onBlur = () => { this.keys.clear(); this.dragging = false; };
  // From the first frame of the fly-in until the fade-out ends, the canvas gets no input from the tower view.
  private readonly onPointerDown = (e: PointerEvent) => {
    e.stopImmediatePropagation();
    if (this.state !== 'inside' || e.button !== 0) return;
    this.dragging = true;
    if (!this.locked) void this.requestLock();
    this.armed = false;
  };
  private readonly onPointerUp = (e: PointerEvent) => { e.stopImmediatePropagation(); this.dragging = false; };
  private readonly onPointerMove = (e: PointerEvent) => {
    e.stopImmediatePropagation();
    if (this.state !== 'inside') return;
    if (this.locked || this.dragging) this.look(e.movementX, e.movementY);
  };
  private readonly onCanvasBlock = (e: Event) => { e.stopImmediatePropagation(); };
  private readonly onWheel = (e: WheelEvent) => { e.preventDefault(); };
  private readonly onLockChange = () => {
    this.locked = document.pointerLockElement === this.deps.canvas;
    if (this.locked) this.armed = false;
    else if (this.state === 'inside') this.armed = true; // the browser spent the first Esc on releasing the mouse
  };
  private restoreOverflow: (() => void) | null = null;
  /** Touch look: starts on right side of screen (where joystick is not) */
  private readonly onTouchStart = (e: TouchEvent) => {
    if (this.state !== 'inside' || !this.isMobile) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      // Right half of screen is for look control
      if (touch.clientX > window.innerWidth / 2 && this.lookTouchId === null) {
        this.lookTouchId = touch.identifier;
        this.lookTouchLastX = touch.clientX;
        this.lookTouchLastY = touch.clientY;
        // Check for door tap
        this.checkDoorTap(touch.clientX, touch.clientY);
      }
    }
  };
  private readonly onTouchMove = (e: TouchEvent) => {
    if (this.state !== 'inside' || this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.lookTouchId) {
        const dx = touch.clientX - this.lookTouchLastX;
        const dy = touch.clientY - this.lookTouchLastY;
        this.lookTouchLastX = touch.clientX;
        this.lookTouchLastY = touch.clientY;
        this.look(dx * (TOUCH_LOOK_K / LOOK_K), dy * (TOUCH_LOOK_K / LOOK_K));
        e.preventDefault();
        return;
      }
    }
  };
  private readonly onTouchEnd = (e: TouchEvent) => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.lookTouchId) {
        this.lookTouchId = null;
        return;
      }
    }
  };

  constructor(deps: InteriorDeps, ui: InteriorUi, lib: InteriorLib) {
    this.deps = deps;
    this.lib = lib;
    this.ui = ui;
    this.reduce = deps.reduce;
    this.lowQ = deps.lowQuality;
    this.isMobile = isCoarse();
    // Initialize joystick for touch devices
    if (this.isMobile) {
      this.joystick = new VirtualJoystick();
    }
    this.iScene.add(this.hemi, this.sun, this.sun.target);
    this.ui.back.addEventListener('click', this.onBack);
  }

  private readonly onBack = () => this.exit();

  /** Start the walk from the tower view to a floor. Callers check `enterable` first; this checks again. */
  enter(level: number): void {
    if (this.state !== 'idle' || !this.lib.enterable(level)) return;
    this.level = level;
    const L = buildLayout(level, this.lib);
    this.col = L.col;
    this.plan = L;
    this.x = L.spawn.x; this.z = L.spawn.z;
    this.eyeY = this.lib.floorY(level) + this.lib.EYE_HEIGHT;
    this.centre.set(L.spawn.x, this.eyeY, L.spawn.z);
    this.ensureCube();
    this.ensureEnv();
    this.capture();

    // Check if this floor has a Sketchfab office GLB
    if (hasOffice(level)) {
      // Show loading hint while GLB loads
      this.ui.hint.textContent = 'Loading office...';
      this.ui.hint.hidden = false;
      
      loadOffice(level)
        .then((preloaded) => {
          this.ui.hint.hidden = true;
          this.B = buildRoom(L, this.cubeRT!.texture, this.centre, this.lowQ, this.lib, preloaded);
          this.finishEnter(L);
        })
        .catch((err) => {
          console.warn(`Failed to load office GLB for level ${level}, falling back to procedural:`, err);
          this.ui.hint.hidden = true;
          this.B = buildRoom(L, this.cubeRT!.texture, this.centre, this.lowQ, this.lib);
          this.finishEnter(L);
        });
    } else {
      // No GLB for this floor, use procedural generation
      this.B = buildRoom(L, this.cubeRT!.texture, this.centre, this.lowQ, this.lib);
      this.finishEnter(L);
    }
  }

  /** Complete the enter sequence after the room is built. */
  private finishEnter(L: Layout): void {
    this.iScene.add(this.B!.group);
    this.door = this.B!.doorPivots.map((pivot, i) => {
      const r = L.rooms[i];
      if (!r) {
        // For preloaded GLBs, doors may not match L.rooms, use pivot position
        const mid = { x: pivot.position.x + DOOR_W / 2, z: pivot.position.z };
        return { hingeX: pivot.position.x, hingeZ: pivot.position.z, seg: { ax: pivot.position.x, az: pivot.position.z, bx: pivot.position.x + DOOR_W, bz: pivot.position.z, on: true }, pivot, a: 0, target: 0, mid };
      }
      const mid = { x: r.door.hingeX + DOOR_W / 2, z: r.door.hingeZ };
      return { hingeX: r.door.hingeX, hingeZ: r.door.hingeZ, seg: r.door.leaf, pivot, a: 0, target: 0, mid };
    });
    this.yaw = Math.atan2(-(L.lookAt.x - this.x), -(L.lookAt.z - this.z));
    this.pitch = 0;
    this.from.copy(this.deps.camera.position);
    this.fromQ.copy(this.deps.camera.quaternion);
    this.tower.p.copy(this.deps.camera.position);
    this.tower.q.copy(this.deps.camera.quaternion);
    this.tower.fov = this.deps.camera.fov;
    this.to.set(this.x, this.eyeY, this.z);
    this.toQ.setFromRotationMatrix(new Matrix4().lookAt(this.to, new Vector3(L.lookAt.x, this.eyeY, L.lookAt.z), new Vector3(0, 1, 0)));
    this.state = 'flying';
    this.addInputListeners();
    this.flyT = 0;
    this.ui.levelLabel.textContent = `Level ${this.level} · Illustrative fit-out`;
  }

  /** Begin the fade back to the tower. The tower view is restored by the rig on the next frame after it ends. */
  exit(): void {
    if (this.state !== 'inside') return;
    this.state = 'leaving';
    this.keys.clear();
    this.dragging = false;
    this.releaseLock();
    this.fadeTarget = 1;
    this.ui.hint.hidden = true;
  }

  /** Per frame. Returns true while the walkthrough owns the camera (flying, inside, leaving). */
  update(dt: number): boolean {
    const d = Math.min(0.05, Math.max(0, dt));
    this.stepFade(d);
    if (this.state === 'idle') return false;
    if (this.state === 'flying') {
      this.flyT += d;
      const k = this.reduce ? 1 : Math.min(1, this.flyT / FLY_S);
      const e = smooth(k);
      this.deps.camera.position.lerpVectors(this.from, this.to, e);
      this.deps.camera.quaternion.slerpQuaternions(this.fromQ, this.toQ, e);
      if (k >= 1 && this.fadeTarget === 0) this.fadeTarget = 1;
      if (this.fadeTarget === 1 && this.fade >= 1) this.activate();
      this.lighting();
      return true;
    }
    if (this.state === 'leaving') {
      if (this.fade >= 1) this.deactivate();
      return true;
    }
    this.step(d);
    return true;
  }

  /** Test hook: teleport (if the spot is free) and turn the view, for the scripted captures. */
  setView(x: number, z: number, yaw: number, pitch: number): boolean {
    if (this.state !== 'inside' || !this.teleport(x, z)) return false;
    this.yaw = yaw; this.pitch = pitch; this.pose();
    return true;
  }

  /** Called when the daylight state changes. The window view is re-captured after the change settles. */
  setTod(s: TodState): void { void s; }

  private stepFade(d: number) {
    const rate = this.reduce ? Infinity : 1 / FADE_S;
    if (this.fade < this.fadeTarget) this.fade = Math.min(this.fadeTarget, this.fade + d * rate);
    else if (this.fade > this.fadeTarget) this.fade = Math.max(this.fadeTarget, this.fade - d * rate);
    if (!Number.isFinite(this.fade)) this.fade = this.fadeTarget;
    this.ui.fade.hidden = this.fade <= 0.001;
    this.ui.fade.style.opacity = String(this.fade);
  }

  private activate() {
    this.state = 'inside';
    this.fadeTarget = 0;
    this.keys.clear();
    this.swapPasses(true);
    this.lockScroll();
    this.ui.bar.hidden = false;
    this.ui.hint.textContent = this.isMobile ? HINT_MOBILE : HINT_DESKTOP;
    this.ui.hint.hidden = false;
    // Show joystick on touch devices
    if (this.isMobile && this.joystick) {
      this.joystick.show();
    }
    this.deps.canvas.focus({ preventScroll: true }); // not the Back button: Space there would click it
    this.armed = false;
    this.pose();
  }

  private deactivate() {
    this.swapPasses(false);
    this.removeInputListeners();
    this.unlockScroll();
    // Hide joystick
    if (this.joystick) {
      this.joystick.hide();
    }
    const cam = this.deps.camera;
    cam.position.copy(this.tower.p);
    cam.quaternion.copy(this.tower.q);
    cam.fov = this.tower.fov;
    cam.updateProjectionMatrix();
    this.armed = false;
    this.ui.bar.hidden = true;
    this.ui.hint.hidden = true;
    this.state = 'idle';
    this.fadeTarget = 0;
    this.deps.renderer.shadowMap.needsUpdate = true; // the tower's shadow map is redrawn with the tower visible
    this.dispose();
    this.deps.canvas.focus({ preventScroll: true });
  }

  private swapPasses(on: boolean) {
    const rp = this.deps.renderPass;
    const g = this.deps.gtao;
    if (on) {
      this.saved = { scene: rp.scene, camera: rp.camera, gScene: g?.scene ?? null, gCam: g?.camera ?? null };
      rp.scene = this.iScene; rp.camera = this.iCam;
      // screen-space AO treats the glass partitions as solid and its radius is tuned for the tower: off indoors
      if (g) { g.scene = this.iScene; g.camera = this.iCam; this.gtaoWas = g.enabled; g.enabled = false; }
    } else if (this.saved) {
      rp.scene = this.saved.scene; rp.camera = this.saved.camera;
      if (g) { g.scene = this.saved.gScene ?? this.deps.scene; g.camera = this.saved.gCam ?? this.deps.camera; g.enabled = this.gtaoWas; }
      this.saved = null;
    }
  }

  private ensureEnv() {
    if (this.envRT) return;
    const pmrem = new PMREMGenerator(this.deps.renderer);
    const room = new RoomEnvironment();
    this.envRT = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
  }

  private ensureCube() {
    if (this.cubeRT) return;
    const size = this.lowQ ? 256 : 512;
    this.cubeRT = new WebGLCubeRenderTarget(size, { type: HalfFloatType, minFilter: LinearFilter, generateMipmaps: false });
    this.cube = new CubeCamera(0.5, 7000, this.cubeRT);
  }

  /**
   * The window view: a cube render of the live city from the room's centre, with the tower hidden.
   * The shadow map is flagged for a redraw afterwards, so the next exterior frame has the tower's shadow.
   */
  private capture() {
    if (!this.cube) return;
    const tower = this.deps.getTower();
    const was = tower ? tower.visible : false;
    if (tower) tower.visible = false;
    this.cube.position.copy(this.centre);
    this.cube.update(this.deps.renderer, this.deps.scene);
    if (tower) tower.visible = was;
    this.deps.renderer.shadowMap.needsUpdate = true;
    this.capKey = this.todKey();
  }

  private todKey() { const s = this.deps.tod; return s.night + s.sunEl / 100; }

  private lighting() {
    const s = this.deps.tod;
    const az = (s.sunAz * Math.PI) / 180, el = (s.sunEl * Math.PI) / 180;
    this.sun.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(60).add(this.centre);
    this.sun.target.position.copy(this.centre);
    this.sun.color.copy(s.sunColor);
    this.sun.intensity = s.sunInt * 0.12 * (1 - s.night);
    // sky fill from above, warm bounce from the timber, carpet and sand-coloured finishes below
    this.hemi.color.setRGB(1 - 0.25 * s.night, 0.97 - 0.12 * s.night, 0.93);
    this.hemi.groundColor.set('#b89a78');
    this.hemi.intensity = 0.9 - 0.3 * s.night;
    this.iScene.environment = this.envRT?.texture ?? null;
    this.iScene.environmentIntensity = 0.42 - 0.22 * s.night;
    this.iScene.background = (this.iScene.background instanceof Color ? this.iScene.background : new Color()).copy(s.horizon);
    if (this.B) {
      // values above 1 make the fittings read as light sources after tone mapping
      this.B.ceilingMat.color.set('#fff3dc').multiplyScalar(2.2 + 0.6 * s.night);
      // point lights are a soft fill under the fittings; the baked pools carry most of the light
      for (const l of this.B.lights) l.intensity = 0.8 + 2.2 * s.night;
      // ceiling tiles take more of the fittings' bounce after dark
      this.B.tod.tile.emissiveIntensity = 0.1 + 0.12 * s.night;
      // warm pools under the fittings grow as daylight fades; cool window light follows the sun and fades to dusk
      this.B.tod.pool.color.set('#ffd29a').multiplyScalar(0.22 + 0.18 * s.night);
      this.B.tod.win.color.copy(s.sunColor).multiplyScalar(0.3 * (1 - 0.85 * s.night));
      // sun patches through the glazing: the same sun as the tower, zero when it is down or after dark
      const strength = (1 - s.night) * Math.min(1, s.sunInt / 3.5) * Math.min(1, Math.max(0, s.sunEl / 9));
      this.B.sun.set(az, el, strength, s.sunColor);
      this.B.pane.uniforms.uNight.value = s.night;
    }
  }

  private step(d: number) {
    // daylight follows the time of day; re-capture the window view once the change has settled
    const key = this.todKey();
    const now = performance.now();
    if (key !== this.lastKey) { this.lastKey = key; this.keyChangedAt = now; }
    if (Math.abs(key - this.capKey) > 0.03 && now - this.keyChangedAt > 600) this.capture();
    this.lighting();

    // door: ease toward its target, then move its collider with it
    for (const dr of this.door) {
      const want = dr.target;
      let a = this.reduce ? want : dr.a + (want - dr.a) * Math.min(1, d * DOOR_RATE);
      if (Math.abs(want - a) < 1e-3) a = want;
      // the leaf waits rather than swing into the visitor, who could not step out of it
      const leaf = { ax: dr.seg.ax, az: dr.seg.az, bx: dr.hingeX + DOOR_W * Math.cos(a), bz: dr.hingeZ - DOOR_W * Math.sin(a), on: true };
      if (a !== dr.a && distPtSeg(this.x, this.z, leaf) < BODY_R) continue;
      dr.a = a;
      dr.pivot.rotation.y = dr.a;
      dr.seg.bx = dr.hingeX + DOOR_W * Math.cos(dr.a);
      dr.seg.bz = dr.hingeZ - DOOR_W * Math.sin(dr.a);
    }

    // walk: W/S forward and back, A/D strafe; Shift runs. Movement is in the plane the camera faces.
    // Keyboard input
    let fwd = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0);
    let side = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0);
    // Joystick input (combine with keyboard)
    if (this.joystick) {
      fwd += this.joystick.dz;
      side += this.joystick.dx;
    }
    if ((fwd || side) && this.col) {
      const sp = (this.keys.has('shift') ? RUN : WALK) * d;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      let dx = fx * fwd + rx * side, dz = fz * fwd + rz * side;
      const len = Math.hypot(dx, dz) || 1;
      dx = (dx / len) * sp; dz = (dz / len) * sp;
      const p = this.col.move(this.x, this.z, dx, dz, BODY_R);
      this.x = p.x; this.z = p.z;
    }
    this.pose();
  }

  private pose() {
    this.iCam.position.set(this.x, this.eyeY, this.z);
    this.iCam.rotation.order = 'YXZ';
    this.iCam.rotation.set(this.pitch, this.yaw, 0);
    const a = this.deps.camera.aspect;
    if (this.iCam.aspect !== a) { this.iCam.aspect = a; this.iCam.updateProjectionMatrix(); }
  }

  private look(dx: number, dy: number) {
    this.yaw -= dx * LOOK_K;
    this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - dy * LOOK_K));
  }

  private keyDown(e: KeyboardEvent) {
    if (this.state === 'idle') return;
    const k = e.key.toLowerCase();
    // orbit, zoom and reset keys belong to the tower view: they never reach main.ts while the walkthrough is on
    if (BLOCKED.has(k)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (this.state !== 'inside') { if (e.code === 'Space') e.stopImmediatePropagation(); return; }
    if (KEYS.has(k) || e.code === 'Space') {
      this.keys.add(k);
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    if (k === 'e') {
      if (!e.repeat) this.toggleNearestDoor();
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    if (k === 'escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!this.armed) { this.armed = true; this.ui.hint.textContent = 'Press Esc again or Back to tower to leave'; this.ui.hint.hidden = false; }
      else this.exit();
    }
  }

  private toggleNearestDoor() {
    let best: (typeof this.door)[number] | null = null, bd = 2.2;
    for (const dr of this.door) {
      const d = Math.hypot(dr.mid.x - this.x, dr.mid.z - this.z);
      if (d < bd) { bd = d; best = dr; }
    }
    if (best) best.target = best.target === 0 ? Math.PI / 2 : 0;
  }

  private async requestLock() {
    try { await this.deps.canvas.requestPointerLock(); } catch { /* refused: drag-to-look still works */ }
  }
  private releaseLock() { if (document.pointerLockElement === this.deps.canvas) document.exitPointerLock(); }

  private addInputListeners() {
    const c = this.deps.canvas;
    document.body.dataset.interior = '1'; // CSS hides the reset button while the walkthrough owns the view
    window.addEventListener('keydown', this.onKeyDown, { capture: true });
    window.addEventListener('keyup', this.onKeyUp, { capture: true });
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('wheel', this.onWheel, { passive: false, capture: true });
    c.addEventListener('pointerdown', this.onPointerDown, { capture: true });
    c.addEventListener('pointerup', this.onPointerUp, { capture: true });
    c.addEventListener('pointercancel', this.onPointerUp, { capture: true });
    c.addEventListener('pointermove', this.onPointerMove, { capture: true });
    c.addEventListener('dblclick', this.onCanvasBlock, { capture: true });
    c.addEventListener('wheel', this.onCanvasBlock, { capture: true, passive: false });
    document.addEventListener('pointerlockchange', this.onLockChange);
    // Mobile touch look handlers
    if (this.isMobile) {
      c.addEventListener('touchstart', this.onTouchStart, { passive: true });
      c.addEventListener('touchmove', this.onTouchMove, { passive: false });
      c.addEventListener('touchend', this.onTouchEnd, { passive: true });
      c.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
    }
  }
  private removeInputListeners() {
    const c = this.deps.canvas;
    delete document.body.dataset.interior;
    window.removeEventListener('keydown', this.onKeyDown, { capture: true });
    window.removeEventListener('keyup', this.onKeyUp, { capture: true });
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('wheel', this.onWheel, { capture: true });
    c.removeEventListener('pointerdown', this.onPointerDown, { capture: true });
    c.removeEventListener('pointerup', this.onPointerUp, { capture: true });
    c.removeEventListener('pointercancel', this.onPointerUp, { capture: true });
    c.removeEventListener('pointermove', this.onPointerMove, { capture: true });
    c.removeEventListener('dblclick', this.onCanvasBlock, { capture: true });
    c.removeEventListener('wheel', this.onCanvasBlock, { capture: true });
    document.removeEventListener('pointerlockchange', this.onLockChange);
    // Mobile touch look handlers
    if (this.isMobile) {
      c.removeEventListener('touchstart', this.onTouchStart);
      c.removeEventListener('touchmove', this.onTouchMove);
      c.removeEventListener('touchend', this.onTouchEnd);
      c.removeEventListener('touchcancel', this.onTouchEnd);
    }
    this.lookTouchId = null;
    this.locked = false;
  }
  private lockScroll() {
    const prev = document.documentElement.style.overflow, prevB = document.body.style.overflow;
    this.savedScroll = scrollY;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    this.restoreOverflow = () => { document.documentElement.style.overflow = prev; document.body.style.overflow = prevB; };
  }
  /** Some browsers move the scroll position when overflow is hidden; the rig reads it, so put it back. */
  private unlockScroll() {
    this.restoreOverflow?.(); this.restoreOverflow = null;
    if (Math.abs(scrollY - this.savedScroll) > 0.5) scrollTo({ top: this.savedScroll, behavior: 'instant' as ScrollBehavior });
  }

  /** Test hooks: a read-only snapshot, and a teleport that refuses blocked positions. */
  debug() {
    return {
      state: this.state, level: this.level, x: this.x, z: this.z, eyeY: this.eyeY, yaw: this.yaw, pitch: this.pitch,
      armed: this.armed, locked: this.locked, fade: this.fade,
      doors: this.door.map((d) => ({ a: d.a, target: d.target, mid: d.mid })),
      objects: this.B ? this.B.group.children.length : 0,
      desks: this.plan ? this.plan.deskClusters.map((b) => [+b.cx.toFixed(1), +b.cz.toFixed(1), b.yaw]) : [],
      plan: this.plan ? { desks: this.plan.deskClusters.length, sofas: this.plan.sofas.length, planters: this.plan.planters.length, rooms: this.plan.rooms.length, counter: !!this.plan.counter, lights: this.plan.lights.length, walls: this.plan.col.segs.length } : null,
    };
  }
  teleport(x: number, z: number): boolean {
    // refuses positions that a wall, a closed door or the plate edge would block
    if (this.state !== 'inside' || !this.col || !this.col.free(x, z, BODY_R)) return false;
    this.x = x; this.z = z; this.pose();
    return true;
  }
  /** Returns the GPU object counts for the leak test. */
  gpu(): { geos: number; mats: number; texs: number } {
    return this.B ? { geos: this.B.owned.geos.length, mats: this.B.owned.mats.length, texs: this.B.owned.texs.length } : { geos: 0, mats: 0, texs: 0 };
  }

  /** Frees everything the walkthrough created. Safe to call more than once. */
  dispose() {
    if (this.B) {
      this.iScene.remove(this.B.group);
      for (const g of this.B.owned.geos) g.dispose();
      for (const m of this.B.owned.mats) m.dispose();
      for (const t of this.B.owned.texs) t.dispose();
      this.B = null;
    }
    this.cubeRT?.dispose(); this.cubeRT = null; this.cube = null;
    this.envRT?.dispose(); this.envRT = null; this.iScene.environment = null;
    this.door = [];
    this.col = null;
    this.plan = null;
  }

  /** Full teardown: called by the controller's dispose. */
  destroy() {
    if (this.state === 'inside' || this.state === 'leaving' || this.state === 'flying') { this.releaseLock(); this.removeInputListeners(); this.unlockScroll(); this.swapPasses(false); }
    this.ui.back.removeEventListener('click', this.onBack);
    // Dispose joystick
    if (this.joystick) {
      this.joystick.dispose();
      this.joystick = null;
    }
    this.dispose();
    this.state = 'idle';
  }

  /** Check if a touch tap is near a door and toggle it (mobile door interaction) */
  private checkDoorTap(_screenX: number, _screenY: number): void {
    // Use camera direction to check if facing a door
    const lookDir = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
    // Check doors within tap range
    let best: (typeof this.door)[number] | null = null;
    let bd = 2.5; // slightly larger range for touch
    for (const dr of this.door) {
      const d = Math.hypot(dr.mid.x - this.x, dr.mid.z - this.z);
      // Also check if we're roughly facing the door
      const toDoor = { x: dr.mid.x - this.x, z: dr.mid.z - this.z };
      const dot = lookDir.x * toDoor.x + lookDir.z * toDoor.z;
      if (d < bd && dot > 0) { bd = d; best = dr; }
    }
    if (best) best.target = best.target === 0 ? Math.PI / 2 : 0;
  }
}
