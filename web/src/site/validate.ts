/**
 * Spatial validation of the built scene. Runs in the browser on the instances that were actually
 * placed (not on the inputs), so a placement bug anywhere shows up here.
 * Used by tests/spatial.spec.ts and exposed through `?debug=1` as __curvDebug.validate().
 */
import { NODES, OCC, PLOT, ROADS, TOWER_KEEP, carriagewayClearance, isSurfaced, nearestRoad, occAt, type Vec2 } from './network';
import type { PlacedBuilding } from '../buildings';

export interface Snapshot {
  buildings: PlacedBuilding[];
  trees: { x: number; z: number; s: number }[];
  lamps: { x: number; z: number; ry: number }[];
  cars: { x: number; z: number; h: number; len: number; lane: number; onConnector: boolean }[];
  parked: { x: number; z: number; ry: number }[];
}
export interface Lanes { lanes: { id: number; next: number[]; sink: boolean; source: boolean; len: number; pts: Vec2[] }[] }

/** Exact test against road centrelines and junction pads (the 2 m raster is too coarse for kerb-side objects). */
const onRoad = (x: number, z: number) => (occAt(x, z) & (OCC.CARRIAGEWAY | OCC.JUNCTION)) !== 0 && carriagewayClearance(x, z, 30) < 0;

/** Points on a 2 m grid inside a rotated rectangle, inset by `inset`. */
function rectSamples(b: { cx: number; cz: number; w: number; d: number; ry: number }, inset: number): Vec2[] {
  const out: Vec2[] = [];
  const c = Math.cos(-b.ry), s = Math.sin(-b.ry);
  for (let u = -b.w / 2 + inset; u <= b.w / 2 - inset; u += 2) for (let v = -b.d / 2 + inset; v <= b.d / 2 - inset; v += 2) {
    out.push([b.cx + u * c - v * s, b.cz + u * s + v * c]);
  }
  return out;
}
/** Oriented-box overlap (separating axis) for two cars, footprint 0.92 x width 1.82 of length. */
function carsOverlap(a: Snapshot['cars'][0], b: Snapshot['cars'][0]) {
  const box = (c: typeof a) => {
    const hl = c.len / 2 - 0.1, hw = 0.85;
    const ux = Math.cos(c.h), uz = Math.sin(c.h);
    return { cx: c.x, cz: c.z, ax: [[ux, uz], [-uz, ux]] as Vec2[], e: [hl, hw] };
  };
  const A = box(a), B = box(b);
  const dx = B.cx - A.cx, dz = B.cz - A.cz;
  for (const axis of [...A.ax, ...B.ax]) {
    const proj = (o: typeof A) => o.e[0] * Math.abs(o.ax[0][0] * axis[0] + o.ax[0][1] * axis[1]) + o.e[1] * Math.abs(o.ax[1][0] * axis[0] + o.ax[1][1] * axis[1]);
    if (Math.abs(dx * axis[0] + dz * axis[1]) > proj(A) + proj(B)) return false;
  }
  return true;
}

export function validate(s: Snapshot, graph?: Lanes) {
  const issues: { check: string; detail: string }[] = [];
  const count: Record<string, number> = {};
  const fail = (check: string, detail: string) => { count[check] = (count[check] ?? 0) + 1; if (issues.length < 200) issues.push({ check, detail }); };

  // ---- buildings vs roads, plot and each other ----
  for (const b of s.buildings) {
    const pts = rectSamples(b, 1);
    const hits = pts.filter(([x, z]) => onRoad(x, z)).length;
    if (hits) fail(b.source === 'osm' ? 'osm_building_on_carriageway' : 'infill_building_on_carriageway', `${b.id} ${b.name} ${hits}/${pts.length} cells`);
    if (pts.some(([x, z]) => PLOT.contains(x, z))) fail('building_in_tower_plot', b.id);
  }
  const infill = s.buildings.filter((b) => b.source === 'illustrative');
  for (const b of infill) for (const o of s.buildings) {
    if (o === b) continue;
    const ov = rectSamples(b, 0).filter(([x, z]) => { const c = Math.cos(o.ry), sn = Math.sin(o.ry); const u = (x - o.cx) * c - (z - o.cz) * sn, v = (x - o.cx) * sn + (z - o.cz) * c; return Math.abs(u) < o.w / 2 && Math.abs(v) < o.d / 2; }).length;
    if (ov) fail('infill_overlaps_building', `${b.id} x ${o.id}`);
  }
  // ---- trees ----
  for (const t of s.trees) {
    if (onRoad(t.x, t.z)) fail('tree_on_carriageway', `${t.x.toFixed(1)},${t.z.toFixed(1)}`);
    else if (nearestRoad(t.x, t.z, 20, isSurfaced).edge < 0.8) fail('tree_trunk_at_kerb', `${t.x.toFixed(1)},${t.z.toFixed(1)}`);
    if (occAt(t.x, t.z) & OCC.BUILDING) fail('tree_in_building', `${t.x.toFixed(1)},${t.z.toFixed(1)}`);
    if (t.x > TOWER_KEEP.x0 && t.x < TOWER_KEEP.x1 && t.z > TOWER_KEEP.z0 && t.z < TOWER_KEEP.z1) fail('tree_in_tower', `${t.x.toFixed(1)},${t.z.toFixed(1)}`);
    if (s.buildings.some((b) => { const c = Math.cos(b.ry), sn = Math.sin(b.ry); const u = (t.x - b.cx) * c - (t.z - b.cz) * sn, v = (t.x - b.cx) * sn + (t.z - b.cz) * c; return Math.abs(u) < b.w / 2 + 0.5 && Math.abs(v) < b.d / 2 + 0.5; })) fail('tree_in_building_mass', `${t.x.toFixed(1)},${t.z.toFixed(1)}`);
  }
  // ---- lamps and parked cars ----
  for (const l of s.lamps) {
    if (onRoad(l.x, l.z)) fail('lamp_on_carriageway', `${l.x.toFixed(1)},${l.z.toFixed(1)}`);
    if (occAt(l.x, l.z) & OCC.BUILDING) fail('lamp_in_building', `${l.x.toFixed(1)},${l.z.toFixed(1)}`);
  }
  for (const p of s.parked) if (onRoad(p.x, p.z) && !PLOT.contains(p.x, p.z)) fail('parked_car_on_carriageway', `${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  // ---- moving cars ----
  for (const c of s.cars) {
    if (!(occAt(c.x, c.z) & (OCC.CARRIAGEWAY | OCC.JUNCTION))) fail('car_off_road', `${c.x.toFixed(1)},${c.z.toFixed(1)} lane ${c.lane}${c.onConnector ? ' (connector)' : ''}`);
    if (occAt(c.x, c.z) & OCC.BUILDING) fail('car_in_building', `${c.x.toFixed(1)},${c.z.toFixed(1)}`);
    if (!Number.isFinite(c.x) || !Number.isFinite(c.z) || !Number.isFinite(c.h)) fail('car_invalid_pose', `lane ${c.lane}`);
  }
  for (let i = 0; i < s.cars.length; i++) for (let j = i + 1; j < s.cars.length; j++) {
    const a = s.cars[i], b = s.cars[j];
    if (Math.abs(a.x - b.x) > 6 || Math.abs(a.z - b.z) > 6) continue;
    if (carsOverlap(a, b)) fail('car_overlap', `${a.x.toFixed(1)},${a.z.toFixed(1)} lanes ${a.lane}/${b.lane}`);
  }
  // ---- tower plot is free of carriageway, the tower clear of every road ----
  for (let z = PLOT.northZ; z <= PLOT.southZ; z += 2) for (let x = -PLOT.westR; x <= PLOT.eastX; x += 2) {
    if (PLOT.contains(x, z, 1) && onRoad(x, z)) fail('carriageway_in_tower_plot', `${x},${z}`);
  }
  // ---- network ----
  let unjoined = 0;
  for (const r of ROADS) if (r.drivable) for (const n of [r.nodes[0], r.nodes[r.nodes.length - 1]]) if (n >= 0 && NODES[n].degree === 1 && Math.hypot(NODES[n].x, NODES[n].z) < 600) unjoined++;
  const metrics: Record<string, number> = { deadEndsWithin600m: unjoined };
  if (graph) {
    const L = graph.lanes;
    const stranded = L.filter((l) => !l.next.length && !l.sink).length;
    if (stranded) fail('lane_without_exit', `${stranded} lanes`);
    // reachability from the lane nearest the plot
    const start = L.reduce((b, l) => (Math.hypot(...l.pts[0]) < Math.hypot(...L[b].pts[0]) ? l.id : b), 0);
    const seen = new Set([start]); const q = [start];
    while (q.length) { const u = q.pop()!; for (const v of L[u].next) if (!seen.has(v)) { seen.add(v); q.push(v); } }
    metrics.lanes = L.length; metrics.reachableFromPlot = seen.size; metrics.reachableShare = Math.round((seen.size / L.length) * 1000) / 1000;
  }
  return { ok: Object.keys(count).filter((k) => !k.startsWith('osm_')).length === 0, count, metrics, issues, totals: { buildings: s.buildings.length, trees: s.trees.length, lamps: s.lamps.length, cars: s.cars.length, parked: s.parked.length } };
}
