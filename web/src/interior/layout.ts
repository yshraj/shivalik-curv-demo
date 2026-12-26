/**
 * Deterministic plan for one floor: plate outline, core, atrium, two meeting rooms with a sliding-free
 * hinged door, desk bench pods, sofas, planters, a reception counter and ceiling light positions.
 * The same level always gives the same plan. Furniture sizes are ESTIMATED typical office sizes.
 */
import type { InteriorLib } from './lib';
import { Collider, mulberry32, rectSegs, segsIntersect, segsOfPoly, type Pt, type Seg } from './walk';

export interface Box { cx: number; cz: number; hx: number; hz: number; yaw: 0 | 1 }
export interface Room { box: Box; door: { hingeX: number; hingeZ: number; width: number; leaf: Seg; wallZ: number } }
export interface Layout {
  level: number;
  outline: Pt[];
  atrium: Pt[] | null;
  core: Pt[][];
  col: Collider;
  rooms: Room[];
  table: Box | null;
  deskClusters: Box[];   // footprints; desk and chair are drawn inside
  sofas: Box[];
  planters: Box[];
  counter: Box | null;
  lights: Pt[];
  spawn: Pt;
  lookAt: Pt;
}

/** Bench pod footprint in plan (ESTIMATED): four 1.55 m desks back to back with their chairs. */
const DESK_HX = 1.65, DESK_HZ = 1.55;
const POD_STEP_X = 4.1, POD_STEP_Z = 4.0, MAX_PODS = 22;
const SOFA_HX = 0.95, SOFA_HZ = 0.45;
const PLANTER_H = 0.32; // half size of a planter footprint (ESTIMATED)
const ROOM_HX = 2.7, ROOM_HZ = 1.8;
const DOOR_W = 0.9;
const WALL_CLEAR = 0.9;

export function buildLayout(level: number, lib: InteriorLib): Layout {
  const outline = lib.outlineAt(level);
  const atrium = lib.hasAtrium(level) ? lib.atriumPoly(6) : null;
  const core = lib.corePolys();
  const segs: Seg[] = segsOfPoly(outline);
  for (const t of core) segs.push(...segsOfPoly(t));
  if (atrium) segs.push(...segsOfPoly(atrium)); // balustrade edge around the void
  const col = new Collider(outline, atrium ? [atrium] : [], segs);
  const rnd = mulberry32(level * 7919 + 17);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of outline) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const sample = (): Pt => ({ x: minX + rnd() * (maxX - minX), z: minZ + rnd() * (maxZ - minZ) });

  /** Rectangle is clear when every corner and the centre keep `clear` from walls and no wall crosses it. */
  const rectClear = (cx: number, cz: number, hx: number, hz: number, clear: number): boolean => {
    const corners: Pt[] = [{ x: cx - hx, z: cz - hz }, { x: cx + hx, z: cz - hz }, { x: cx + hx, z: cz + hz }, { x: cx - hx, z: cz + hz }];
    for (const c of corners) if (!col.free(c.x, c.z, clear)) return false;
    if (!col.free(cx, cz, clear)) return false;
    const edges = rectSegs(cx, cz, hx, hz);
    for (const s of col.segs) {
      if (!s.on) continue;
      for (const e of edges) if (segsIntersect(s, e)) return false;
      if (Math.abs(s.ax - cx) < hx && Math.abs(s.az - cz) < hz) return false;
    }
    return true;
  };
  const addBox = (b: Box) => { col.segs.push(...rectSegs(b.cx, b.cz, b.hx, b.hz)); };
  const place = (hx: number, hz: number, clear: number, tries: number, yaw?: 0 | 1): Box | null => {
    for (let i = 0; i < tries; i++) {
      const p = sample();
      const y: 0 | 1 = yaw ?? (rnd() < 0.5 ? 0 : 1);
      const bx = y === 0 ? hx : hz, bz = y === 0 ? hz : hx;
      if (rectClear(p.x, p.z, bx, bz, clear)) return { cx: p.x, cz: p.z, hx: bx, hz: bz, yaw: y };
    }
    return null;
  };

  // Two meeting rooms: glass partitions, a hinged door in the south wall (min z).
  const rooms: Room[] = [];
  for (let r = 0; r < 2; r++) {
    const box = place(ROOM_HX, ROOM_HZ, WALL_CLEAR + 0.6, 400, 0);
    if (!box) continue;
    const { cx, cz, hx, hz } = box;
    const x0 = cx - DOOR_W / 2, x1 = cx + DOOR_W / 2, zS = cz - hz;
    // south wall in two pieces around the door gap; west, north and east are full walls
    const seg = (ax: number, az: number, bx: number, bz: number): Seg => ({ ax, az, bx, bz, on: true });
    col.segs.push(
      seg(cx - hx, zS, x0, zS), seg(x1, zS, cx + hx, zS),
      seg(cx + hx, zS, cx + hx, cz + hz), seg(cx + hx, cz + hz, cx - hx, cz + hz), seg(cx - hx, cz + hz, cx - hx, zS),
    );
    const leaf: Seg = { ax: x0, az: zS, bx: x1, bz: zS, on: true };
    col.segs.push(leaf);
    rooms.push({ box, door: { hingeX: x0, hingeZ: zS, width: DOOR_W, leaf, wallZ: zS } });
  }
  // meeting table inside the first room, with a collidable top
  const table = rooms[0] ? { cx: rooms[0].box.cx, cz: rooms[0].box.cz + 0.2, hx: 1.2, hz: 0.55, yaw: 0 as const } : null;
  if (table) addBox(table);

  // Pods stand on a fixed grid, so the rows line up as they do in a real office. Of a few grid origins,
  // the one that fits the most pods is used.
  let pods: Box[] = [];
  for (let oz = 0; oz < 4; oz++) for (let ox = 0; ox < 4; ox++) {
    const fit: Box[] = [];
    for (let z = minZ + DESK_HZ + 0.6 + (oz * POD_STEP_Z) / 4; z < maxZ && fit.length < MAX_PODS; z += POD_STEP_Z) {
      for (let x = minX + DESK_HX + 0.6 + (ox * POD_STEP_X) / 4; x < maxX && fit.length < MAX_PODS; x += POD_STEP_X) {
        if (rectClear(x, z, DESK_HX, DESK_HZ, 0.6)) fit.push({ cx: x, cz: z, hx: DESK_HX, hz: DESK_HZ, yaw: 0 });
      }
    }
    if (fit.length > pods.length) pods = fit;
  }
  const deskClusters = pods;
  for (const b of deskClusters) addBox(b);
  const sofas: Box[] = [];
  for (let i = 0; i < 2; i++) {
    const b = place(SOFA_HX, SOFA_HZ, 1.0, 80);
    if (b) { sofas.push(b); addBox(b); }
  }
  const planters: Box[] = [];
  for (let i = 0; i < 6; i++) {
    const b = place(PLANTER_H, PLANTER_H, 0.7, 80, 0);
    if (b) { planters.push(b); addBox(b); }
  }
  const counter = place(1.7, 0.4, 1.2, 200);
  if (counter) addBox(counter);

  // ceiling light positions on a 2.8 m lattice, clear of walls and the atrium
  const lights: Pt[] = [];
  for (let x = minX + 1.4; x < maxX; x += 2.8) {
    for (let z = minZ + 1.4; z < maxZ; z += 2.8) {
      if (col.free(x, z, 1.1)) lights.push({ x, z });
    }
  }

  // spawn: the free point farthest from any wall, so the first view is clear
  let spawn: Pt = { x: 0, z: 0 }, best = -1;
  for (let x = minX + 0.5; x < maxX; x += 0.5) {
    for (let z = minZ + 0.5; z < maxZ; z += 0.5) {
      if (!col.free(x, z, 0.4)) continue;
      const c = Math.min(col.clearance(x, z, 6), 6) - 0.002 * Math.hypot(x, z);
      if (c > best) { best = c; spawn = { x, z }; }
    }
  }
  // face the longest clear view: core walls block a sight line, desks and the low atrium rail do not
  const walls = core.flatMap((t) => segsOfPoly(t));
  const plate = segsOfPoly(outline);
  let lookAt: Pt = outline[0], far = -1;
  for (let k = 0; k < 72; k++) {
    const dx = Math.cos((k * Math.PI) / 36), dz = Math.sin((k * Math.PI) / 36);
    let d = 1;
    for (; d < 60; d += 0.5) {
      const ray: Seg = { ax: spawn.x, az: spawn.z, bx: spawn.x + dx * d, bz: spawn.z + dz * d, on: true };
      if (walls.some((w) => segsIntersect(ray, w)) || plate.some((w) => segsIntersect(ray, w))) break;
    }
    if (d > far) { far = d; lookAt = { x: spawn.x + dx * d, z: spawn.z + dz * d }; }
  }
  return { level, outline, atrium, core, col, rooms, table, deskClusters, sofas, planters, counter, lights, spawn, lookAt };
}
