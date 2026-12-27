import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, Matrix4,
  MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Obstacle } from './buildings';
import { AREAS, DROPOFF, RAMP, TOWER_KEEP, isFreeGround, pointInPolygon, type Area } from './site/network';

/**
 * Open-ground planting (`?fx=scrub`): dry scrub clumps, grass tufts and gravel, placed from OSM land use.
 *
 * Land use decides the cover, and nothing else does:
 *   - `grass` / `park` polygons (OSM): short, bright tufts, sparse, denser toward the edges;
 *   - `construction` polygons: gravel and stones, with a few dry tufts;
 *   - no polygon at all (vacant land inside the study disc): dry scrub, clumped by a noise field;
 *   - `water`, `pitch`, `parking`, `commercial`, `retail`, `residential`, `swimming_pool`: nothing.
 * Roads, walks, junction boxes, building footprints, the tower plot, the drop-off, the ramp and the
 * camera corridor are excluded by the same occupancy raster and obstacle lists the trees use.
 *
 * Draw calls: one InstancedMesh for every tuft (a low dome of dry scrub with nine blades, one
 * material, per-instance colour) and, on desktop only, one for gravel. Both are non-alpha and
 * cast no shadow, so they cost no shadow-pass work and no GTAO normal-pass special cases.
 * Phone gets tufts only, which keeps the phone call count at or under the budget.
 */

/** Seeded PRNG (same recurrence as ground.ts rng); local so ground.ts can import the field below without a cycle. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DRY = ['#6b6a3c', '#7d7444', '#8c7f4f', '#5c6236', '#9a8c5c'];
const GRASS = ['#58743a', '#647f3f', '#4d6a34', '#6c8443'];
const DUST = ['#7e7550', '#8f8458', '#756d4c'];
const STONE = ['#9b9080', '#877c6c', '#a89d88', '#7a7166', '#8e8474'];

/** Smooth 2-D value noise on a hash lattice; deterministic, no per-call allocation. */
function hash(ix: number, iz: number) {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
/** Two octaves: the large octave sets where clumps sit, the small one breaks their edges. */
const fbm = (x: number, z: number) => 0.68 * vnoise(x, z) + 0.32 * vnoise(x * 2.7 + 11.3, z * 2.7 - 4.1);
/**
 * Scrub clump field in world metres (about 48 m features). ground.ts paints the same field under the
 * planting, so the soil colour and the instanced tufts agree wherever they meet.
 */
export const scrubField = (x: number, z: number) => fbm(x * 0.021, z * 0.021);
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * One tuft: a low dome of dry scrub (20 triangles) and nine thin blades (9 triangles), in metres
 * at unit instance scale (about 0.5 m across). Vertex colour runs from shaded root to lit tip.
 */
function tuftGeo(seed: number): BufferGeometry {
  const R = rng(seed);
  const dome = new IcosahedronGeometry(1, 0).toNonIndexed();
  const dp = dome.attributes.position;
  const dc = new Float32Array(dp.count * 3);
  const root = new Color('#3d4426'), tip = new Color('#9aa062');
  const c = new Color();
  for (let i = 0; i < dp.count; i++) {
    const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i);
    // flatten to a mound and push each face in or out a little so no two are alike
    const k = 0.9 + 0.2 * R();
    dp.setXYZ(i, x * 0.5 * k, Math.max(0, y) * 0.32 * k, z * 0.5 * k);
    c.copy(root).lerp(tip, ss(-0.2, 0.9, y));
    dc[i * 3] = c.r; dc[i * 3 + 1] = c.g; dc[i * 3 + 2] = c.b;
  }
  dome.setAttribute('color', new Float32BufferAttribute(dc, 3));
  dome.deleteAttribute('uv');
  dome.computeVertexNormals();
  const parts: BufferGeometry[] = [dome];
  for (let b = 0; b < 9; b++) {
    const a = (b / 9) * Math.PI * 2 + R() * 0.5;
    const r0 = 0.12 + R() * 0.2, lean = 0.35 + R() * 0.5, h = 0.5 + R() * 0.55;
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
    const bx = dx * r0, bz = dz * r0, w = 0.025 + R() * 0.02;
    const tx = dx * (r0 + lean * 0.5), tz = dz * (r0 + lean * 0.5);
    const pos = [
      bx + sx * w, 0.05, bz + sz * w,
      bx - sx * w, 0.05, bz - sz * w,
      tx, h, tz,
    ];
    const bl = new BufferGeometry();
    bl.setAttribute('position', new Float32BufferAttribute(pos, 3));
    bl.setAttribute('color', new Float32BufferAttribute([root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b], 3));
    bl.computeVertexNormals();
    parts.push(bl);
  }
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}

/** Gravel: a faceted, squashed low-poly stone (20 triangles, flat-shaded through non-indexed normals). */
function stoneGeo(): BufferGeometry {
  const g = new IcosahedronGeometry(1, 0).toNonIndexed();
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export interface Groundcover {
  group: Group;
  /** Placed instances (for the perf report and validation). */
  counts: { tufts: number; stones: number };
  dispose(): void;
}

type Land = 'grass' | 'construction' | 'vacant' | 'none';

/** Smallest OSM polygon containing (x, z) decides the cover; outside every polygon the land is vacant. */
function classify(areas: (Area & { x0: number; x1: number; z0: number; z1: number })[], x: number, z: number): Land {
  let best: (Area & { x0: number; x1: number; z0: number; z1: number }) | null = null;
  for (const a of areas) {
    if (x < a.x0 || x > a.x1 || z < a.z0 || z > a.z1) continue;
    if (best && best.areaM2 <= a.areaM2) continue;
    if (pointInPolygon(x, z, a.pts)) best = a;
  }
  if (!best) return 'vacant';
  switch (best.kind) {
    case 'grass': case 'park': return 'grass';
    case 'construction': return 'construction';
    default: return 'none';   // water, pitch, paved and built land: no planting
  }
}

export function buildGroundcover(radius: number, mobile: boolean, obstacles: Obstacle[]): Groundcover {
  const R = rng(5150);
  const bounded = AREAS.map((a) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of a.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { ...a, x0, x1, z0, z1 };
  });
  const blocked = (x: number, z: number, pad: number) => {
    if (x > TOWER_KEEP.x0 - pad && x < TOWER_KEEP.x1 + pad && z > TOWER_KEEP.z0 - pad && z < TOWER_KEEP.z1 + pad) return true;
    if (x > RAMP.x0 - pad && x < RAMP.x1 + pad && z > RAMP.z0 - pad && z < RAMP.z1 + pad) return true;
    if (x > DROPOFF.x0 - pad && x < DROPOFF.x1 + pad && z > DROPOFF.z0 - pad && z < DROPOFF.z1 + pad) return true;
    for (const o of obstacles) if (x > o.x0 - pad && x < o.x1 + pad && z > o.z0 - pad && z < o.z1 + pad) return true;
    return false;
  };

  const R_ = Math.min(radius, 520);
  const capTufts = mobile ? 2000 : 4200;
  const capStones = mobile ? 0 : 2000;
  const tufts: { x: number; z: number; s: number; r: number; c: Color }[] = [];
  const stones: { x: number; z: number; s: number; r: number; c: Color }[] = [];
  const col = new Color();
  const CELL = 5;
  const n = Math.floor((2 * R_) / CELL);
  for (let j = 0; j < n && tufts.length < capTufts; j++) {
    for (let i = 0; i < n && tufts.length < capTufts; i++) {
      // jittered lattice, so no grid shows through
      const x = -R_ + (i + 0.15 + 0.7 * R()) * CELL, z = -R_ + (j + 0.15 + 0.7 * R()) * CELL;
      if (Math.hypot(x, z) > R_) continue;
      const land = classify(bounded, x, z);
      if (land === 'none') continue;
      if (!isFreeGround(x, z, 1.5) || blocked(x, z, 2.5)) continue;
      // clump field: the broad octave decides where scrub gathers, the fine one breaks the edge
      const f = scrubField(x, z);
      const hi = vnoise(x * 0.23 + 7.0, z * 0.23 - 3.0);
      if (land === 'vacant') {
        const p = ss(0.46, 0.64, f) * (0.75 + 0.25 * hi);
        if (R() > p) continue;
        const k = 2 + Math.floor(R() * 4);
        const cx = x, cz = z;
        for (let q = 0; q < k && tufts.length < capTufts; q++) {
          const a = R() * 6.283, d = Math.sqrt(R()) * 2.2;
          const tx = cx + Math.cos(a) * d, tz = cz + Math.sin(a) * d;
          if (!isFreeGround(tx, tz, 1) || blocked(tx, tz, 1.5)) continue;
          col.set(DRY[Math.floor(R() * DRY.length)]).multiplyScalar(0.8 + R() * 0.35);
          tufts.push({ x: tx, z: tz, s: 0.75 + R() * 0.7 * (0.6 + f * 0.4), r: R() * 6.283, c: col.clone() });
        }
      } else if (land === 'grass') {
        // maintained lawn: short bright tufts, a few per cell, more toward the lawn edge
        const edge = 1 - ss(0.3, 0.7, f);
        if (R() > 0.22 + 0.2 * edge) continue;
        col.set(GRASS[Math.floor(R() * GRASS.length)]).multiplyScalar(0.85 + R() * 0.3);
        tufts.push({ x, z, s: 0.45 + R() * 0.35, r: R() * 6.283, c: col.clone() });
      } else {
        // construction: loose stone over compacted earth, a few dry tufts where it thins out
        if (R() < 0.5 + 0.4 * f) {
          const k = 2 + Math.floor(R() * 5);
          for (let q = 0; q < k && stones.length < capStones; q++) {
            const a = R() * 6.283, d = Math.sqrt(R()) * 2.4;
            const sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d;
            if (!isFreeGround(sx, sz, 1) || blocked(sx, sz, 1.5)) continue;
            col.set(STONE[Math.floor(R() * STONE.length)]).multiplyScalar(0.75 + R() * 0.4);
            stones.push({ x: sx, z: sz, s: 0.12 + R() * 0.22, r: R() * 6.283, c: col.clone() });
          }
        } else if (R() < 0.25) {
          col.set(DUST[Math.floor(R() * DUST.length)]).multiplyScalar(0.85 + R() * 0.3);
          tufts.push({ x, z, s: 0.5 + R() * 0.4, r: R() * 6.283, c: col.clone() });
        }
      }
    }
  }

  const group = new Group();
  const geos: BufferGeometry[] = [];
  const mats: MeshStandardMaterial[] = [];
  const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), up = new Vector3(0, 1, 0);
  const sc = new Vector3();

  if (tufts.length) {
    const g = tuftGeo(77);
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, side: DoubleSide });
    geos.push(g); mats.push(m);
    const im = new InstancedMesh(g, m, tufts.length);
    tufts.forEach((t, i) => {
      q.setFromAxisAngle(up, t.r);
      sc.set(t.s * (0.9 + R() * 0.2), t.s * (0.85 + R() * 0.3), t.s * (0.9 + R() * 0.2));
      v.set(t.x, -0.02, t.z);
      m4.compose(v, q, sc);
      im.setMatrixAt(i, m4);
      im.setColorAt(i, t.c);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false;
    im.name = 'groundcover-tufts';
    group.add(im);
  }

  if (stones.length) {
    const g = stoneGeo();
    const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0 });
    geos.push(g); mats.push(m);
    const im = new InstancedMesh(g, m, stones.length);
    stones.forEach((t, i) => {
      q.setFromAxisAngle(up, t.r);
      // stones sit half-buried and flattened; the squash varies so they are not identical pebbles
      sc.set(t.s * (1.0 + R() * 0.4), t.s * (0.4 + R() * 0.3), t.s * (0.8 + R() * 0.4));
      v.set(t.x, t.s * 0.12, t.z);
      m4.compose(v, q, sc);
      im.setMatrixAt(i, m4);
      im.setColorAt(i, t.c);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false;
    im.name = 'groundcover-gravel';
    group.add(im);
  }

  return {
    group,
    counts: { tufts: tufts.length, stones: stones.length },
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); },
  };
}
