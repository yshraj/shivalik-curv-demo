/**
 * Plan-view collision for the walkthrough. Pure maths (no three.js, no DOM) so it can be unit tested.
 * Every wall, the glass line, the core, the atrium edge, room partitions and furniture footprints are
 * line segments. A point is free when it is inside the plate, outside the atrium, and at least `r`
 * from every enabled segment.
 */

export interface Pt { x: number; z: number }
export interface Seg { ax: number; az: number; bx: number; bz: number; on: boolean }

export function pointInPoly(poly: readonly Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export function distPtSeg(x: number, z: number, s: Seg): number {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
}

export function segsOfPoly(poly: readonly Pt[]): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    out.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, on: true });
  }
  return out;
}

function orient(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
}

/** True when two segments cross or touch. */
export function segsIntersect(a: Seg, b: Seg): boolean {
  const d1 = orient(b.ax, b.az, b.bx, b.bz, a.ax, a.az), d2 = orient(b.ax, b.az, b.bx, b.bz, a.bx, a.bz);
  const d3 = orient(a.ax, a.az, a.bx, a.bz, b.ax, b.az), d4 = orient(a.ax, a.az, a.bx, a.bz, b.bx, b.bz);
  return (d1 * d2 <= 0) && (d3 * d4 <= 0);
}

/** Axis-aligned rectangle as four edges (for furniture footprints). */
export function rectSegs(cx: number, cz: number, hx: number, hz: number): Seg[] {
  const c: Pt[] = [{ x: cx - hx, z: cz - hz }, { x: cx + hx, z: cz - hz }, { x: cx + hx, z: cz + hz }, { x: cx - hx, z: cz + hz }];
  return segsOfPoly(c);
}

export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Collider {
  readonly segs: Seg[];
  readonly outline: Pt[];
  readonly holes: Pt[][];

  constructor(outline: Pt[], holes: Pt[][], segs: Seg[]) {
    this.outline = outline;
    this.holes = holes;
    this.segs = segs;
  }

  /** True when a circle of radius `r` at (x, z) touches no wall and stays on the plate. */
  free(x: number, z: number, r: number): boolean {
    if (!pointInPoly(this.outline, x, z)) return false;
    for (const h of this.holes) if (pointInPoly(h, x, z)) return false;
    for (const s of this.segs) if (s.on && distPtSeg(x, z, s) < r) return false;
    return true;
  }

  /**
   * Move a circle by (dx, dz) in small steps, sliding along walls: when a diagonal step is blocked,
   * the x-only and z-only steps are tried. Returns the new position.
   */
  move(x: number, z: number, dx: number, dz: number, r: number): { x: number; z: number } {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.05));
    const sx = dx / n, sz = dz / n;
    for (let i = 0; i < n; i++) {
      if (this.free(x + sx, z + sz, r)) { x += sx; z += sz; } else if (this.free(x + sx, z, r)) { x += sx; } else if (this.free(x, z + sz, r)) { z += sz; } else break;
    }
    return { x, z };
  }

  /** Clearance from (x, z) to the nearest enabled wall, capped at `cap`. */
  clearance(x: number, z: number, cap: number): number {
    let m = cap;
    for (const s of this.segs) if (s.on) m = Math.min(m, distPtSeg(x, z, s));
    return m;
  }
}
