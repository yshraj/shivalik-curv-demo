import { CatmullRomCurve3, MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { TOWER } from './config';
import type { Obstacle } from './buildings';

export interface Key { p: [number, number, number]; t: [number, number, number]; fov: number }

/**
 * Scroll path, authored against the INI reference renders (01/07): a street-level
 * three-quarter establishing view across the ring road, an approach, a worm's-eye
 * at the entrance portal, a sweep west that reads the lean, the crown, and a last
 * aerial that places the tower in GIFT City. Altitudes stay low: the reference
 * photographs are taken from the ground, not from a drone.
 */
export const KEYS: Key[] = [
  { p: [268, 20, 106], t: [0, 56, 0], fov: 32 },
  { p: [150, 13, 96], t: [0, 46, 0], fov: 44 },
  { p: [52, 4.5, 80], t: [0, 40, 0], fov: 58 },
  { p: [-120, 20, 92], t: [0, 54, 0], fov: 46 },
  { p: [-160, 142, -100], t: [0, 92, 0], fov: 36 },
  { p: [252, 300, 352], t: [0, 42, 0], fov: 36 },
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
    const widen = MathUtils.clamp(0.62 / this.camera.aspect, 1, 1.9);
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
