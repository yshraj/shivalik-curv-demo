import {
  BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  IcosahedronGeometry, InstancedMesh, LinearMipmapLinearFilter, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  Euler, Material, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './ground';
import { fx } from './fx';
import type { Obstacle } from './buildings';
import {
  AREAS, OCC, PLOT, ROADS, TOWER_KEEP, RAMP, DROPOFF, carriagewayClearance, isFreeGround, isSurfaced, occAt, occNear, offsetPolyline,
  pointInPolygon, polylineLength, polylineNormals, slicePolyline,
} from './site/network';

/**
 * Street and park planting.
 *
 * The previous pass built each canopy as one smooth ellipsoid, which is what made
 * the city read as a game: a real tree's silhouette is a ragged outline of several
 * overlapping masses carried on visible branches, and its leaves are much darker
 * and less saturated than a lit green. So a canopy here is 3-6 noise-displaced
 * lobes sitting on splayed branches, the palette is olive rather than grass, and
 * the per-instance tint varies value far more than hue - which is what actually
 * varies between trees of the same species.
 *
 * Species are generic subcontinental street trees (rain tree, neem, a columnar
 * conifer) chosen to match the planting visible in the GIFT City references; they
 * are not identified from a planting schedule.
 */

interface Lobe { x: number; y: number; z: number; r: number; flat: number }

/**
 * V5: Desaturated foliage palette for architectural realism.
 * Reference: Real subcontinental street trees read olive/khaki, not grass-green.
 * The previous palette (#5b7e38 mid, #93b05a hi) was too saturated/vibrant.
 */
const FX_TREES = fx('trees');
const TRUNK_A = new Color('#5a4c3e');
const TRUNK_B = new Color('#3a3128');
// V8 (`?fx=trees`): more chroma, so the canopy reads green-olive under warm light, not grey; V5 values otherwise
// `foliage`: real canopy albedo is low and close to khaki-olive; the V8 greens rendered lime in the sun.
const LEAF = fx('foliage') ? ['#2b3823', '#4b5a35', '#76824e']
  : FX_TREES ? ['#2f4226', '#557138', '#86a158'] : ['#3a4532', '#566b48', '#7a9060'];
const [LEAF_DARK, LEAF_MID, LEAF_HI] = LEAF.map((c) => new Color(c));
// V5: Flowering trees removed - pink masses were jarring and unrealistic

function h31(x: number, y: number, z: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => h31(ix + dx, iy + dy, iz + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), sx), l(c(0, 1, 0), c(1, 1, 0), sx), sy),
    l(l(c(0, 0, 1), c(1, 0, 1), sx), l(c(0, 1, 1), c(1, 1, 1), sx), sy),
    sz,
  );
}

type Pal = { dark: Color; mid: Color; hi: Color };

/**
 * `?fx=-trees` restores the V5 canopies exactly. With the flag on, leaves are opaque geometry
 * (no alphaMap or alphaTest), because GTAOPass renders its normal buffer with a MeshNormalMaterial
 * override that ignores alphaTest: alpha-tested cards draw square dark AO halos on desktop.
 */
/**
 * `?fx=leafsss` (needs `trees`): leaf translucency when backlit by the sun, bark relief, a per-vertex
 * exposure attribute (`aExp`: 0 on wood, 0.3-1 on leaves) that gates both, per-tree clump offsets,
 * wider leaf hue, a slight lean, and alpha-to-coverage with a black-backed leaf mask on desktop.
 */
const FX_SSS = FX_TREES && fx('leafsss');
const ss =(a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const GREEN: Pal = { dark: LEAF_DARK, mid: LEAF_MID, hi: LEAF_HI };

/** One foliage cluster: a sphere pushed in and out by two octaves of noise. */
function lobeGeo(l: Lobe, detail: number, seed: number, pal: Pal, dense = false) {
  const g = new IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const nor = new Float32Array(p.count * 3);
  const c = new Color();
  // `?fx=trees`: the core sits inside its leaf cards, so it is smaller and darker
  const core = FX_SSS ? (dense ? 0.34 : 0.5) : FX_TREES ? 0.7 : 1;
  const expo = FX_SSS ? new Float32Array(p.count) : null;
  for (let i = 0; i < p.count; i++) {
    const x0 = p.getX(i), y0 = p.getY(i), z0 = p.getZ(i);
    const len = Math.hypot(x0, y0, z0) || 1;
    const nx = x0 / len, ny = y0 / len, nz = z0 / len;
    const lo = vnoise(nx * 1.9 + seed, ny * 1.9, nz * 1.9);
    const hi = vnoise(nx * 5.4 + seed * 3, ny * 5.4, nz * 5.4);
    // `?fx=trees`: a finer ragged edge breaks the lobe outline (no extra triangles)
    const ragged = FX_TREES ? 0.12 * (vnoise(nx * 7.5 + seed * 5, ny * 7.5, nz * 7.5) - 0.5) : 0;
    const bump = 0.72 + 0.5 * lo + 0.2 * hi + ragged;
    p.setXYZ(i, nx * bump * l.r * core + l.x, ny * bump * l.r * l.flat * core + l.y, nz * bump * l.r * core + l.z);
    // Foliage catches sky light from above; a true sphere normal reads as a plastic ball.
    let mx = nx * 0.55, my = ny * 0.62 + 0.5, mz = nz * 0.55;
    const ml = Math.hypot(mx, my, mz) || 1;
    mx /= ml; my /= ml; mz /= ml;
    nor[i * 3] = mx; nor[i * 3 + 1] = my; nor[i * 3 + 2] = mz;
    const t = Math.min(1, Math.max(0, 0.46 + 0.5 * ny + 0.35 * (hi - 0.5)));
    c.copy(pal.dark).lerp(pal.mid, Math.min(1, t * 1.6));
    if (t > 0.6) c.lerp(pal.hi, (t - 0.6) / 0.4 * 0.7);
    // inner and lower canopy sit in shade under the outer leaves
    if (FX_TREES) c.multiplyScalar(0.7 + 0.3 * ss(-0.6, 0.6, ny));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    // exposure: crown tops and outer masses catch the sun; the underside sits in shade
    if (expo) expo[i] = 0.3 + 0.7 * ss(-0.5, 0.9, ny) * (0.75 + 0.25 * hi);
  }
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (expo) g.setAttribute('aExp', new Float32BufferAttribute(expo, 1));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

function woodGeo(from: Vector3, to: Vector3, r0: number, r1: number, sides: number, dark: number) {
  const dir = to.clone().sub(from);
  const h = dir.length();
  const g = new CylinderGeometry(r1, r0, h, sides, 1, true).translate(0, h / 2, 0).toNonIndexed();
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q);
  g.translate(from.x, from.y, from.z);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = TRUNK_A.clone().lerp(TRUNK_B, dark);
  const py = g.attributes.position;
  for (let i = 0; i < n; i++) {
    // contact darkening: the bark at the root flare sits in its own shade
    const f = FX_TREES ? 0.5 + 0.5 * ss(0, 1.6, py.getY(i)) : 1;
    col[i * 3] = c.r * f; col[i * 3 + 1] = c.g * f; col[i * 3 + 2] = c.b * f;
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (FX_SSS) g.setAttribute('aExp', new Float32BufferAttribute(new Float32Array(n), 1));
  g.deleteAttribute('uv');
  return g;
}

/** A drooping palm frond: tapered strip bent over a parabola, double-sided in the material. */
function frondGeo(base: Vector3, az: number, len: number, droop: number, width: number, seed: number) {
  const segs = 6;
  const pos: number[] = [], col: number[] = [], nor: number[] = [], expo: number[] = [];
  const dx = Math.cos(az), dz = Math.sin(az);
  const side = new Vector3(-dz, 0, dx);
  const c = new Color();
  const pt = (t: number) => new Vector3(base.x + dx * len * t, base.y + len * (0.62 * t - droop * t * t), base.z + dz * len * t);
  for (let s = 0; s < segs; s++) {
    const t0 = s / segs, t1 = (s + 1) / segs;
    const w = (t: number) => width * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.7) * (0.85 + 0.3 * h31(seed, Math.floor(t * 6), az));
    const a = pt(t0), b = pt(t1);
    const q = [a.clone().addScaledVector(side, w(t0)), a.clone().addScaledVector(side, -w(t0)), b.clone().addScaledVector(side, w(t1)), b.clone().addScaledVector(side, -w(t1))];
    // Both windings carry the same upward normal, so the underside of a frond is lit like its top.
    for (const i of [0, 1, 2, 2, 1, 3, 2, 1, 0, 3, 1, 2]) {
      pos.push(q[i].x, q[i].y, q[i].z); nor.push(0, 1, 0);
      c.copy(LEAF_MID).lerp(LEAF_HI, 0.25 + 0.6 * t0).multiplyScalar(0.85 + 0.3 * h31(seed, s, 3));
      col.push(c.r, c.g, c.b);
      expo.push(0.7 + 0.3 * t0);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (FX_SSS) g.setAttribute('aExp', new Float32BufferAttribute(expo, 1));
  return g;
}

/**
 * V5: Simplified to 4 species - rain tree, neem, conifer, palm.
 * Flowering trees (bougainvillea-like pink masses) removed - they created
 * jarring color contrast that undermined architectural realism.
 */
type Kind = 'rain' | 'neem' | 'column' | 'palm';
interface KindCfg { trunkH: number; trunkR: number; limbs: number; elev: number; len: number; clusterR: number; flat: number; pal: () => Pal }

const KINDS: Record<Kind, KindCfg> = {
  rain:   { trunkH: 5.0, trunkR: 0.40, limbs: 6, elev: 0.38, len: 6.2, clusterR: 2.0, flat: 0.68, pal: () => GREEN },
  neem:   { trunkH: 3.8, trunkR: 0.30, limbs: 6, elev: 0.85, len: 3.9, clusterR: 1.65, flat: 0.88, pal: () => GREEN },
  column: { trunkH: 1.6, trunkR: 0.24, limbs: 5, elev: 1.38, len: 3.2, clusterR: 1.25, flat: 1.45, pal: () => GREEN },
  palm:   { trunkH: 9.5, trunkR: 0.26, limbs: 0, elev: 0, len: 0, clusterR: 0, flat: 1, pal: () => GREEN },
};

/** Canopy exposure from height and radius within the crown (leaves only; wood keeps 0). */
function crownExposure(g: BufferGeometry, top: number, rad: number) {
  const a = g.getAttribute('aExp'), p = g.getAttribute('position');
  for (let i = 0; i < a.count; i++) {
    if (a.getX(i) <= 0) continue;
    const r = Math.hypot(p.getX(i), p.getZ(i));
    a.setX(i, 0.28 + 0.72 * ss(0.35, 1.0, p.getY(i) / top) * (0.55 + 0.45 * ss(0.2, 1.0, r / rad)));
  }
  a.needsUpdate = true;
}

/**
 * Procedural branching tree. Trunk, then limbs splayed from the crown, a sub-branch
 * forking off each limb, and a small noise-displaced foliage cluster on every tip.
 * Many small clusters give a ragged, see-through outline (the previous five big
 * lobes read as green balls); the wood stays visible between them.
 */
function genTree(kind: Kind, seed: number, lod: 0 | 1 | 2, mobile = false): { geo: BufferGeometry; fringe: BufferGeometry | null } {
  const cfg = KINDS[kind];
  const R = rng(seed * 7919 + 17);
  const parts: BufferGeometry[] = [];
  const sides = lod === 0 ? 7 : lod === 1 ? 5 : 4;
  const detail = lod === 0 ? 1 : 0;
  const cards: Lobe[] = [];

  if (kind === 'palm') {
    const H = cfg.trunkH * (0.85 + R() * 0.3), bend = (R() - 0.5) * 1.6, az0 = R() * 6.28;
    const segN = lod === 2 ? 2 : 5;
    let prev = new Vector3(0, 0, 0);
    for (let i = 1; i <= segN; i++) {
      const t = i / segN;
      const cur = new Vector3(Math.cos(az0) * bend * t * t, H * t, Math.sin(az0) * bend * t * t);
      parts.push(woodGeo(prev, cur, cfg.trunkR * (1.25 - 0.45 * (i - 1) / segN), cfg.trunkR * (1.25 - 0.45 * i / segN), sides, 0.15 + 0.2 * (i % 2)));
      prev = cur;
    }
    const nf = lod === 2 ? 7 : 11;
    for (let i = 0; i < nf; i++) {
      const az = (i / nf) * 6.283 + R() * 0.4;
      parts.push(frondGeo(prev, az, 3.6 + R() * 1.4, 0.55 + R() * 0.7, 0.62, seed + i));
    }
    const geo = mergeGeometries(parts, false)!;
    parts.forEach((p) => p.dispose());
    geo.computeBoundingSphere();
    return { geo, fringe: null };
  }

  const th = cfg.trunkH * (0.88 + R() * 0.28);
  const lean = (R() - 0.5) * 1.0;
  const mid = new Vector3(lean * 0.3, th * 0.55, lean * 0.1);
  const top = new Vector3(lean * 0.55, th, lean * 0.25);
  parts.push(woodGeo(new Vector3(0, 0, 0), mid, cfg.trunkR * 1.15, cfg.trunkR * 0.8, sides, 0));
  parts.push(woodGeo(mid, top, cfg.trunkR * 0.8, cfg.trunkR * 0.58, sides, 0.1));
  const pal = cfg.pal();
  let ci = 0;
  const cluster = (x: number, y: number, z: number, r: number, ps: Pal = pal) => {
    const l: Lobe = { x, y, z, r, flat: cfg.flat * (0.9 + R() * 0.2) };
    parts.push(lobeGeo(l, FX_SSS && !mobile ? Math.max(0, detail - 1) : detail, seed * 3.1 + ci++ * 5.3, ps, !mobile));
    cards.push(l);
  };
  const N = cfg.limbs + (R() < 0.5 ? 1 : 0);
  for (let i = 0; i < N; i++) {
    const az = (i / N) * 6.283 + (R() - 0.5) * 0.8;
    const el = cfg.elev + (R() - 0.5) * 0.35;
    const L = cfg.len * (0.8 + R() * 0.4);
    const dir = new Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const end = top.clone().addScaledVector(dir, L);
    parts.push(woodGeo(top, end, cfg.trunkR * 0.5, cfg.trunkR * 0.2, Math.max(3, sides - 2), 0.4));
    const ps = cfg.pal();
    cluster(end.x, end.y, end.z, cfg.clusterR * (0.85 + R() * 0.4), ps);
    if (lod < 2) {
      const f = top.clone().addScaledVector(dir, L * 0.55);
      const az2 = az + (R() < 0.5 ? 0.8 : -0.8);
      const el2 = el + 0.25;
      const d2 = new Vector3(Math.cos(az2) * Math.cos(el2), Math.sin(el2), Math.sin(az2) * Math.cos(el2));
      const e2 = f.clone().addScaledVector(d2, L * 0.6);
      parts.push(woodGeo(f, e2, cfg.trunkR * 0.28, cfg.trunkR * 0.12, 3, 0.55));
      cluster(e2.x, e2.y, e2.z, cfg.clusterR * (0.7 + R() * 0.3), ps);
      if (lod === 0 && R() < 0.7) cluster(f.x * 0.9, f.y + cfg.clusterR * 0.5, f.z * 0.9, cfg.clusterR * 0.62, ps);
    }
  }
  cluster(top.x, top.y + cfg.clusterR * 0.9 * cfg.flat, top.z, cfg.clusterR * 1.0);

  const geo = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  geo.computeBoundingSphere();
  // `?fx=trees`: 8 cards per lobe at LOD0 and 4 at LOD1 (half on mobile); V5 used 2 and 1
  const per = FX_SSS ? (lod === 0 ? (mobile ? 8 : 22) : (mobile ? 4 : 9)) : FX_TREES ? (lod === 0 ? (mobile ? 4 : 8) : (mobile ? 2 : 4)) : (lod === 0 ? 2 : 1);
  const fringe = lod === 2 ? null : fringeGeo(cards, per, seed, pal, FX_SSS && !mobile);
  // `?fx=leafsss`: exposure is set per crown (height and radius), so it reads as a canopy gradient, not per ball
  if (FX_SSS) { const rad = cfg.len * 1.1 + cfg.clusterR; crownExposure(geo, th, rad); if (fringe) crownExposure(fringe, th, rad); }
  return { geo, fringe };
}

/**
 * Alpha mask for the leaf cards: many small leaflets on a transparent card. The
 * clusters give a canopy its mass, but its outline is what the eye reads; these
 * cards sit on the outside of each cluster and break the outline into leaf shapes.
 */
function leafMask(size = 256, sss = false, dense = false) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  if (sss) { c.fillStyle = '#000'; c.fillRect(0, 0, size, size); } else c.clearRect(0, 0, size, size);
  const R = rng(9182);
  const cx = size / 2, cy = size / 2;
  // a sprig of separate pointed leaves with sky between them, so the outline reads as foliage at eye level
  for (let i = 0, n = dense ? 130 : FX_TREES ? 480 : 320; i < n; i++) {
    const a = R() * Math.PI * 2;
    const rad = Math.pow(R(), 0.62) * size * 0.46;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad * 0.86;
    const rr = FX_TREES ? size * (0.018 + R() * 0.032) * (1 - rad / (size * 0.52) * 0.4) : size * (0.014 + R() * 0.03) * (1 - rad / (size * 0.52) * 0.4);
    c.fillStyle = '#fff';
    c.save(); c.translate(x, y); c.rotate(a + (R() - 0.5) * 1.4);
    const ll = rr * (dense ? 2.6 : 2.1), lw = rr * (dense ? 0.95 : 0.8);
    c.beginPath(); c.moveTo(-ll, 0); c.quadraticCurveTo(0, -lw * 1.6, ll, 0); c.quadraticCurveTo(0, lw * 1.6, -ll, 0); c.fill();
    c.restore();
  }
  const t = new CanvasTexture(cv);
  // `sss`: the mask is data, not colour, so it is read linearly; the black backing keeps antialiased edges
  // as partial coverage instead of white-with-alpha, which the green channel would read as solid
  if (!sss) t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

/** Leaf cards on the outside of each foliage cluster, as one merged geometry. */
function fringeGeo(lobes: Lobe[], per: number, seed: number, pal: Pal, dense: boolean): BufferGeometry | null {
  const R = rng(Math.floor(seed * 7919) + 13);
  const parts: BufferGeometry[] = [];
  const c = new Color();
  for (const l of lobes) {
    for (let k = 0; k < per; k++) {
      const a = R() * Math.PI * 2, b = Math.acos(1 - 1.6 * R());
      const nx = Math.sin(b) * Math.cos(a), ny = Math.cos(b), nz = Math.sin(b) * Math.sin(a);
      const w = l.r * (dense ? 0.27 + 0.2 * R() : FX_TREES ? 0.55 + 0.35 * R() : 0.95 + R() * 0.5);
      const g = new PlaneGeometry(w * 2, w * 1.7);
      g.rotateZ((R() - 0.5) * 1.6);
      g.rotateY(a + Math.PI / 2);
      g.rotateX((R() - 0.5) * 0.8);
      if (FX_SSS && R() < 0.33) g.rotateX(Math.PI * (0.3 + 0.2 * R()));
      const out = dense ? 0.45 + 0.7 * Math.sqrt(R()) : FX_SSS ? 0.88 : 0.72;
      g.translate(l.x + nx * l.r * out, l.y + ny * l.r * l.flat * out, l.z + nz * l.r * out);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      if (FX_SSS) {
        const ex = new Float32Array(n);
        for (let q = 0; q < n; q++) ex[q] = 0.45 + 0.55 * ss(-0.4, 0.9, ny);
        g.setAttribute('aExp', new Float32BufferAttribute(ex, 1));
      }
      if (FX_TREES) {
        // bent normal: the lobe's outward direction, biased up (cards are lit like the canopy)
        const bn = new Float32Array(n * 3);
        const bx = nx * 0.55, by = ny * 0.62 + 0.5, bz = nz * 0.55, bl = Math.hypot(bx, by, bz) || 1;
        for (let q = 0; q < n; q++) { bn[q * 3] = bx / bl; bn[q * 3 + 1] = by / bl; bn[q * 3 + 2] = bz / bl; }
        g.setAttribute('normal', new Float32BufferAttribute(bn, 3));
      }
      const t = Math.min(1, Math.max(0, 0.5 + 0.5 * ny));
      c.copy(pal.mid).lerp(pal.hi, t * 0.9).lerp(pal.dark, (1 - t) * 0.45).multiplyScalar(dense ? 0.7 + 0.6 * R() : 1);
      for (let q = 0; q < n; q++) { col[q * 3] = c.r; col[q * 3 + 1] = c.g; col[q * 3 + 2] = c.b; }
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      parts.push(g.index ? g.toNonIndexed() : g);
    }
  }
  if (!parts.length) return null;
  const m = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (m) m.computeBoundingSphere();
  return m;
}

interface SpeciesLod { geo: BufferGeometry; fringe: BufferGeometry | null }
interface Species { name: Kind; weight: number; lods: [SpeciesLod, SpeciesLod, SpeciesLod]; doubleSided: boolean }

function makeSpecies(mobile: boolean): Species[] {
  /**
   * V5: Rebalanced species distribution without flowering trees.
   * Rain trees and neem dominate (as in real GIFT City), with accent conifers and palms.
   */
  const defs: { kind: Kind; weight: number; seed: number }[] = [
    { kind: 'rain', weight: 0.24, seed: 1 }, { kind: 'rain', weight: 0.18, seed: 2 },
    { kind: 'neem', weight: 0.18, seed: 3 }, { kind: 'neem', weight: 0.14, seed: 4 },
    { kind: 'column', weight: 0.08, seed: 7 },
    { kind: 'palm', weight: 0.10, seed: 8 }, { kind: 'palm', weight: 0.08, seed: 9 },
  ];
  return defs.map((d) => ({
    name: d.kind, weight: d.weight, doubleSided: false,
    lods: [genTree(d.kind, d.seed, 0, mobile), genTree(d.kind, d.seed, 1, mobile), genTree(d.kind, d.seed, 2, mobile)],
  }));
}

/**
 * `?fx=trees`: GTAOPass draws the scene's normal buffer with a MeshNormalMaterial override, which ignores
 * alphaTest, so alpha-tested cards leave square AO halos. The override material is the only one that
 * is a MeshNormalMaterial, so cards draw nothing in that pass (an empty draw range is read after
 * onBeforeRender) and are restored straight after, for colour and shadow passes.
 */
function skipInNormalPass(_r: unknown, _s: unknown, _c: unknown, geometry: BufferGeometry, material: Material) {
  geometry.setDrawRange(0, (material as Material & { isMeshNormalMaterial?: boolean }).isMeshNormalMaterial ? 0 : Infinity);
}
function restoreRange(_r: unknown, _s: unknown, _c: unknown, geometry: BufferGeometry) { geometry.setDrawRange(0, Infinity); }

export interface Trees {
  group: Group;
  positions: { x: number; z: number; s: number }[];
  tick(time: number): void;
  setNight(n: number): void;
  count: number;
  dispose(): void;
}

export function buildTrees(radius: number, spacingScale: number, footprints: Obstacle[], keepClear: Obstacle[], mobile = false, vegetationLOD = 0): Trees {
  const sp = makeSpecies(mobile);
  const R = rng(4242);
  const obstacles = footprints.concat(keepClear);
  // Adjust LOD distances based on vegetationLOD tier (0=high, 1=medium, 2=low)
  // High quality: more LOD0/LOD1 at further distances
  // Phone tier (2): phone cameras sit far back, so an earlier transition shows bare-ball crowns
  const LOD0_DIST = vegetationLOD === 0 ? 160 : vegetationLOD === 1 ? 100 : 130;
  const LOD1_DIST = vegetationLOD === 0 ? 320 : vegetationLOD === 1 ? 220 : 300;
  const NEAR = LOD1_DIST;

  const blocked = (x: number, z: number, pad = 5) => {
    for (const o of obstacles) if (x > o.x0 - pad && x < o.x1 + pad && z > o.z0 - pad && z < o.z1 + pad) return true;
    return false;
  };

  type Inst = { x: number; z: number; s: number; r: number; sp: number; lod: 0 | 1 | 2; tint: number };
  const insts: Inst[] = [];
  const taken: Inst[] = [];
  const pick = (median: boolean) => {
    const v = R();
    // Median trees are palms. Indices 7 and 8 date from a longer species list and match nothing, so
    // without `?fx=trees` those trees stay undrawn, as before.
    if (median) return v < 0.7 ? (v < 0.35 ? (FX_TREES ? 5 : 7) : FX_TREES ? 6 : 8) : 6;
    let a = 0;
    for (let i = 0; i < sp.length; i++) { a += sp[i].weight; if (v < a) return i; }
    return 0;
  };
  const add = (x: number, z: number, median = false, scale = 1) => {
    const d = Math.hypot(x, z);
    if (d > radius) return;
    if (blocked(x, z, 4)) return;
    // single gate for every tree: trunk at least 1 m behind any kerb line
    if (carriagewayClearance(x, z, 24) < 1.0) return;
    // Minimum spacing: a continuous hedge of canopies is the other half of the
    // game-engine look. Real street planting has gaps you can see the city through.
    const min = d < NEAR ? 17 : 23;
    for (let i = taken.length - 1, n = 0; i >= 0 && n < 220; i--, n++) {
      const t = taken[i];
      if (Math.abs(t.x - x) < min && Math.abs(t.z - z) < min) return;
    }
    // Use vegetationLOD-adjusted distance thresholds for LOD selection
    const inst = { x, z, s: scale * (0.62 + R() * 0.78), r: R() * 6.28, sp: pick(median), lod: (d < LOD0_DIST ? 0 : d < LOD1_DIST ? 1 : 2) as 0 | 1 | 2, tint: R() };
    insts.push(inst);
    taken.push(inst);
  };

  // Every scatter goes through `free`: off carriageways, walks, junction boxes, building
  // footprints (+pad), water and the camera's low corridor.
  const free = (x: number, z: number, pad: number) => isFreeGround(x, z, pad) && !blocked(x, z, pad);

  // Avenue rows: one row per side, on the verge just behind the sidewalk, regular pitch with gaps.
  for (const r of ROADS) {
    if (!isSurfaced(r) || r.construction || r.cls === 'service') continue;
    const L = polylineLength(r.pts);
    if (L < 20) continue;
    const pitch = (r.cls === 'tertiary' || r.cls === 'trunk' ? 14 : 18) * spacingScale;
    const nr = polylineNormals(r.pts);
    for (const side of [1, -1]) {
      const off = side * (r.width / 2 + r.sidewalk + 2.8);
      const line = offsetPolyline(r.pts, off, nr);
      for (let t = pitch * 0.5 + R() * 4; t < L - 4; t += pitch) {
        if (R() > 0.84) continue;
        const p = slicePolyline(line, t, t + 0.01)[0];
        if (!p) continue;
        const [x, z] = [p[0] + (R() - 0.5) * 1.2, p[1] + (R() - 0.5) * 1.2];
        if (Math.hypot(x, z) > radius || !free(x, z, 1)) continue;
        // keep sight triangles at junctions open
        if (occNear(x, z, 2, OCC.JUNCTION)) continue;
        add(x, z, false, 1);
      }
    }
  }
  // Twin-carriageway medians (sidewalk suppressed on that side): palms and low hedging.
  const medians: [number, number, number, number][] = [];
  for (const r of ROADS) {
    if (!r.oneway || !isSurfaced(r) || (r.walkLeft && r.walkRight)) continue;
    const side = r.walkLeft ? -1 : 1;
    const nr = polylineNormals(r.pts);
    const L = polylineLength(r.pts);
    for (let gap = 3; gap <= 12; gap += 1.5) {
      const line = offsetPolyline(r.pts, side * (r.width / 2 + gap), nr);
      const probe = slicePolyline(line, L / 2, L / 2 + 0.01)[0];
      if (!probe || (occAt(probe[0], probe[1]) & OCC.CARRIAGEWAY)) {
        // median found: plant at half the gap
        const mid = offsetPolyline(r.pts, side * (r.width / 2 + Math.max(1.5, (gap - 1.5) / 2)), nr);
        for (let t = 8; t < L - 8; t += 22 * spacingScale) {
          const seg = slicePolyline(mid, t, t + 1);
          const p = seg[0], q2 = seg[seg.length - 1];
          if (!p || !q2) continue;
          const tl = Math.hypot(q2[0] - p[0], q2[1] - p[1]) || 1;
          if (!occNear(p[0], p[1], 1.5, OCC.CARRIAGEWAY | OCC.JUNCTION) && Math.hypot(p[0], p[1]) < radius) {
            add(p[0], p[1], true, 0.85);
            medians.push([p[0], p[1], (q2[0] - p[0]) / tl, (q2[1] - p[1]) / tl]);
          }
        }
        break;
      }
    }
  }
  // Parks, lawns and pitches from OSM: an uneven stand, denser at the edges; pitches stay open.
  for (const a of AREAS) {
    if (!(a.kind === 'park' || a.kind === 'grass')) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of a.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) > radius) continue;
    const n = Math.min(160, Math.floor(a.areaM2 / ((a.kind === 'park' ? 260 : 700) * spacingScale)));
    for (let q = 0; q < n; q++) {
      const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0);
      if (!pointInPolygon(x, z, a.pts) || !free(x, z, 3)) continue;
      add(x, z, false, 1.05 + R() * 0.25);
    }
  }
  // Tower plot: a planted crescent inside the curved west boundary, a grove on the east strips.
  // Tower envelope, basement ramp and drop-off are kept open.
  const plotFree = (x: number, z: number) =>
    PLOT.contains(x, z, 3) && !(x > TOWER_KEEP.x0 && x < TOWER_KEEP.x1 && z > TOWER_KEEP.z0 && z < TOWER_KEEP.z1) &&
    !(x > RAMP.x0 - 3 && x < RAMP.x1 + 3 && z > RAMP.z0 && z < RAMP.z1 + 3) && !(x > DROPOFF.x0 - 2 && x < DROPOFF.x1 && z > DROPOFF.z0 - 3 && z < DROPOFF.z1 + 3) &&
    !blocked(x, z, 2);
  for (let a = Math.PI * 0.53; a < Math.PI * 1.47; a += 0.085) {
    for (const rr of [PLOT.westR - 6, PLOT.westR - 13]) {
      const x = Math.cos(a) * rr + (R() - 0.5) * 2, z = Math.sin(a) * rr + (R() - 0.5) * 2;
      if (plotFree(x, z)) add(x, z, false, 1.0 + R() * 0.3);
    }
  }
  for (let z = PLOT.northZ + 6; z < PLOT.southZ - 4; z += 11) {
    const x = PLOT.eastX - 7 + (R() - 0.5) * 2;
    if (plotFree(x, z)) add(x, z, false, 0.95 + R() * 0.2);
  }
  for (let x = -20; x < PLOT.eastX - 4; x += 12) {
    for (const z of [PLOT.southZ - 7, PLOT.northZ + 7]) if (plotFree(x, z)) add(x + (R() - 0.5) * 2, z, false, 1.0);
  }

  const group = new Group();
  let discTex: CanvasTexture | null = null;
  const geos: BufferGeometry[] = [];
  const mats: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const uTime = { value: 0 };
  const uNight = { value: 0 };
  const dummy = new Object3D();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const m4 = new Matrix4();
  const col = new Color();
  const tilt = new Quaternion(), euler = new Euler();

  /**
   * H6: Tree wind with position-based phase and height-squared amplitude.
   *
   * Each tree gets a unique sway phase from its instance position, so there's no
   * synchronized waving across the scene. Frequency varies 0.3-0.8 Hz per tree.
   * Amplitude scales with height squared - taller parts sway more, matching real
   * tree physics where the top of a canopy moves much more than the base.
   *
   * Wind parameters:
   * - Base amplitude: 0.05-0.15m at canopy height
   * - Frequency: 0.3-0.8 Hz per tree (derived from position hash)
   * - Height weighting: smoothstep from trunk to canopy, then squared
   */
  const swayMat = () => {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.uniforms.uNight = uNight;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vOP; uniform float uNight;
${FX_SSS ? 'varying float vExp;' : ''}
float lh(vec3 p){ p = fract(p*vec3(443.9,441.4,437.2)); p += dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
float ln(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(lh(i),lh(i+vec3(1,0,0)),f.x), mix(lh(i+vec3(0,1,0)),lh(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(lh(i+vec3(0,0,1)),lh(i+vec3(1,0,1)),f.x), mix(lh(i+vec3(0,1,1)),lh(i+vec3(1,1,1)),f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
// Clump shading: a mid-grey-centred modulation, so the mean brightness of the
// canopy is unchanged and only its internal contrast rises.
float cl = ln(vOP * 1.55) * 0.65 + ln(vOP * 4.8) * 0.35;
${FX_SSS ? `float wood = 1.0 - step(0.01, vExp);
// bark: vertical fissures and a finer grain on wood; leaves keep the clump pattern
float bk = ln(vec3(vOP.x * 7.0, vOP.y * 1.1, vOP.z * 7.0)) * 0.6 + ln(vec3(vOP.x * 26.0, vOP.y * 2.6, vOP.z * 26.0)) * 0.4;
diffuseColor.rgb *= mix(0.50 + 0.50 * cl, 0.7 + 0.6 * bk, wood);
diffuseColor.rgb *= mix(1.0, mix(0.55, 1.15, vExp), 1.0 - wood);` : 'diffuseColor.rgb *= 0.50 + 0.50 * cl;'}
// Foliage at night is nearly monochrome; keeping it green is a classic tell.
float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(0.82, 0.90, 1.08), uNight * 0.72);`);

      if (FX_SSS) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `// Translucency: a leaf backlit by the sun glows yellow-green. The sun's view-space direction and colour
// come from the lit scene itself, so the glow follows time of day with no extra uniform. Shadowed
// canopy keeps a small floor so a tree inside the tower's shadow does not light up.
#if NUM_DIR_LIGHTS > 0
{
  float tsh = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  tsh = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
  #endif
  vec3 Ls = directionalLights[ 0 ].direction;
  vec3 sunC = directionalLights[ 0 ].color;
  float k = step( 0.01, vExp ) * vExp;
  float nl = dot( normal, Ls );
  float wrapD = saturate( ( nl + 0.5 ) / 1.5 ) - saturate( nl );
  float back = pow( saturate( dot( -geometryViewDir, Ls ) ), 5.0 );
  vec3 tint = diffuseColor.rgb * vec3( 1.6, 1.7, 0.6 );
  float sh = mix( 0.3, 1.0, tsh ) * ( 1.0 - uNight ) * mix( 0.45, 1.0, vExp );
  outgoingLight += k * sunC * RECIPROCAL_PI * ( diffuseColor.rgb * wrapD * 0.35 * sh + tint * back * 0.5 * sh );
}
#endif
#include <opaque_fragment>`);
      // V8 warm bounce: sunlit ground and walls bounce warm light into the canopy and trunk. Under a low sun the
      // sky fill is blue-lavender, and leaves lit only by it read grey; a small warm lift stops that without a tint.
      if (FX_TREES && !FX_SSS) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * vec3(0.11, 0.095, 0.04) * (1.0 - uNight) * 0.7;
#include <opaque_fragment>`);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uTime;
varying vec3 vOP;
${FX_SSS ? 'attribute float aExp; varying float vExp;' : ''}

// H6: Hash function for per-tree frequency variation
float treeHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  // H6: Position-based wind with height-squared amplitude
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  ${FX_SSS ? `// per-tree clump offset: trees of one species no longer share the same clump pattern
  vOP = position + vec3(fract(ip.x * 0.0137 + ip.z * 0.0071) * 7.0, 0.0, fract(ip.z * 0.0113 + 0.31) * 7.0);
  vExp = aExp;` : 'vOP = position;'}

  // Per-tree frequency variation: 0.3-0.8 Hz (1.88-5.03 rad/s)
  float freqHash = treeHash(ip.xz * 0.1);
  float freq = 1.88 + freqHash * 3.15;

  // Phase offset from position - no synchronization between trees
  float phaseX = ip.x * 0.37 + ip.z * 0.21 + freqHash * 6.28;
  float phaseZ = ip.z * 0.29 + ip.x * 0.17 + (1.0 - freqHash) * 6.28;

  // Height-based amplitude: smoothstep from trunk (3.5m) to canopy (11m)
  float heightFactor = smoothstep(3.5, 11.0, position.y);
  // Square the height factor for realistic physics (top moves much more)
  float heightSq = heightFactor * heightFactor;

  // Base amplitude 0.05-0.15m, scaled by height squared
  float baseAmp = 0.05 + freqHash * 0.10;
  float amt = heightSq * baseAmp;

  // Apply wind displacement
  transformed.x += sin(uTime * freq + phaseX) * amt;
  transformed.z += cos(uTime * freq * 0.83 + phaseZ) * amt * 0.8;
}`);
    };
    mats.push(m);
    return m;
  };

  // One shared alpha mask for every fringe card.
  const leafTex = leafMask(256, false, FX_SSS && !mobile);
  // `?fx=leafsss`: a second mask for the cards (see leafMask); desktop also resolves cards with alpha-to-coverage
  const leafTexSSS = FX_SSS ? leafMask(256, true, !mobile) : null;
  const fringeMat = () => {
    const m = swayMat();
    if (FX_TREES) {
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
      };
      m.customProgramCacheKey = () => 'curv-trees-fringe-bent';
    }
    m.alphaMap = leafTexSSS ?? leafTex;
    m.alphaTest = leafTexSSS ? 0.3 : 0.4;
    if (leafTexSSS && !mobile) m.alphaToCoverage = true;
    m.side = DoubleSide;
    m.shadowSide = DoubleSide;
    return m;
  };

  let total = 0;
  for (let si = 0; si < sp.length; si++) {
    for (const lod of [0, 1, 2] as const) {
      const list = insts.filter((i) => i.sp === si && i.lod === lod);
      if (!list.length) continue;
      const { geo, fringe: fgeo } = sp[si].lods[lod];
      geos.push(geo);
      const gm = swayMat();
      if (sp[si].doubleSided) { gm.side = DoubleSide; gm.shadowSide = DoubleSide; }
      const fmesh = fgeo ? new InstancedMesh(fgeo, fringeMat(), list.length) : null;
      if (fgeo) geos.push(fgeo);
      const mesh = new InstancedMesh(geo, gm, list.length);
      list.forEach((t, i) => {
        q.setFromAxisAngle(up, t.r);
        dummy.position.set(t.x, 0, t.z);
        dummy.quaternion.copy(q);
        if (FX_SSS) {
          // a 1-3 degree lean, a different one per tree
          tilt.setFromEuler(euler.set(((t.tint * 13.37) % 1 - 0.5) * 0.05, 0, ((t.tint * 17.9) % 1 - 0.5) * 0.05));
          dummy.quaternion.multiply(tilt);
        }
        dummy.scale.set(t.s * (0.9 + ((t.tint * 5.17) % 1) * 0.25), t.s * (0.92 + ((t.tint * 2.3) % 1) * 0.2), t.s * (0.9 + ((t.tint * 3.11) % 1) * 0.25));
        dummy.updateMatrix();
        m4.copy(dummy.matrix);
        mesh.setMatrixAt(i, m4);
        fmesh?.setMatrixAt(i, m4);
        // Near-white multiplicative tint: value varies far more than hue between neighbours.
        const v = 0.78 + ((t.tint * 7.31) % 1) * 0.42, hs = (((t.tint * 9.7) % 1) - 0.5) * (FX_SSS ? 0.34 : 0.16);
        col.setRGB(v * (1 + hs), v * (1 + (FX_SSS ? hs * 0.5 : 0)), v * (1 - hs * 1.4));
        mesh.setColorAt(i, col);
        fmesh?.setColorAt(i, col);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = lod < 2;
      mesh.receiveShadow = lod < 2;
      mesh.frustumCulled = false;
      group.add(mesh);
      if (fmesh) {
        fmesh.instanceMatrix.needsUpdate = true;
        if (fmesh.instanceColor) fmesh.instanceColor.needsUpdate = true;
        fmesh.castShadow = lod === 0;
        fmesh.receiveShadow = FX_TREES; // cards in a canopy's own shadow must go dark like the lobes beside them
        fmesh.frustumCulled = false;
        // `?fx=trees`: GTAOPass renders normals with a MeshNormalMaterial override that ignores alphaTest,
        // so alpha-tested cards draw square AO halos. Skip the cards in that pass only (an empty draw range
        // is read after onBeforeRender); the lobes still occlude, and the cards render normally in colour and shadow.
        if (FX_TREES) { fmesh.onBeforeRender = skipInNormalPass; fmesh.onAfterRender = restoreRange; }
        group.add(fmesh);
      }
      total += list.length;
    }
  }

  // Median hedging and bed planting in the near field.
  const shrubGeo = new IcosahedronGeometry(1, 1);
  {
    const p = shrubGeo.attributes.position;
    const sc = new Float32Array(p.count * 3);
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      c.copy(LEAF_DARK).lerp(LEAF_MID, 0.35 + 0.5 * y);
      sc[i * 3] = c.r; sc[i * 3 + 1] = c.g; sc[i * 3 + 2] = c.b;
    }
    shrubGeo.setAttribute('color', new Float32BufferAttribute(sc, 3));
    shrubGeo.deleteAttribute('uv');
  }
  geos.push(shrubGeo);
  const shrubs: { x: number; z: number; s: number }[] = [];
  // continuous low hedging along medians, between the median trees
  for (const [mx, mz, dx, dz] of medians) for (let k = -3; k <= 3; k++) {
    if (k === 0) continue; // the tree stands there
    const x = mx + dx * k * 2.6 + (R() - 0.5) * 0.6, z = mz + dz * k * 2.6 + (R() - 0.5) * 0.6;
    if (!occNear(x, z, 1, OCC.CARRIAGEWAY | OCC.JUNCTION)) shrubs.push({ x, z, s: 0.55 + R() * 0.5 });
  }
  // Open land: GIFT City's unbuilt plots carry low dry scrub (Prosopis and grasses), in clumps.
  // Never on roads, walks, junctions, buildings, the plot, construction parcels or water.
  const scrub: { x: number; z: number; s: number }[] = [];
  const scrubR = Math.min(radius, 520);
  const nScrub = Math.floor(2600 / spacingScale);
  for (let q = 0, tries = 0; q < nScrub && tries < nScrub * 6; tries++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * scrubR;
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    if (!isFreeGround(cx, cz, 3, OCC.CONSTRUCTION | OCC.GREEN) || blocked(cx, cz, 2)) continue;
    const k = 2 + Math.floor(R() * 5);
    for (let i = 0; i < k; i++) {
      const x = cx + (R() - 0.5) * 7, z = cz + (R() - 0.5) * 7;
      if (isFreeGround(x, z, 1.5, OCC.CONSTRUCTION)) { scrub.push({ x, z, s: 0.35 + R() * 0.55 }); q++; }
    }
  }
  if (shrubs.length) {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
    mats.push(m);
    const sm = new InstancedMesh(shrubGeo, m, shrubs.length);
    shrubs.forEach((s, i) => {
      dummy.position.set(s.x, 0.22 * s.s, s.z); dummy.rotation.set(0, R() * 6, 0);
      dummy.scale.set(s.s * 1.5, s.s * 0.55, s.s * 1.3); dummy.updateMatrix(); sm.setMatrixAt(i, dummy.matrix);
    });
    sm.instanceMatrix.needsUpdate = true;
    sm.frustumCulled = false;
    sm.receiveShadow = true;
    group.add(sm);
  }

  // `?fx=scrub` replaces this vacant-land scrub with groundcover.ts (OSM-driven); `?fx=none` keeps it
  if (scrub.length && !fx('scrub')) {
    // dry scrub and grass tussocks: three crossed alpha cards (6 tris) using the leaf mask,
    // tinted olive to straw per instance
    const cards: BufferGeometry[] = [];
    // both faces built explicitly (front-side only): with DoubleSide, three.js flips the forced-up
    // normal on back faces, which renders them black
    for (let k = 0; k < 6; k++) {
      const c = new PlaneGeometry(2, 1.1).translate(0, 0.5, 0).rotateY(((k % 3) * Math.PI) / 3 + (k >= 3 ? Math.PI : 0));
      const n = c.attributes.position.count, nor = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { nor[i * 3 + 1] = 1; } // lit like ground cover, not like walls
      c.setAttribute('normal', new Float32BufferAttribute(nor, 3));
      cards.push(c);
    }
    const g = mergeGeometries(cards, false)!;
    cards.forEach((c) => c.dispose());
    geos.push(g);
    const SR = rng(311);
    const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, alphaMap: leafTex, alphaTest: 0.45 });
    mats.push(m);
    const sm = new InstancedMesh(g, m, scrub.length);
    const dry = [new Color('#5e6a3c'), new Color('#6f6c42'), new Color('#7d7550'), new Color('#4f5a34'), new Color('#8a7f5a')];
    scrub.forEach((b, i) => {
      dummy.position.set(b.x, -0.05, b.z); dummy.rotation.set(0, SR() * 6, 0);
      dummy.scale.set(b.s * (0.9 + SR() * 0.8), b.s * (0.6 + SR() * 0.6), b.s * (0.9 + SR() * 0.8));
      dummy.updateMatrix(); sm.setMatrixAt(i, dummy.matrix);
      sm.setColorAt(i, col.copy(dry[Math.floor(SR() * dry.length)]).multiplyScalar(0.85 + SR() * 0.3));
    });
    sm.instanceMatrix.needsUpdate = true;
    if (sm.instanceColor) sm.instanceColor.needsUpdate = true;
    // no shadow receipt: a vertical card with an up-facing normal gets shadow-map acne (black blotches)
    sm.frustumCulled = false; sm.receiveShadow = false; sm.castShadow = false;
    sm.name = 'scrub';
    if (FX_TREES) { sm.onBeforeRender = skipInNormalPass; sm.onAfterRender = restoreRange; }
    group.add(sm);
  }

  // Contact darkening under each canopy (`?fx=trees`): a soft dark disc just above the ground,
  // no depth write and no alpha test, so it cannot draw a square edge.
  if (FX_TREES && insts.some((t) => t.sp < sp.length)) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const cx = cv.getContext('2d')!;
    const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.32)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
    const tex = new CanvasTexture(cv);
    tex.colorSpace = SRGBColorSpace;
    const dm = new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: '#000000' });
    const dg = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // canopy radius per species (metres at unit scale): rain, neem, column, palm
    const CANOPY_R = [6.5, 5.0, 2.4, 3.2];
    const drawn = insts.filter((t) => t.sp < sp.length);   // sp >= length is never drawn
    const dm4 = new Matrix4();
    const discs = new InstancedMesh(dg, dm, drawn.length);
    drawn.forEach((t, i) => {
      const k = t.sp <= 1 ? 0 : t.sp <= 3 ? 1 : t.sp === 4 ? 2 : 3;
      const r = CANOPY_R[k] * t.s * 0.9;
      dm4.makeScale(2 * r, 1, 2 * r).setPosition(t.x, 0.035, t.z);
      discs.setMatrixAt(i, dm4);
    });
    discs.instanceMatrix.needsUpdate = true;
    discs.frustumCulled = false;
    discs.renderOrder = 3;   // after the near ground layer (renderOrder 2), so it is not painted over
    discs.castShadow = false; discs.receiveShadow = false;
    group.add(discs);
    geos.push(dg); mats.push(dm);
    discTex = tex;
  }

  return {
    group, count: total,
    positions: insts.map((t) => ({ x: t.x, z: t.z, s: t.s })),
    tick(t) { uTime.value = t; },
    setNight(n) { uNight.value = n; },
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); leafTex.dispose(); leafTexSSS?.dispose(); discTex?.dispose(); },
  };
}
