// Cube-panorama viewer. Each stop is six inward-facing quads, one 2D texture per face.
// Conventions (docs/IMPLEMENTATION.md): yaw 0 = north, 90 = east, clockwise seen from above;
// pitch positive = up. Three.js axes: north = -Z, east = +X, up = +Y.
import * as THREE from "three";
import type { StopDef, TourDef } from "./types";
import { asset } from "../lib/site";

export const FACES = ["front", "right", "back", "left", "up", "down"] as const;
export type Face = (typeof FACES)[number];

// Outward direction of each face from the viewer, and the image "up" direction on it.
// up face: top edge is south. down face: top edge is north.
const FACE_DIR: Record<Face, [number, number, number]> = {
  front: [0, 0, -1], right: [1, 0, 0], back: [0, 0, 1], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0],
};
const FACE_TOP: Record<Face, [number, number, number]> = {
  front: [0, 1, 0], right: [0, 1, 0], back: [0, 1, 0], left: [0, 1, 0], up: [0, 0, 1], down: [0, 0, -1],
};

export class WebGLUnavailable extends Error {}

const DEG = Math.PI / 180;
export const FOV_MIN = 65;
export const FOV_MAX = 85;
export const FOV_DEFAULT = 75;
const HOP_TURN_MS = 450;
const HOP_FADE_MS = 900;
const REDUCED_FADE_MS = 300;
const BG = new THREE.Color(0x070a12);

export type View = { yaw: number; pitch: number; fov: number };
type Hotspot = StopDef["hotspots"][number];

type FaceRes = {
  face: Face;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  geo: THREE.PlaneGeometry;
  tex: THREE.Texture | null; // the texture currently on the material
  full: boolean;
};

type StopRes = {
  def: StopDef;
  scene: THREE.Scene;
  faces: Map<Face, FaceRes>;
  ready: Promise<boolean>;
  resolveReady: (ok: boolean) => void;
  readyFlag: boolean;
  disposed: boolean;
};

type Upload = { res: StopRes; face: FaceRes; tex: THREE.Texture; bitmap?: ImageBitmap; full: boolean };

type Hop = {
  from: StopRes;
  to: StopRes;
  turnFrom: View;
  turnTo: View | null;
  turnStart: number;
  fadeMs: number;
  fadeStart: number;
  fading: boolean;
  ready: boolean;
};

export interface ViewerOptions {
  container: HTMLElement;
  tour: TourDef;
  reducedMotion?: boolean;
  debug?: boolean;
  /** 0..1 while loading; the page shows it as a thin line */
  onProgress?: (p: number) => void;
  /** the first picture is on screen */
  onPainted?: (id: string) => void;
  /** the current stop changed (after a hop) */
  onStopChange?: (id: string) => void;
  /** a finger touched the view (guided play stops) */
  onTouch?: () => void;
  /** every drawn frame, with the view on screen */
  onFrame?: (v: View) => void;
  onLost?: () => void;
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private camera = new THREE.PerspectiveCamera(FOV_DEFAULT, 1, 0.05, 10);
  private resident = new Map<string, StopRes>();
  private uploads: Upload[] = [];
  private current: StopRes | null = null;
  private hop: Hop | null = null;
  private hopSeq = 0;
  private view: View = { yaw: 0, pitch: 0, fov: FOV_DEFAULT };
  private velocity = { yaw: 0, pitch: 0 };
  private autoPan = 0;
  private gyro: { yaw: number; pitch: number } | null = null;
  private dirty = true;
  private scheduled = false;
  private lastTs = 0;
  private lost = false;
  private destroyed = false;
  private painted = false;
  private ktx2: Promise<import("three/examples/jsm/loaders/KTX2Loader.js").KTX2Loader> | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private ro: ResizeObserver;
  private stopDefs: Map<string, StopDef>;
  private opts: ViewerOptions;
  private reduced: boolean;
  private cssW = 1;
  private cssH = 1;
  private frameCount = 0;

  constructor(opts: ViewerOptions) {
    this.opts = opts;
    this.reduced = Boolean(opts.reducedMotion);
    this.stopDefs = new Map(opts.tour.stops.map((s) => [s.id, s]));
    this.canvas = document.createElement("canvas");
    this.canvas.className = "viewer-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
    } catch (e) {
      throw new WebGLUnavailable(String((e as Error)?.message ?? e));
    }
    if (!this.renderer.getContext()) throw new WebGLUnavailable("no context");
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(BG, 1);
    opts.container.prepend(this.canvas);
    this.canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    this.canvas.addEventListener("pointerdown", this.onDown);
    this.canvas.addEventListener("pointermove", this.onMove);
    this.canvas.addEventListener("pointerup", this.onUp);
    this.canvas.addEventListener("pointercancel", this.onUp);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(opts.container);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.resize();
  }

  // ---- public API ------------------------------------------------------------------

  /** First view of a stop (deep link, reload). Resolves when the preview can be shown. */
  async show(id: string, view?: Partial<View>): Promise<void> {
    const def = this.mustDef(id);
    const res = this.ensure(def);
    this.opts.onProgress?.(0.1);
    const ok = await res.ready;
    if (!ok || this.destroyed) return;
    this.current = res;
    this.activate(res);
    this.view = { yaw: view?.yaw ?? def.initial.yaw, pitch: view?.pitch ?? def.initial.pitch, fov: view?.fov ?? this.view.fov };
    this.opts.onStopChange?.(id);
    this.invalidate();
  }

  /** Blend to a stop. A hotspot passes its direction so the view turns toward it first. */
  hopTo(id: string, via?: Hotspot): void {
    if (!this.current || this.destroyed) return;
    const def = this.mustDef(id);
    if (this.hop && this.hop.to.def.id === id) return; // already going there
    if (this.current.def.id === id && !this.hop) return;
    this.commitHop();
    if (this.current.def.id === id) return; // the commit just landed on this stop
    const to = this.ensure(def);
    const from = this.current;
    const turnTo: View | null = via && !this.reduced
      ? { yaw: via.yaw, pitch: via.pitch, fov: clamp(this.view.fov - 6, FOV_MIN, FOV_MAX) }
      : null;
    this.velocity = { yaw: 0, pitch: 0 };
    const hop: Hop = {
      from, to, turnFrom: { ...this.view }, turnTo, turnStart: performance.now(),
      fadeMs: this.reduced ? REDUCED_FADE_MS : HOP_FADE_MS, fadeStart: 0, fading: false, ready: false,
    };
    this.hop = hop;
    this.opts.onProgress?.(0.4);
    const seq = ++this.hopSeq;
    void to.ready.then((ok) => {
      if (this.destroyed) return;
      if (this.hop !== hop || seq !== this.hopSeq) {
        // Superseded while loading: drop the stop unless it is current.
        if (to !== this.current) this.freeStop(to);
        return;
      }
      if (!ok) {
        this.hop = null;
        this.freeStop(to);
        this.opts.onProgress?.(1);
        this.invalidate();
        return;
      }
      hop.ready = true; // the fade starts once the turn has finished (see frame)
      this.invalidate();
    });
    this.invalidate();
  }

  setView(v: Partial<View>, raw = false): void {
    const lim = this.pitchLimits();
    if (v.yaw !== undefined) this.view.yaw = wrap(v.yaw);
    if (v.pitch !== undefined) this.view.pitch = clamp(v.pitch, lim[0], lim[1]);
    if (v.fov !== undefined) this.view.fov = raw ? clamp(v.fov, 15, 100) : clamp(v.fov, FOV_MIN, FOV_MAX);
    this.invalidate();
  }

  /** Unclamped view, for the debug hook only. */
  setViewUnclamped(v: View): void {
    this.view = { ...v };
    this.invalidate();
  }

  getView(): View { return { ...this.view }; }

  setAutoPan(degPerSec: number): void { this.autoPan = degPerSec; this.invalidate(); }

  setGyro(offset: { yaw: number; pitch: number } | null): void { this.gyro = offset; this.invalidate(); }

  /** Screen position (CSS px) of a direction. Used to place hotspot buttons. */
  project(yaw: number, pitch: number): { x: number; y: number; visible: boolean } {
    const d = dirFromYawPitch(yaw, pitch);
    const cam = this.cameraFor(this.view, this.camera);
    const forward = new THREE.Vector3();
    cam.getWorldDirection(forward);
    const v = new THREE.Vector3(d[0], d[1], d[2]);
    const front = v.dot(forward) > 0.05;
    const p = v.clone().applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
    return {
      x: ((p.x + 1) / 2) * this.cssW,
      y: ((1 - p.y) / 2) * this.cssH,
      visible: front && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1,
    };
  }

  currentId(): string { return this.current?.def.id ?? ""; }
  residentIds(): string[] { return [...this.resident.keys()]; }
  textureCount(): number { return this.renderer.info.memory.textures; }
  renderCount(): number { return this.frameCount; }
  pendingUploads(): number { return this.uploads.length; }
  isHopping(): boolean { return this.hop !== null; }
  urlsFor(id: string, kind: "preview" | "still"): string {
    const d = this.mustDef(id);
    return asset(`${d.base}${kind}.webp`);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost, false);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    for (const r of [...this.resident.values()]) this.freeStop(r);
    this.resident.clear();
    for (const u of this.uploads) { u.bitmap?.close(); u.tex.dispose(); }
    this.uploads = [];
    this.hop = null;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  // ---- stop resources --------------------------------------------------------------

  private mustDef(id: string): StopDef {
    const d = this.stopDefs.get(id);
    if (!d) throw new Error(`unknown stop ${id}`);
    return d;
  }

  private ensure(def: StopDef): StopRes {
    const existing = this.resident.get(def.id);
    if (existing && !existing.disposed) return existing;
    const scene = new THREE.Scene();
    scene.background = null;
    let resolveReady: (ok: boolean) => void = () => {};
    const ready = new Promise<boolean>((r) => { resolveReady = r; });
    const res: StopRes = { def, scene, faces: new Map(), ready, resolveReady, readyFlag: false, disposed: false };
    for (const face of FACES) {
      const geo = new THREE.PlaneGeometry(2, 2);
      // Images are stored top row first and uploaded with flipY off, so flip the texture v.
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      const mat = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = face;
      orientFace(mesh, face);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      res.faces.set(face, { face, mesh, mat, geo, tex: null, full: false });
    }
    this.resident.set(def.id, res);
    void this.loadStop(res);
    return res;
  }

  private async loadStop(res: StopRes): Promise<void> {
    const { def } = res;
    // 1. Preview strip: six 256 px faces in one file, sliced into six textures.
    try {
      const blob = await fetchImage(asset(`${def.base}preview.webp`));
      if (res.disposed) return;
      const strip = await createImageBitmap(blob);
      try {
        for (let i = 0; i < FACES.length; i++) {
          if (res.disposed) return;
          const slice = await createImageBitmap(strip, i * 256, 0, 256, 256);
          this.queueFace(res, FACES[i], slice, false);
        }
      } finally {
        strip.close();
      }
      res.readyFlag = true;
      res.resolveReady(true);
    } catch (e) {
      if (this.opts.debug) console.warn("preview failed", def.id, e);
    }
    this.opts.onProgress?.(0.45);

    // 2. Full faces, nearest to the initial view first, two at a time.
    const order = [...FACES].sort((a, b) => angleTo(def.initial, FACE_DIR[a]) - angleTo(def.initial, FACE_DIR[b]));
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < order.length) {
        const face = order[next++];
        if (res.disposed) return;
        try {
          if (def.ext === "ktx2") {
            const tex = await this.loadKtx2(asset(`${def.base}${face}.ktx2`));
            if (res.disposed) { tex.dispose(); return; }
            this.queueFace(res, face, tex, true);
          } else {
            const blob = await fetchImage(asset(`${def.base}${face}.${def.ext}`));
            if (res.disposed) return;
            const bmp = await createImageBitmap(blob);
            if (res.disposed) { bmp.close(); return; }
            this.queueFace(res, face, bmpTexture(bmp), true, bmp);
          }
        } catch (e) {
          // A missing or undecodable face keeps its preview (or the still when there is none).
          if (this.opts.debug) console.warn("face not loaded", def.id, face, e);
        }
        done++;
        this.opts.onProgress?.(0.45 + (0.5 * done) / order.length);
      }
    };
    await Promise.all([worker(), worker()]);
    if (!res.readyFlag) res.resolveReady(false);
    if (!res.disposed) this.opts.onProgress?.(1);
  }

  private async loadKtx2(url: string): Promise<THREE.Texture> {
    if (!this.ktx2) {
      this.ktx2 = import("three/examples/jsm/loaders/KTX2Loader.js").then(({ KTX2Loader }) => {
        const l = new KTX2Loader();
        l.setTranscoderPath(asset("vendor/basis/"));
        l.detectSupport(this.renderer);
        return l;
      });
    }
    const loader = await this.ktx2;
    const tex = await loader.loadAsync(url);
    // Compressed textures cannot be flipped: the files are written top row first (see IMPLEMENTATION.md).
    tex.flipY = false;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private queueFace(res: StopRes, face: Face, src: ImageBitmap | THREE.Texture, full: boolean, bitmap?: ImageBitmap): void {
    const tex = src instanceof THREE.Texture ? src : bmpTexture(src);
    const fr = res.faces.get(face)!;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = false;
    tex.anisotropy = 1;
    tex.needsUpdate = true;
    // Keep the bitmap so it can be closed after the upload; the texture alone is not enough.
    this.uploads.push({ res, face: fr, tex, bitmap: bitmap ?? (src instanceof THREE.Texture ? undefined : (src as ImageBitmap)), full });
    if (!res.readyFlag && !full) res.readyFlag = true;
    if (!res.readyFlag) { res.readyFlag = true; res.resolveReady(true); }
    this.invalidate();
  }

  /** One face per frame keeps each frame's upload small. */
  private uploadOne(): void {
    const u = this.uploads.shift();
    if (!u) return;
    if (u.res.disposed) { u.bitmap?.close(); u.tex.dispose(); return; }
    this.renderer.initTexture(u.tex);
    u.bitmap?.close(); // the GPU has its copy; the decoded bitmap is no longer needed
    const fr = u.face;
    const old = fr.tex;
    if (!old) {
      fr.mat.map = u.tex;
      fr.mat.needsUpdate = true; // the material gains its first map
    } else {
      fr.mat.map = u.tex; // same shader, so no rebuild
    }
    fr.tex = u.tex;
    if (u.full) fr.full = true;
    if (old && old !== u.tex) old.dispose();
    fr.mesh.visible = true;
    this.dirty = true;
  }

  private activate(res: StopRes): void {
    for (const r of [...this.resident.values()]) {
      if (r !== res && r !== this.hop?.to) this.freeStop(r);
    }
  }

  private freeStop(res: StopRes): void {
    if (res.disposed) return;
    res.disposed = true;
    res.resolveReady(false);
    for (const fr of res.faces.values()) {
      fr.mesh.visible = false;
      res.scene.remove(fr.mesh);
      fr.mat.map = null;
      fr.mat.dispose();
      fr.geo.dispose();
      fr.tex?.dispose();
      fr.tex = null;
    }
    this.uploads = this.uploads.filter((u) => {
      if (u.res !== res) return true;
      u.bitmap?.close();
      u.tex.dispose();
      return false;
    });
    if (this.resident.get(res.def.id) === res) this.resident.delete(res.def.id);
    this.dirty = true;
  }

  /** Finish the running hop now: snap to the target if it is loaded, otherwise drop the target. */
  private commitHop(): void {
    const h = this.hop;
    if (!h) return;
    this.hop = null;
    if (h.to.readyFlag && !h.to.disposed) {
      this.finishTo(h);
    } else {
      this.freeStop(h.to);
    }
  }

  private finishTo(h: Hop): void {
    this.current = h.to;
    this.view = { yaw: h.to.def.initial.yaw, pitch: h.to.def.initial.pitch, fov: h.turnFrom.fov };
    this.freeStop(h.from);
    this.activate(h.to);
    this.velocity = { yaw: 0, pitch: 0 };
    this.opts.onStopChange?.(h.to.def.id);
    this.opts.onProgress?.(1);
    this.dirty = true;
  }

  // ---- rendering -------------------------------------------------------------------

  private invalidate(): void {
    this.dirty = true;
    if (!this.scheduled && !this.destroyed) {
      this.scheduled = true;
      requestAnimationFrame(this.frame);
    }
  }

  private frame = (ts: number): void => {
    this.scheduled = false;
    if (this.destroyed || this.lost) return;
    const dt = this.lastTs ? Math.min(0.1, (ts - this.lastTs) / 1000) : 0;
    this.lastTs = ts;
    let animating = false;

    // Drag inertia and guided auto-pan.
    if (!this.hop && (Math.abs(this.velocity.yaw) > 0.01 || Math.abs(this.velocity.pitch) > 0.01)) {
      const k = Math.pow(0.9, dt * 60);
      this.view.yaw = wrap(this.view.yaw + this.velocity.yaw * dt * 60 * 0.1);
      const lim = this.pitchLimits();
      this.view.pitch = clamp(this.view.pitch + this.velocity.pitch * dt * 60 * 0.1, lim[0], lim[1]);
      this.velocity.yaw *= k;
      this.velocity.pitch *= k;
      animating = true;
    }
    if (this.autoPan && !this.hop && this.pointers.size === 0) {
      this.view.yaw = wrap(this.view.yaw + this.autoPan * dt);
      animating = true;
    }

    // At most one face upload per frame.
    if (this.uploads.length) { this.uploadOne(); animating = true; }

    const h = this.hop;
    if (h) {
      const now = performance.now();
      if (!h.fading) {
        // Turn toward the hotspot while the target loads; the fade waits for both.
        const t = h.turnTo ? easeInOut(clamp((now - h.turnStart) / HOP_TURN_MS, 0, 1)) : 1;
        if (h.turnTo) {
          this.view = {
            yaw: lerpAngle(h.turnFrom.yaw, h.turnTo.yaw, t),
            pitch: lerp(h.turnFrom.pitch, h.turnTo.pitch, t),
            fov: lerp(h.turnFrom.fov, h.turnTo.fov, t),
          };
        }
        if (t < 1) animating = true;
        if (h.ready && t >= 1) {
          h.fading = true;
          h.fadeStart = now;
        } else {
          animating = true;
        }
      }
      if (h.fading) {
        const t = easeInOut(clamp((now - h.fadeStart) / h.fadeMs, 0, 1));
        this.drawBlend(h, t);
        if (t >= 1) {
          this.hop = null;
          this.finishTo(h);
          this.drawView();
        }
        this.dirty = false;
        // Uploads and auto-pan need more frames; without this they would stall after a hop.
        if (this.hop || this.uploads.length || this.autoPan) this.scheduleNext();
        return;
      }
    }

    if (this.dirty || animating) {
      this.drawView();
      this.dirty = false;
    }
    if (animating || this.uploads.length || this.hop || this.autoPan) this.scheduleNext();
  };

  private scheduleNext(): void {
    if (!this.scheduled && !this.destroyed) {
      this.scheduled = true;
      requestAnimationFrame(this.frame);
    }
  }

  private drawView(): void {
    const scene = this.current?.scene ?? this.hop?.from.scene;
    if (!scene) return;
    this.cameraFor(this.view, this.camera);
    this.renderer.clear(true, true, true);
    this.renderer.render(scene, this.camera);
    this.afterDraw(this.view);
  }

  /** Outgoing stop at the turned view, incoming stop faded over it while its camera settles. */
  private drawBlend(h: Hop, t: number): void {
    const r = this.renderer;
    const aView: View = { ...this.view };
    const target = h.to.def.initial;
    const base = h.turnFrom.fov;
    const from = h.turnTo ?? { yaw: target.yaw, pitch: target.pitch, fov: base };
    const bView: View = {
      yaw: lerpAngle(from.yaw, target.yaw, t),
      pitch: lerp(from.pitch, target.pitch, t),
      fov: lerp(from.fov, base, t),
    };
    r.clear(true, true, true);
    this.cameraFor(aView, this.camera);
    r.render(h.from.scene, this.camera);
    this.setOpacity(h.to.scene, t);
    this.cameraFor(bView, this.camera);
    r.render(h.to.scene, this.camera);
    this.setOpacity(h.to.scene, 1);
    this.afterDraw(bView);
  }

  private afterDraw(v: View): void {
    this.frameCount++;
    if (!this.painted) {
      const scene = this.current?.scene ?? this.hop?.from.scene;
      let any = false;
      scene?.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible && (o as THREE.Mesh).material && ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).map) any = true; });
      if (any) { this.painted = true; this.opts.onPainted?.(this.current?.def.id ?? ""); }
    }
    this.opts.onFrame?.(v);
  }

  private setOpacity(scene: THREE.Scene, a: number): void {
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m && m.isMaterial) m.opacity = a;
    });
  }

  /** Set the camera for a view. The gyro offset, when on, is added on top. */
  private cameraFor(v: View, cam: THREE.PerspectiveCamera): THREE.PerspectiveCamera {
    const g = this.gyro ?? { yaw: 0, pitch: 0 };
    cam.fov = this.effectiveFov(v.fov);
    cam.aspect = this.cssW / Math.max(1, this.cssH);
    cam.updateProjectionMatrix();
    cam.rotation.order = "YXZ";
    cam.rotation.y = -(v.yaw + g.yaw) * DEG;
    cam.rotation.x = clamp(v.pitch + g.pitch, -89, 89) * DEG;
    cam.rotation.z = 0;
    cam.updateMatrixWorld();
    return cam;
  }

  /** Wide screens: cap the horizontal field of view so 75 degrees vertical stays sane. */
  private effectiveFov(vDeg: number): number {
    const aspect = this.cssW / Math.max(1, this.cssH);
    if (aspect <= 1) return vDeg;
    const hNow = (2 * Math.atan(Math.tan((vDeg * DEG) / 2) * aspect)) / DEG;
    if (hNow <= 100) return vDeg;
    return (2 * Math.atan(Math.tan((100 * DEG) / 2) / aspect)) / DEG;
  }

  private pitchLimits(): [number, number] {
    const l = this.current?.def.pitchLimits ?? [-75, 75];
    return [l[0], l[1]];
  }

  private resize = (): void => {
    this.cssW = Math.max(1, this.opts.container.clientWidth);
    this.cssH = Math.max(1, this.opts.container.clientHeight);
    this.renderer.setSize(this.cssW, this.cssH, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.invalidate();
  };

  // ---- input -----------------------------------------------------------------------

  private onDown = (e: PointerEvent): void => {
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.opts.onTouch?.();
    if (this.pointers.size === 1) {
      this.velocity = { yaw: 0, pitch: 0 };
      if (this.hop?.fading) this.commitHop();
    }
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0 && d > 0) this.setView({ fov: this.view.fov * (this.pinchDist / d) });
      this.pinchDist = d;
      return;
    }
    if (this.hop) return;
    const degPerPx = this.view.fov / Math.max(1, this.cssH);
    const yaw = -dx * degPerPx;
    const pitch = dy * degPerPx;
    const lim = this.pitchLimits();
    this.view.yaw = wrap(this.view.yaw + yaw);
    this.view.pitch = clamp(this.view.pitch + pitch, lim[0], lim[1]);
    this.velocity = { yaw: yaw * 1.2, pitch: pitch * 1.2 };
    this.invalidate();
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.pinchDist = 0;
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
    this.opts.onLost?.();
  };

  private onVisibility = (): void => {
    if (document.visibilityState === "visible") {
      this.lastTs = 0;
      this.invalidate();
    }
  };

  private pointersView(): number { return this.pointers.size; }
  get pointerCount(): number { return this.pointersView(); }
}

// ---- helpers --------------------------------------------------------------------------

function bmpTexture(bmp: ImageBitmap): THREE.Texture {
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  return t;
}

export function dirFromYawPitch(yaw: number, pitch: number): [number, number, number] {
  const y = yaw * DEG, p = pitch * DEG;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
}

/** Put the face at distance 1 with its normal pointing back at the viewer and its top along FACE_TOP. */
function orientFace(mesh: THREE.Mesh, face: Face): void {
  const d = new THREE.Vector3(...FACE_DIR[face]);
  const top = new THREE.Vector3(...FACE_TOP[face]);
  const z = d.clone().multiplyScalar(-1);
  const x = new THREE.Vector3().crossVectors(top, z);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, top, z));
  mesh.position.copy(d);
}

function fetchImage(url: string): Promise<Blob> {
  return fetch(url, { cache: "force-cache" }).then((r) => {
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !type.startsWith("image/")) throw new Error(`missing ${url} (${r.status} ${type})`);
    return r.blob();
  });
}

function angleTo(a: { yaw: number; pitch: number }, dir: [number, number, number]): number {
  const d = dirFromYawPitch(a.yaw, a.pitch);
  return Math.acos(clamp(d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2], -1, 1));
}

export function wrap(a: number): number {
  return ((((a + 180) % 360) + 360) % 360) - 180;
}

function lerpAngle(a: number, b: number, t: number): number {
  return wrap(a + wrap(b - a) * t);
}

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
export function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
function easeInOut(t: number): number { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
