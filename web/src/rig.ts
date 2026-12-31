import { CatmullRomCurve3, MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { TOWER } from './config';
import type { Obstacle } from './buildings';

/** Pixel aspect of the two film masters rendered by modeling/scripts/web_film/render_film.py. */
export const PLATE_ASPECT = { wide: 1920 / 818, portrait: 720 / 1756 };

export interface Key { p: [number, number, number]; t: [number, number, number]; fov: number }

/**
 * M1: Camera path re-keyed for the real OSM site geometry (Iteration 6).
 *
 * The scroll path is designed for the actual GIFT City roads from osm_roads.json:
 * 1. HERO: Approaching along the west boulevard, low establishing shot across the ring road
 * 2. APPROACH: Dolly along the curved connector road beside the tower
 * 3. WORM'S EYE: Low angle at the entrance plaza, emphasizes the tower lean
 * 4. WEST SWEEP: Reading the exoskeleton and twisted form from the west
 * 5. CROWN: Elevated view catching the crown setbacks and refuge band
 * 6. AERIAL: Top-down site reveal showing the tower in context of the circular plot
 *
 * Coordinates are in local metres (origin at plot centre, +x east, -z north).
 * The curved connector runs SW from about (−30, 195) to (−120, −190).
 * The ring road circles the large plot NE of the tower.
 */
export const KEYS: Key[] = [
  // Key 0: HERO - from the south, where the twist and one glass strip read clearly.
  // The hero film ends on this pose (modeling/scripts/mobile/hero_drawing.py END); change both together.
  { p: [0, 18, 276], t: [0, 56, 0], fov: 32 },
  // Key 1: APPROACH - following the curved connector road SW of the tower
  // Low dolly beside the curved road, narrower FOV to compress the tower
  { p: [163, 12, 116], t: [0, 60, 0], fov: 36 },
  // Key 2: WORM'S EYE - at the entrance portal, dramatic low angle
  // Emphasizes the tower lean and exoskeleton from the drop-off plaza
  { p: [70, 3, 105], t: [0, 52, 0], fov: 42 },
  // Key 3: WEST SWEEP - reading the twist from the west side
  // Camera swings around to catch the facade rhythm and lean angle
  { p: [-158, 20, 106], t: [0, 58, 0], fov: 36 },
  // Key 4: CROWN - elevated view of the top third, refuge band and setbacks
  // Camera cranes up to study the crown while maintaining context
  { p: [-148, 138, -92], t: [0, 94, 0], fov: 38 },
  // Key 5: AERIAL - top-down site reveal, pull-out to show GIFT City skyline
  // Wide establishing shot placing the tower in the circular plot context
  { p: [248, 320, 360], t: [0, 40, 0], fov: 36 },
];

const damp = (cur: number, tgt: number, k: number, dt: number) => cur + (tgt - cur) * (1 - Math.exp(-k * dt));

export class CameraRig {
  readonly camera: PerspectiveCamera;
  private posC: CatmullRomCurve3;
  private tgtC: CatmullRomCurve3;
  prog = 0;
  yaw = 0; pitch = 0; zoom = 1;
  private tYaw = 0; private tPitch = 0; private tZoom = 1;
  private vYaw = 0; private vPitch = 0;
  private dragging = false;
  private obstacles: Obstacle[] = [];
  private reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private tmp = new Vector3();
  private base = new Vector3();
  private tgt = new Vector3();
  touchMode: boolean;
  /** Embedded in the website: frame exactly like the pre-rendered film so the colour reveal lines up. */
  plateFit = false;

  constructor(camera: PerspectiveCamera, touch: boolean) {
    this.camera = camera;
    this.touchMode = touch;
    this.posC = new CatmullRomCurve3(KEYS.map((k) => new Vector3(...k.p)), false, 'centripetal');
    this.tgtC = new CatmullRomCurve3(KEYS.map((k) => new Vector3(...k.t)), false, 'centripetal');
  }

  setObstacles(o: Obstacle[]) { this.obstacles = o; }

  get userOffset() { return Math.abs(this.tYaw) + Math.abs(this.tPitch) + Math.abs(this.tZoom - 1); }

  drag(dx: number, dy: number, w: number, h: number) {
    this.dragging = true;
    const ky = (Math.PI * 1.2) / Math.max(320, w), kp = (Math.PI * 0.8) / Math.max(320, h);
    const yawD = -dx * ky;
    const pitD = this.touchMode ? 0 : dy * kp;
    this.tYaw += yawD; this.tPitch = MathUtils.clamp(this.tPitch + pitD, -0.9, 0.9);
    this.vYaw = yawD; this.vPitch = pitD;
  }
  release() { this.dragging = false; }
  zoomBy(f: number) { this.tZoom = MathUtils.clamp(this.tZoom * f, 0.35, 2.4); }
  resetOffsets() { this.tYaw = 0; this.tPitch = 0; this.tZoom = 1; this.vYaw = this.vPitch = 0; }
  snap() { this.yaw = this.tYaw; this.pitch = this.tPitch; this.zoom = this.tZoom; }

  update(dt: number, scroll: number) {
    const k = this.reduce ? 40 : 6;
    this.prog = damp(this.prog, scroll, k * 0.55, dt);
    if (!this.dragging) {
      this.vYaw *= Math.exp(-dt * 5); this.vPitch *= Math.exp(-dt * 5);
      if (!this.reduce) { this.tYaw += this.vYaw * dt * 30; this.tPitch = MathUtils.clamp(this.tPitch + this.vPitch * dt * 30, -0.9, 0.9); }
    }
    this.yaw = damp(this.yaw, this.tYaw, 7, dt);
    this.pitch = damp(this.pitch, this.tPitch, 7, dt);
    this.zoom = damp(this.zoom, this.tZoom, 7, dt);

    const p = MathUtils.clamp(this.prog, 0, 1);
    this.posC.getPoint(p, this.base);
    this.tgtC.getPoint(p, this.tgt);
    const f = p * (KEYS.length - 1);
    const i = Math.min(KEYS.length - 2, Math.floor(f));
    const fs = f - i; const ss = fs * fs * (3 - 2 * fs);
    const baseFov = KEYS[i].fov + (KEYS[i + 1].fov - KEYS[i].fov) * ss;
    // Portrait screens: keep the horizontal field roughly constant by widening the vertical one,
    // otherwise the tower (about 80 m across) overflows the frame on a phone.
    let widen = MathUtils.clamp(0.62 / this.camera.aspect, 1, 1.9);
    // The match only matters where the plate is: blend back to the normal framing over the first tenth of the path.
    const fit = this.plateFit ? 1 - MathUtils.smoothstep(this.prog, 0, 0.1) : 0;
    if (fit > 0) {
      // The film is shown object-fit: cover. Match its vertical field after that crop, on any screen shape.
      const plate = this.camera.aspect < 0.62 ? PLATE_ASPECT.portrait : PLATE_ASPECT.wide;
      widen = MathUtils.lerp(widen, MathUtils.clamp(0.62 / plate, 1, 1.9) * Math.min(1, plate / this.camera.aspect), fit);
    }
    this.camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(baseFov) / 2) * widen));

    // spherical offset around the path target
    const v = this.tmp.copy(this.base).sub(this.tgt);
    let r = v.length();
    let th = Math.atan2(v.x, v.z);
    let ph = Math.asin(MathUtils.clamp(v.y / r, -1, 1));
    th += this.yaw;
    ph = MathUtils.clamp(ph + this.pitch, -0.60, 1.42);
    r = MathUtils.clamp(r * this.zoom, 62, 1400);
    const cp = Math.cos(ph);
    const pos = this.camera.position.set(
      this.tgt.x + r * cp * Math.sin(th), this.tgt.y + r * Math.sin(ph), this.tgt.z + r * cp * Math.cos(th),
    );

    // constraints: stay above ground, outside tower envelope, outside neighbouring buildings
    pos.y = Math.max(pos.y, 2.2);
    const dx = pos.x - TOWER.cx, dz = pos.z - TOWER.cz;
    const hd = Math.hypot(dx, dz);
    const minR = TOWER.radius + 18;
    if (hd < minR && pos.y < TOWER.height + 8) {
      const s = hd < 0.001 ? 1 : minR / hd;
      pos.x = TOWER.cx + (hd < 0.001 ? minR : dx * s); pos.z = TOWER.cz + (hd < 0.001 ? 0 : dz * s);
    }
    for (const o of this.obstacles) {
      const pad = 6;
      if (pos.y < o.h + pad && pos.x > o.x0 - pad && pos.x < o.x1 + pad && pos.z > o.z0 - pad && pos.z < o.z1 + pad) {
        pos.y = o.h + pad + 1;
      }
    }
    this.camera.lookAt(this.tgt);
    this.camera.updateProjectionMatrix();
  }
}
