// The real tower model on a phone. It reuses the web app's tower, sky, lighting and city modules
// (the phone quality tier), with its own orbit camera. No post-processing chain: one forward pass
// with MSAA and ACES tone mapping.
import { ACESFilmicToneMapping, MathUtils, Mesh, PerspectiveCamera, Raycaster, Scene, Vector3, WebGLRenderer, type Material } from "three";
import { detectQuality, TOWER } from "../../../web/src/config";
import type { Context } from "../../../web/src/context";
import { createLighting } from "../../../web/src/lighting";
import { loadTower, type Tower } from "../../../web/src/tower";

export interface ViewDef {
  id: string;
  target: [number, number, number];
  /** bearing of the camera round the target, degrees: atan2(x, z) */
  theta: number;
  /** elevation above the target, radians */
  phi: number;
  radius: number;
  fov: number;
}

export class WebGLUnavailable extends Error {}

type Orbit = { theta: number; phi: number; radius: number; fov: number; t: Vector3 };

export class ModelScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(32, 1, 1.5, 7000);
  private light: ReturnType<typeof createLighting>;
  private q = detectQuality(true);
  private tower: Tower | null = null;
  private ctx: Context | null = null;
  private cur: Orbit;
  private goal: Orbit;
  private vTheta = 0;
  private dragging = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private disposed = false;
  private abort = new AbortController();
  private tod = 0;
  private todGoal = 0;
  private envDirty = true;
  private lastEnv = 0;
  private clock = 0;
  private last = 0;
  private lastInput = 0;
  private frame = 0;
  private slow = 0;
  private dpr: number;
  private reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private tmp = new Vector3();
  private dirty = true;
  /** Called after every rendered frame (hotspot placement). */
  onFrame: () => void = () => {};
  /** The visitor touched the model (the first-use hint goes away). */
  onInteract: () => void = () => {};
  onContextLost: () => void = () => {};
  readonly stats = { calls: 0, triangles: 0, frameMs: 0, city: false, ready: false, geometries: 0, textures: 0 };

  constructor(private canvas: HTMLCanvasElement, start: ViewDef) {
    try {
      this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", alpha: false });
    } catch {
      throw new WebGLUnavailable();
    }
    this.dpr = this.q.dprMax;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.outputColorSpace = "srgb";
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.light = createLighting(this.renderer, this.scene, this.q);
    const o = this.orbitOf(start);
    this.cur = o;
    this.goal = this.orbitOf(start);
    this.bind();
    this.resize();
  }

  /** Loads the tower first (usable at once), then the city around it. */
  async load(onProgress: (f: number) => void, onTower: () => void): Promise<void> {
    this.applyTod(this.tod);
    this.light.rebuildEnv();
    const tower = await loadTower(onProgress, 3, this.abort.signal);
    if (this.disposed) return;
    this.tower = tower;
    this.scene.add(tower.group);
    this.applyTod(this.tod);
    this.reflect();
    this.stats.ready = true;
    this.last = performance.now();
    this.renderer.setAnimationLoop(this.tick);
    onTower();
    // Devices that report little memory keep the tower on plain ground.
    const memory = (navigator as { deviceMemory?: number }).deviceMemory;
    if (memory !== undefined && memory <= 2) return;
    try {
      const mod = await import("../../../web/src/context");
      const ctx = await mod.buildContext(this.q, this.renderer.capabilities.getMaxAnisotropy(), undefined, () => {});
      if (this.disposed) return ctx.dispose();
      this.ctx = ctx;
      this.scene.add(ctx.group);
      this.light.baseGround.visible = false;
      this.stats.city = true;
      this.applyTod(this.tod);
    } catch (e) {
      console.warn("city unavailable, showing the tower only", e);
    }
  }

  setTod(i: number): void {
    this.todGoal = i;
    this.wake();
  }

  flyTo(v: ViewDef): void {
    const o = this.orbitOf(v);
    // turn the short way round
    o.theta = this.cur.theta + MathUtils.euclideanModulo(o.theta - this.cur.theta + Math.PI, Math.PI * 2) - Math.PI;
    this.goal = o;
    this.vTheta = 0;
    if (this.reduce) this.cur = { ...o, t: o.t.clone() };
    this.wake();
  }

  /** A point on the tower that the given view looks at, with its surface normal. */
  anchor(v: ViewDef): { point: Vector3; normal: Vector3 } | null {
    if (!this.tower) return null;
    const o = this.orbitOf(v), from = this.position(o, new Vector3());
    const ray = new Raycaster(from, o.t.clone().sub(from).normalize());
    this.tower.group.updateMatrixWorld(true);
    const hit = ray.intersectObject(this.tower.group, true)[0];
    if (!hit?.face) return null;
    return { point: hit.point.clone(), normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld) };
  }

  /** Screen position of an anchor in CSS pixels, or null when it faces away or is off screen. */
  project(a: { point: Vector3; normal: Vector3 }): { x: number; y: number } | null {
    const toCam = this.tmp.copy(this.camera.position).sub(a.point).normalize();
    if (toCam.dot(a.normal) < 0.12) return null;
    const p = this.tmp.copy(a.point).project(this.camera);
    if (p.z > 1 || Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.92) return null;
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  nudge(dTheta: number, dPhi: number, zoom = 1): void {
    this.goal.theta += dTheta;
    this.goal.phi = MathUtils.clamp(this.goal.phi + dPhi, -0.05, 1.3);
    this.goal.radius = MathUtils.clamp(this.goal.radius * zoom, 75, 700);
    this.wake();
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.wake();
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    this.renderer.setAnimationLoop(null);
    this.unbind();
    this.ctx?.dispose();
    this.tower?.group.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as Material).dispose();
    });
    this.light.pmrem.dispose();
    this.light.envRT?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // ---- internals ---------------------------------------------------------------------------

  private orbitOf(v: ViewDef): Orbit {
    return { theta: MathUtils.degToRad(v.theta), phi: v.phi, radius: v.radius, fov: v.fov, t: new Vector3(...v.target) };
  }

  private position(o: Orbit, out: Vector3): Vector3 {
    const c = Math.cos(o.phi);
    out.set(o.t.x + o.radius * c * Math.sin(o.theta), o.t.y + o.radius * Math.sin(o.phi), o.t.z + o.radius * c * Math.cos(o.theta));
    out.y = Math.max(out.y, 2.2);
    return out;
  }

  private wake(): void {
    this.lastInput = performance.now();
    this.dirty = true;
  }

  private applyTod(t: number): void {
    this.light.apply(t, this.tower, this.ctx);
    this.envDirty = true;
    this.dirty = true;
  }

  /** Without its own envMap the glass ignores the per-time-of-day reflection strength (same call as the web app). */
  private reflect(): void {
    const env = this.light.envRT;
    if (env) this.tower?.setReflection(env.texture, null, 0, this.light.st.envInt * this.light.st.glassEnv);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    // Half rate when nothing is being touched: cooler phone, same picture.
    const idle = now - this.lastInput > 2500;
    if (idle && ++this.frame % 2) return;
    this.last = now;

    if (this.tod !== this.todGoal) {
      const step = this.reduce ? 3 : dt * 1.4;
      this.tod = this.tod < this.todGoal ? Math.min(this.todGoal, this.tod + step) : Math.max(this.todGoal, this.tod - step);
      this.applyTod(this.tod);
    }
    if (this.envDirty && (this.tod === this.todGoal || now - this.lastEnv > 300)) {
      this.light.rebuildEnv();
      this.reflect();
      this.envDirty = false;
      this.lastEnv = now;
    }

    const g = this.goal, c = this.cur;
    if (!this.dragging && !this.reduce && Math.abs(this.vTheta) > 1e-4) {
      g.theta += this.vTheta;
      this.vTheta *= Math.exp(-dt * 5);
    }
    const k = 1 - Math.exp(-(this.dragging ? 18 : 4.5) * dt);
    const moving = Math.abs(g.theta - c.theta) + Math.abs(g.phi - c.phi) + Math.abs(g.radius - c.radius) * 0.01 + c.t.distanceTo(g.t) * 0.01;
    c.theta += (g.theta - c.theta) * k;
    c.phi += (g.phi - c.phi) * k;
    c.radius += (g.radius - c.radius) * k;
    c.fov += (g.fov - c.fov) * k;
    c.t.lerp(g.t, k);

    // With reduced motion nothing animates on its own, so a still view costs nothing.
    if (this.reduce && !this.dirty && moving < 1e-4) return;
    this.dirty = false;

    this.position(c, this.camera.position);
    // Portrait screens: keep the horizontal field roughly constant by widening the vertical one.
    const widen = MathUtils.clamp(0.62 / this.camera.aspect, 1, 1.9);
    this.camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(c.fov) / 2) * widen));
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(c.t);

    this.clock += this.reduce ? 0 : dt;
    this.light.sky.mesh.position.copy(this.camera.position);
    this.light.sky.tick(this.clock);
    this.ctx?.tick(this.clock);
    this.ctx?.tickTraffic(this.reduce ? 0 : dt, this.tod, this.reduce);
    this.ctx?.setCloudShadow(this.light.st.cloudShadow, this.clock);

    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
    this.stats.calls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
    this.stats.geometries = this.renderer.info.memory.geometries;
    this.stats.textures = this.renderer.info.memory.textures;
    this.stats.frameMs += (dt * 1000 - this.stats.frameMs) * 0.05;
    // Sustained slow frames while being used: lower the pixel ratio, never below 1.
    this.slow = !idle && dt > 1 / 36 ? this.slow + 1 : 0;
    if (this.slow > 90 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.25);
      this.renderer.setPixelRatio(this.dpr);
      this.resize();
      this.slow = 0;
    }
    this.onFrame();
  };

  private onDown = (e: PointerEvent) => {
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.dragging = true;
    this.vTheta = 0;
    if (this.pointers.size === 2) this.pinch = this.spread();
    this.wake();
    this.onInteract();
  };
  private onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (this.pointers.size === 2) {
      const d = this.spread();
      if (this.pinch > 0 && d > 0) this.nudge(0, 0, this.pinch / d);
      this.pinch = d;
      return;
    }
    const turn = (-dx * Math.PI * 1.2) / Math.max(320, this.canvas.clientWidth);
    this.nudge(turn, (dy * Math.PI * 0.6) / Math.max(320, this.canvas.clientHeight));
    this.vTheta = turn * 0.6;
  };
  private onUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = 0;
    if (!this.pointers.size) this.dragging = false;
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.nudge(0, 0, Math.exp(e.deltaY * 0.0015));
    this.onInteract();
  };
  private onKey = (e: KeyboardEvent) => {
    const k: Record<string, [number, number, number]> = {
      ArrowLeft: [-0.15, 0, 1], ArrowRight: [0.15, 0, 1], ArrowUp: [0, 0.1, 1], ArrowDown: [0, -0.1, 1],
      "+": [0, 0, 0.87], "=": [0, 0, 0.87], "-": [0, 0, 1.15],
    };
    const m = k[e.key];
    if (!m) return;
    e.preventDefault();
    this.nudge(...m);
    this.onInteract();
  };
  private onLost = (e: Event) => {
    e.preventDefault();
    if (this.disposed) return;
    this.renderer.setAnimationLoop(null);
    this.onContextLost();
  };
  private onVisibility = () => {
    if (!this.stats.ready) return;
    this.last = performance.now();
    this.renderer.setAnimationLoop(document.hidden ? null : this.tick);
  };
  private onResize = () => this.resize();

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  private bind(): void {
    const c = this.canvas;
    c.addEventListener("pointerdown", this.onDown);
    c.addEventListener("pointermove", this.onMove);
    c.addEventListener("pointerup", this.onUp);
    c.addEventListener("pointercancel", this.onUp);
    c.addEventListener("wheel", this.onWheel, { passive: false });
    c.addEventListener("keydown", this.onKey);
    c.addEventListener("webglcontextlost", this.onLost);
    document.addEventListener("visibilitychange", this.onVisibility);
    addEventListener("resize", this.onResize);
  }
  private unbind(): void {
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.onDown);
    c.removeEventListener("pointermove", this.onMove);
    c.removeEventListener("pointerup", this.onUp);
    c.removeEventListener("pointercancel", this.onUp);
    c.removeEventListener("wheel", this.onWheel);
    c.removeEventListener("keydown", this.onKey);
    c.removeEventListener("webglcontextlost", this.onLost);
    document.removeEventListener("visibilitychange", this.onVisibility);
    removeEventListener("resize", this.onResize);
  }
}

export const TOWER_HEIGHT = TOWER.height;
