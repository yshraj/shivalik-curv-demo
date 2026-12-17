/**
 * The single spatial source of truth for the scene.
 *
 * Everything that is placed on the ground (road surfaces, junctions, kerbs, markings, the tower
 * plot, buildings, trees, lamps, parking, traffic lanes) reads its geometry from here. The data
 * comes from `site_data.json`, which `web/tools/osm_extract.py` builds from an OpenStreetMap
 * snapshot. Coordinates are local metres: +x east, +z south (so -z is north), origin at the
 * Plot 37C centre. See deliverables/web/SPATIAL_ARCHITECTURE.md for the full chain.
 *
 * On top of the vector data this module keeps a 2 m occupancy raster so that every placement
 * rule (no tree on a carriageway, no building over a sidewalk, ...) is one O(1) lookup and the
 * same lookup is used by the validation suite.
 */
import data from './site_data.json' with { type: 'json' };

export type Vec2 = [number, number];
export type RoadClass = 'trunk' | 'trunk_link' | 'tertiary' | 'tertiary_link' | 'residential' | 'service' | 'construction' | 'track' | 'footway';

export interface Road {
  id: number; cls: RoadClass; name: string; oneway: boolean; lanes: number; width: number;
  sidewalk: number; drivable: boolean; priority: number; construction: boolean; bridge: boolean;
  pts: Vec2[]; nodes: number[];
  /** sidewalk suppressed on the left/right side (a twin carriageway or median sits there) */
  walkLeft: boolean; walkRight: boolean;
}
export interface Node { id: number; x: number; z: number; degree: number; roads: number[]; radius: number; head: number }
export interface Footprint { id: number; kind: string; name: string; levels: number | null; height: number | null; heightSource: string | null; pts: Vec2[]; areaM2: number }
export interface Area { id: number; kind: string; pts: Vec2[]; areaM2: number }

export const META = data.meta;

/** Plot 37C (the CURV plot) as enclosed by real OSM roads. Analytic so it can be tested. */
export const PLOT = {
  /** back of the sidewalk on the curved west road (smoothed centreline r >= 66.9, half-width 3.5, walk 2.5) */
  westR: 60,
  /** back of the sidewalk on the service road (centreline x ~= 47, half-width 2.75, walk 1.5) */
  eastX: 42,
  /** north road reaches z = -63 over x 27..50 (edge -59.5, walk -57) */
  northZ: -56,
  /** GIFT City Road (south, eastbound) centre z = 75 at x = 0: edge 71.5, walk 68.5 */
  southZ: 67,
  contains(x: number, z: number, pad = 0) {
    if (x > this.eastX - pad || z < this.northZ + pad || z > this.southZ - pad) return false;
    return x >= 0 || Math.hypot(x, z) < this.westR - pad;
  },
};
/** Tower footprint from the GLB (CURV_Frame_Members bounds) plus a 3 m clearance. */
export const TOWER_KEEP = { x0: -29, x1: 26, z0: -40, z1: 47 };
/** Basement ramp (CURV_Podium_Ramp) and the driveway from the north road down to it. */
export const RAMP = { x0: 8, x1: 16, z0: -57, z1: -20 };
/** East forecourt drop-off: a lay-by loop off the service road in front of the entrance. */
export const DROPOFF = { x0: 24, x1: 41, z0: -15, z1: 15 };

export const ROADS: Road[] = (data.roads as unknown as Omit<Road, 'walkLeft' | 'walkRight'>[]).map((r) => ({ ...r, walkLeft: true, walkRight: true }));
export const FOOTPRINTS: Footprint[] = data.buildings as unknown as Footprint[];
export const AREAS: Area[] = data.areas as unknown as Area[];
export const NODES: Node[] = (data.nodes as unknown as { id: number; x: number; z: number; degree: number }[]).map((n) => ({ ...n, roads: [], radius: 0, head: 0 }));

ROADS.forEach((r, i) => { for (const n of r.nodes) if (n >= 0 && !NODES[n].roads.includes(i)) NODES[n].roads.push(i); });
/** Dead ends beyond this radius are the edge of the OSM extract, not real dead ends. */
export const DEAD_END_R = 1150;
/** Junction radius: how far each road is trimmed back from a junction so a pad can join them. */
for (const n of NODES) {
  const surf = n.roads.map((i) => ROADS[i]).filter(isSurfaced);
  n.radius = n.degree >= 3 && surf.length >= 2 ? Math.max(...surf.map((r) => r.width / 2)) + 2.5 : 0;
  // Dead end inside the extract: a turning head (derived, not mapped). Radius 6 m fits a car's
  // ~11 m kerb-to-kerb turning circle; never narrower than the road itself.
  if (n.degree === 1 && surf.length === 1 && Math.hypot(n.x, n.z) < DEAD_END_R) n.head = Math.max(surf[0].width / 2, surf[0].drivable ? 6 : 0);
}

export function isSurfaced(r: Road) { return r.cls !== 'footway' && r.cls !== 'track'; }
export function isJunction(n: Node) { return n.radius > 0; }

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

export function polylineLength(p: Vec2[]) { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; }

/** Cut `d0` metres off the start and `d1` off the end of a polyline. */
export function trimPolyline(p: Vec2[], d0: number, d1: number): Vec2[] {
  const L = polylineLength(p);
  if (d0 + d1 >= L - 0.5) return [];
  return slicePolyline(p, d0, L - d1);
}
export function slicePolyline(p: Vec2[], s0: number, s1: number): Vec2[] {
  const out: Vec2[] = [];
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t0 = acc, t1 = acc + l;
    if (t1 >= s0 && t0 <= s1 && l > 1e-6) {
      const u0 = Math.max(0, (s0 - t0) / l), u1 = Math.min(1, (s1 - t0) / l);
      const pa: Vec2 = [a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0];
      const pb: Vec2 = [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1];
      if (!out.length || Math.hypot(out[out.length - 1][0] - pa[0], out[out.length - 1][1] - pa[1]) > 1e-4) out.push(pa);
      out.push(pb);
    }
    acc = t1;
  }
  return out;
}

/** Per-vertex left normals (mitred, clamped) for offsetting a polyline. Left of travel = +normal. */
export function polylineNormals(p: Vec2[]): Vec2[] {
  const n: Vec2[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    // left of travel in a +x east / +z south frame, viewed from above, is (tz, -tx)
    let nx = tz, nz = -tx;
    if (i > 0 && i < p.length - 1) {
      const d0x = p[i][0] - p[i - 1][0], d0z = p[i][1] - p[i - 1][1], l0 = Math.hypot(d0x, d0z) || 1;
      const sx = d0z / l0, sz = -d0x / l0;
      const cos = nx * sx + nz * sz;
      const k = 1 / Math.max(0.5, cos);
      nx *= k; nz *= k;
    }
    n.push([nx, nz]);
  }
  return n;
}
export function offsetPolyline(p: Vec2[], d: number, normals = polylineNormals(p)): Vec2[] {
  return p.map((q, i) => [q[0] + normals[i][0] * d, q[1] + normals[i][1] * d]);
}

export function pointInPolygon(x: number, z: number, poly: Vec2[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px: number, pz: number, a: Vec2, b: Vec2) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}

/** Minimum-area oriented rectangle of a footprint (rotating calipers over hull edges). */
export function orientedRect(pts: Vec2[]): { cx: number; cz: number; w: number; d: number; ry: number } {
  const h = convexHull(pts);
  let best = { area: Infinity, cx: 0, cz: 0, w: 1, d: 1, ry: 0 };
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(-ang), s = Math.sin(-ang);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of h) { const u = p[0] * c - p[1] * s, v = p[0] * s + p[1] * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v); }
    const area = (x1 - x0) * (z1 - z0);
    if (area < best.area) {
      const mu = (x0 + x1) / 2, mv = (z0 + z1) / 2;
      const ci = Math.cos(ang), si = Math.sin(ang);
      // Three.js rotation.y = +theta turns +x toward -z, so a local x axis at atan2(dz,dx) needs ry = -ang
      best = { area, cx: mu * ci - mv * si, cz: mu * si + mv * ci, w: x1 - x0, d: z1 - z0, ry: -ang };
    }
  }
  return best;
}
export function convexHull(pts: Vec2[]): Vec2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Vec2[] = [], up: Vec2[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---------------------------------------------------------------------------
// Segment index (for exact distance queries)
// ---------------------------------------------------------------------------

const CELL = 32;
const segIndex = new Map<number, { r: number; a: Vec2; b: Vec2 }[]>();
const ck = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
ROADS.forEach((r, ri) => {
  for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], b = r.pts[i];
    const i0 = Math.floor(Math.min(a[0], b[0]) / CELL), i1 = Math.floor(Math.max(a[0], b[0]) / CELL);
    const j0 = Math.floor(Math.min(a[1], b[1]) / CELL), j1 = Math.floor(Math.max(a[1], b[1]) / CELL);
    for (let x = i0; x <= i1; x++) for (let z = j0; z <= j1; z++) {
      const k = ck(x, z); let l = segIndex.get(k); if (!l) segIndex.set(k, (l = [])); l.push({ r: ri, a, b });
    }
  }
});

/** Distance from a point to the nearest road centreline within `reach`, with that road. */
export function nearestRoad(x: number, z: number, reach = 40, filter?: (r: Road) => boolean): { d: number; road: Road | null; edge: number } {
  let best = Infinity, road: Road | null = null;
  const n = Math.ceil(reach / CELL);
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
  for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
    const l = segIndex.get(ck(i, j)); if (!l) continue;
    for (const s of l) {
      const r = ROADS[s.r];
      if (filter && !filter(r)) continue;
      const d = segDist(x, z, s.a, s.b);
      if (d < best) { best = d; road = r; }
    }
  }
  return { d: best, road, edge: road ? best - road.width / 2 : Infinity };
}
/** Signed distance to the nearest carriageway edge (negative = on the carriageway). */
export function carriagewayClearance(x: number, z: number, reach = 40) {
  let best = Infinity;
  const n = Math.ceil(reach / CELL);
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
  for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
    const l = segIndex.get(ck(i, j)); if (!l) continue;
    for (const s of l) {
      const r = ROADS[s.r];
      if (!isSurfaced(r)) continue;
      best = Math.min(best, segDist(x, z, s.a, s.b) - r.width / 2);
    }
  }
  for (const nd of NODES) if (nd.radius > 0 && Math.abs(nd.x - x) < reach && Math.abs(nd.z - z) < reach) best = Math.min(best, Math.hypot(nd.x - x, nd.z - z) - nd.radius);
  for (const nd of NODES) if (nd.head > 0 && Math.abs(nd.x - x) < reach && Math.abs(nd.z - z) < reach) best = Math.min(best, Math.hypot(nd.x - x, nd.z - z) - nd.head);
  return best;
}

// Sidewalk suppression: a oneway carriageway with a parallel twin within 32 m on one side has a
// median there, not a footpath (GIFT City Road, the boulevards).
for (const r of ROADS) {
  if (!r.oneway || !isSurfaced(r)) continue;
  const nr = polylineNormals(r.pts);
  for (const side of [1, -1]) {
    let hits = 0, probes = 0;
    for (let i = 0; i < r.pts.length; i++) {
      probes++;
      for (const off of [10, 18, 26]) {
        const px = r.pts[i][0] + nr[i][0] * side * (r.width / 2 + off), pz = r.pts[i][1] + nr[i][1] * side * (r.width / 2 + off);
        const q = nearestRoad(px, pz, 12, (o) => o !== r && o.oneway && isSurfaced(o));
        if (q.road && q.edge < 3) { hits++; break; }
      }
    }
    if (probes && hits / probes > 0.5) { if (side > 0) r.walkLeft = false; else r.walkRight = false; }
  }
}

// ---------------------------------------------------------------------------
// Occupancy raster
// ---------------------------------------------------------------------------

export const OCC = {
  CARRIAGEWAY: 1, WALK: 2, BUILDING: 4, PLOT: 8, JUNCTION: 16, WATER: 32, CONSTRUCTION: 64, GREEN: 128,
} as const;
const RES = 2, EXT = 1300, N = (EXT * 2) / RES;
export const RASTER = { res: RES, ext: EXT, n: N, cells: new Uint8Array(N * N) };
const cellOf = (x: number, z: number) => {
  const i = Math.floor((x + EXT) / RES), j = Math.floor((z + EXT) / RES);
  return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
};
export function occAt(x: number, z: number) { const c = cellOf(x, z); return c < 0 ? 0 : RASTER.cells[c]; }
/** True if any of `mask` bits are set within `pad` metres of (x, z). */
export function occNear(x: number, z: number, pad: number, mask: number) {
  if (pad <= 0) return (occAt(x, z) & mask) !== 0;
  for (let dz = -pad; dz <= pad; dz += RES) for (let dx = -pad; dx <= pad; dx += RES) if ((occAt(x + dx, z + dz) & mask) !== 0) return true;
  return (occAt(x + pad, z + pad) & mask) !== 0;
}
function stampSegment(a: Vec2, b: Vec2, half: number, bit: number) {
  const x0 = Math.min(a[0], b[0]) - half, x1 = Math.max(a[0], b[0]) + half;
  const z0 = Math.min(a[1], b[1]) - half, z1 = Math.max(a[1], b[1]) + half;
  for (let z = Math.floor(z0 / RES) * RES; z <= z1; z += RES) for (let x = Math.floor(x0 / RES) * RES; x <= x1; x += RES) {
    if (segDist(x + RES / 2, z + RES / 2, a, b) <= half) { const c = cellOf(x + RES / 2, z + RES / 2); if (c >= 0) RASTER.cells[c] |= bit; }
  }
}
/**
 * Even-odd polygon fill by scanline: one pass over the edges per row, then spans, instead of an
 * O(vertices) point-in-polygon test for every cell in the bounding box. Large OSM areas (water,
 * construction, green) made the per-cell version the single biggest cost of start-up (about 3.4 s).
 * Crossings use the same expression as `pointInPolygon`, so the raster is bit-identical.
 */
function stampPolygon(poly: Vec2[], bit: number) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const xs = Math.floor(x0 / RES) * RES;
  const cross: number[] = [];
  for (let z = Math.floor(z0 / RES) * RES; z <= z1; z += RES) {
    const cz = z + RES / 2;
    cross.length = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if ((zi > cz) !== (zj > cz)) cross.push(((xj - xi) * (cz - zi)) / (zj - zi) + xi);
    }
    cross.sort((p, q) => p - q);
    // a cell centre is inside when an odd number of crossings lie strictly to its right
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const ca = cross[k], cb = cross[k + 1];
      let x = xs + Math.max(0, Math.ceil((ca - RES / 2 - xs) / RES)) * RES;
      while (x > xs && x - RES + RES / 2 >= ca) x -= RES;
      while (x + RES / 2 < ca) x += RES;
      for (; x <= x1 && x + RES / 2 < cb; x += RES) {
        const c = cellOf(x + RES / 2, cz);
        if (c >= 0) RASTER.cells[c] |= bit;
      }
    }
  }
}
for (const r of ROADS) {
  if (!isSurfaced(r)) continue;
  for (let i = 1; i < r.pts.length; i++) {
    stampSegment(r.pts[i - 1], r.pts[i], r.width / 2, OCC.CARRIAGEWAY);
    if (r.sidewalk > 0) stampSegment(r.pts[i - 1], r.pts[i], r.width / 2 + r.sidewalk + 0.5, OCC.WALK);
  }
}
for (const n of NODES) if (n.radius > 0) stampSegment([n.x, n.z], [n.x, n.z], n.radius + 6, OCC.JUNCTION);
for (const n of NODES) if (n.head > 0) stampSegment([n.x, n.z], [n.x, n.z], n.head, OCC.CARRIAGEWAY);
for (const a of AREAS) {
  if (a.kind === 'water') stampPolygon(a.pts, OCC.WATER);
  else if (a.kind === 'construction') stampPolygon(a.pts, OCC.CONSTRUCTION);
  else if (a.kind === 'grass' || a.kind === 'park' || a.kind === 'pitch') stampPolygon(a.pts, OCC.GREEN);
}
for (const b of FOOTPRINTS) stampPolygon(b.pts, OCC.BUILDING);
for (let z = PLOT.northZ; z <= PLOT.southZ; z += RES) for (let x = -PLOT.westR; x <= PLOT.eastX; x += RES) if (PLOT.contains(x, z)) { const c = cellOf(x, z); if (c >= 0) RASTER.cells[c] |= OCC.PLOT; }

/**
 * Sub-runs of a sidewalk line (offset `off` from road `r`, polyline `p`) that do not land on any
 * other carriageway. Twin carriageways closer than a sidewalk width get no footpath between them.
 */
export function walkRuns(r: Road, p: Vec2[], off: number, halfWidth: number): Vec2[][] {
  const line = offsetPolyline(p, off);
  const ok = line.map(([x, z]) => {
    const q = nearestRoad(x, z, 30, (o) => o !== r && isSurfaced(o) && !o.construction);
    return !(q.road && q.edge < halfWidth + 0.3);
  });
  const runs: Vec2[][] = [];
  let cur: Vec2[] = [];
  p.forEach((q, i) => { if (ok[i]) cur.push(q); else { if (cur.length >= 2) runs.push(cur); cur = []; } });
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

/** Generic placement test used by every scatter: free of roads, walks, junction boxes, buildings, plot and water. */
export function isFreeGround(x: number, z: number, pad: number, extraMask = 0) {
  return !occNear(x, z, pad, OCC.CARRIAGEWAY | OCC.WALK | OCC.JUNCTION | OCC.BUILDING | OCC.PLOT | OCC.WATER | extraMask);
}

export const STATS = {
  roads: ROADS.length,
  junctions: NODES.filter(isJunction).length,
  buildings: FOOTPRINTS.length,
  areas: AREAS.length,
  roadKm: Math.round(ROADS.filter(isSurfaced).reduce((s, r) => s + polylineLength(r.pts), 0)) / 1000,
};
