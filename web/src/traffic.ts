import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, RGBADepthPacking, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './ground';
import { fx } from './fx';
import { NODES, OCC, ROADS, occAt, offsetPolyline, polylineNormals, trimPolyline, type Road, type Vec2 } from './site/network';

/**
 * Lane-based traffic on the real OSM network.
 *
 * Graph: every drivable road is cut at junction nodes into pieces; each piece yields one
 * directed lane per direction (oneways: one lane per tagged lane). India drives on the left, so a
 * lane sits on the left of its direction of travel. At a junction a car follows a short
 * quadratic connector from the end of its lane to the start of the next one.
 *
 * Motion: Intelligent Driver Model (Treiber 2000) for acceleration toward a desired speed while
 * keeping a time headway to the leader, so cars never overlap, accelerate and brake smoothly and
 * queue at junctions. The leader search crosses into the next lane and connector.
 *
 * Junctions: a car may only enter a connector when the node is free or every car already in it
 * came from the same lane (a platoon). That reservation removes all junction collisions.
 *
 * Network edge: lanes that leave the simulated radius are sinks; lanes that enter it are sources.
 * A car reaching a sink is recycled to a free source, off-screen (the simulation radius is chosen
 * so sinks are beyond the fog distance of every camera key), so nothing pops in view.
 * Everything is seeded, so two runs with the same inputs produce the same traffic.
 */

const nonIdx = (g: BufferGeometry) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
function paint(g: BufferGeometry, fn: (nx: number, ny: number, nz: number, y: number) => [number, number, number]) {
  const g2 = nonIdx(g);
  g2.computeVertexNormals();
  const p = g2.attributes.position, n = g2.attributes.normal;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(n.getX(i), n.getY(i), n.getZ(i), p.getY(i));
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  g2.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g2;
}
const lin = (hex: string) => { const c = new Color(hex); return [c.r, c.g, c.b] as [number, number, number]; };

/** Unit car, 4.4 m long, nose at +x. Per-instance scale makes hatchbacks, sedans and SUVs. */
function carGeometry() {
  const body = new BoxGeometry(4.4, 0.62, 1.82, 1, 1, 1).translate(0, 0.62, 0);
  const bp = body.attributes.position;
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), y = bp.getY(i); if (y > 0.7) bp.setX(i, x * 0.92); }
  const cab = new BoxGeometry(2.35, 0.56, 1.62).translate(-0.18, 1.2, 0);
  const cp = cab.attributes.position;
  for (let i = 0; i < cp.count; i++) if (cp.getY(i) > 1.3) { cp.setX(i, cp.getX(i) * 0.7 + 0.06); cp.setZ(i, cp.getZ(i) * 0.84); }
  const glass = lin('#101820'), white: [number, number, number] = [1, 1, 1];
  const parts: BufferGeometry[] = [paint(body, () => white), paint(cab, (_nx, ny) => (ny > 0.6 ? white : glass))];
  const wheel = lin('#15161a');
  for (const [x, z] of [[1.38, 0.86], [1.38, -0.86], [-1.36, 0.86], [-1.36, -0.86]]) {
    parts.push(paint(new CylinderGeometry(0.34, 0.34, 0.24, 10).rotateX(Math.PI / 2).translate(x, 0.34, z), () => wheel));
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}
function lightsGeometry() {
  const parts: BufferGeometry[] = [];
  const head = lin('#fff2d8'), tail = lin('#ff2a16');
  for (const z of [0.62, -0.62]) {
    parts.push(paint(new BoxGeometry(0.1, 0.13, 0.34).translate(2.18, 0.72, z), () => head));
    parts.push(paint(new BoxGeometry(0.1, 0.13, 0.34).translate(-2.18, 0.76, z), () => tail));
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}
/** Headlight throw on the road ahead (night only): a soft additive quad, not a light. */
function beamGeometry() {
  const g = new PlaneGeometry(9, 2.6).rotateX(-Math.PI / 2).translate(7.2, 0.09, 0);
  const uv = g.attributes.uv;
  const col = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) { const f = (1 - uv.getX(i)) * 0.9; col[i * 3] = f; col[i * 3 + 1] = f * 0.92; col[i * 3 + 2] = f * 0.78; }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}


// ---------------------------------------------------------------------------
// V8 fleet: one merged geometry, one draw call per mesh, many vehicle types.
//
// Every vehicle shares the same 154-triangle body mesh (hull and greenhouse are unit boxes, four wheels,
// a flat contact patch). Per instance, four vec4 attributes give the real dimensions in metres, and
// the vertex shader morphs the unit parts into the chosen type: hatchback, sedan, SUV, bus, auto
// rickshaw, two-wheeler or small truck. Wheel count comes from track widths (a zero track hides the
// right-hand wheel, so a motorcycle keeps one wheel per axle). The shadow pass uses the same morph,
// so a bus casts a bus-shaped shadow. Triangle cost is the same for every type, so the phone budget
// depends only on the number of vehicles.
// ---------------------------------------------------------------------------

interface Kind {
  w: number; L: [number, number]; W: number; wb: number; hb: number; ht: number;
  /** greenhouse fore-aft extent as fractions of length, its top height (m) and width (fraction of W) */
  cab: [number, number]; cabH: number; cw: number;
  /** glass sides (1) or body-paint sides (0) on the greenhouse */
  glass: number; wr: number;
  /** track half-widths as multiples of W/2 (0 = single wheel on that axle) */
  ft: number; rt: number;
  /** desired-speed multiplier */
  vmul: number; paint: string[];
  /** roof taper (0 = square-cut bus and truck boxes, 1 = sloped car greenhouse) */
  taper: number;
}
const CAR_PAINT = ['#f4f4f1', '#f4f4f1', '#f4f4f1', '#dcdde0', '#a7abb1', '#5b6068', '#1d2025', '#7a1f23', '#23447f', '#b9a98a', '#3c5b4c', '#c96b2c', '#7a6b52', '#2d3a4a'];
/** Vehicle mix by share of spawns. Real proportions for Gujarat city traffic: two-wheelers and
 *  autos dominate, then hatchbacks and sedans, with buses and trucks rare. */
const KINDS: Kind[] = [
  { w: 0.24, L: [3.5, 3.8], W: 1.62, wb: 2.4, hb: 0.22, ht: 0.8, cab: [-0.46, 0.2], cabH: 1.45, cw: 0.86, glass: 1, wr: 0.31, ft: 0.9, rt: 0.9, vmul: 1.0, paint: CAR_PAINT, taper: 1 },
  { w: 0.18, L: [4.4, 4.6], W: 1.72, wb: 2.6, hb: 0.24, ht: 0.84, cab: [-0.34, 0.18], cabH: 1.46, cw: 0.86, glass: 1, wr: 0.32, ft: 0.9, rt: 0.9, vmul: 1.0, paint: CAR_PAINT, taper: 1 },
  { w: 0.1, L: [4.5, 4.75], W: 1.86, wb: 2.7, hb: 0.28, ht: 0.92, cab: [-0.46, 0.2], cabH: 1.8, cw: 0.9, glass: 1, wr: 0.36, ft: 0.9, rt: 0.9, vmul: 0.98, paint: CAR_PAINT, taper: 1 },
  { w: 0.14, L: [2.6, 2.8], W: 1.35, wb: 1.6, hb: 0.3, ht: 0.72, cab: [-0.4, 0.15], cabH: 1.85, cw: 0.82, glass: 1, wr: 0.28, ft: 0, rt: 0.95, vmul: 0.82, paint: ['#f2c530', '#f2c530', '#f2c530', '#3f9a57', '#f1f1ee'], taper: 1 },
  { w: 0.26, L: [1.85, 2.05], W: 0.36, wb: 1.3, hb: 0.3, ht: 0.62, cab: [-0.25, 0.08], cabH: 1.35, cw: 0.8, glass: 0, wr: 0.31, ft: 0, rt: 0, vmul: 1.05, paint: ['#1d1f23', '#8f1d1d', '#2a3e6e', '#c9c9c4', '#e6e0cf', '#c85a1f', '#3b6b3a', '#f1f1ee'], taper: 1 },
  { w: 0.03, L: [11, 12], W: 2.5, wb: 5.6, hb: 0.32, ht: 1.5, cab: [-0.47, 0.46], cabH: 3.2, cw: 0.96, glass: 1, wr: 0.5, ft: 0.9, rt: 0.9, vmul: 0.8, paint: ['#e8482a', '#e8482a', '#f2f2ef', '#2a6fb0'], taper: 0 },
  { w: 0.05, L: [5.2, 5.8], W: 2.0, wb: 3.4, hb: 0.36, ht: 1.15, cab: [-0.5, 0.42], cabH: 2.55, cw: 0.96, glass: 0, wr: 0.45, ft: 0.9, rt: 0.9, vmul: 0.8, paint: ['#f1f1ee', '#2e5ea8', '#e0e0dc', '#c46f2b'], taper: 0 },
];
const FLEET_SHADER_DECL = /* glsl */`
attribute float aPart; attribute vec2 aW;
attribute vec4 aDim; attribute vec4 aCab; attribute vec4 aAx; attribute vec4 aTr;
vec3 curvFleet(vec3 p) {
  // aPart: 0 hull, 1 greenhouse, 2 wheel (aW = axle, side), 3 contact patch
  if (aPart < 0.5) return vec3(p.x * aDim.x, mix(aDim.z, aDim.w, p.y + 0.5), p.z * aDim.y);
  if (aPart < 1.5) {
    // the roof is 12 % shorter at each end and 14 % narrower than the base: windscreen and rear slopes
    float tp = step(0.0, p.y) * aTr.w;
    float ins = tp * 0.12 * (aCab.y - aCab.x);
    return vec3(mix(aCab.x + ins, aCab.y - ins, p.x + 0.5), mix(aDim.w - 0.02, aCab.z, p.y + 0.5), p.z * aCab.w * (1.0 - 0.14 * tp));
  }
  if (aPart < 2.5) {
    float ax = aW.x > 0.5 ? aAx.x : aAx.y;
    float tr = aW.x > 0.5 ? aTr.x : aTr.y;
    float s = aAx.z / 0.34;
    if (aW.y > 0.0 && tr < 0.01) s = 0.0;
    return vec3(ax, aAx.z, aW.y * tr) + p * s;
  }
  return vec3(p.x * aDim.x * 0.92, 0.0, p.z * aDim.y * 0.92);
}
vec3 curvLamp(vec3 p) { return vec3(p.x * aDim.x / 4.4, p.y + aDim.w - 0.93, p.z * aDim.y / 1.82); }
vec3 curvBeam(vec3 p) { return vec3(p.x + aDim.x * 0.5 - 2.2, p.y, p.z); }
`;
/** Fleet lights: four flat quads on the body ends (8 triangles against 48 for the V7 boxes). */
function fleetLightsGeometry() {
  const parts: BufferGeometry[] = [];
  // tail colour is dimmed so the night multiplier (up to ~3x) stays red rather than clipping to amber
  const head: [number, number, number] = lin('#fff2d8'), tail: [number, number, number] = [0.3, 0.0, 0.0];
  for (const z of [0.62, -0.62]) {
    parts.push(paint(new PlaneGeometry(0.2, 0.14).rotateY(Math.PI / 2).translate(2.23, 0.72, z), () => head));
    parts.push(paint(new PlaneGeometry(0.2, 0.14).rotateY(-Math.PI / 2).translate(-2.23, 0.76, z), () => tail));
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}
function fleetGeometry(): BufferGeometry {
  const tag = (g: BufferGeometry, part: number, axle = 0, side = 0) => {
    const n = g.attributes.position.count;
    g.setAttribute('aPart', new Float32BufferAttribute(new Float32Array(n).fill(part), 1));
    const w = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { w[2 * i] = axle; w[2 * i + 1] = side; }
    g.setAttribute('aW', new Float32BufferAttribute(w, 2));
    return g;
  };
  const white: [number, number, number] = [1, 1, 1], glass = lin('#2a3846'), wheel = lin('#15161a'), dark = lin('#0b0c0e');
  const parts: BufferGeometry[] = [
    tag(paint(new BoxGeometry(1, 1, 1), () => white), 0),
    tag(paint(new BoxGeometry(1, 1, 1), (_nx, ny) => (ny > 0.6 ? white : glass)), 1),
  ];
  // wheels: radius 0.34 about the origin; the shader places them (axle x, side track, radius)
  for (const [axle, side] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
    parts.push(tag(paint(new CylinderGeometry(0.34, 0.34, 0.24, 8).rotateX(Math.PI / 2), () => wheel), 2, axle, side));
  }
  parts.push(tag(paint(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), () => dark), 3));
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}
/** Per-instance vehicle parameters, four vec4 streams (see FLEET_SHADER_DECL). */
function fleetInstanceData(n: number, kinds: Uint8Array, L: Float32Array, W: Float32Array) {
  const dim = new Float32Array(n * 4), cab = new Float32Array(n * 4), ax = new Float32Array(n * 4), tr = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const k = KINDS[kinds[i]], len = L[i], w = W[i];
    dim.set([len, w, k.hb, k.ht], i * 4);
    cab.set([k.cab[0] * len, k.cab[1] * len, k.cabH, k.cw * w], i * 4);
    ax.set([k.wb / 2, -k.wb / 2, k.wr, 0], i * 4);
    tr.set([k.ft * w / 2, k.rt * w / 2, k.glass, k.taper], i * 4);
  }
  return { dim, cab, ax, tr };
}
/** Injects the morph into a built-in material: body and shadow use the full vehicle shape. */
function morphVertex(kind: 'body' | 'lamp' | 'beam') {
  return (shader: WebGLProgramParametersWithUniforms) => {
    const fn = kind === 'body' ? 'curvFleet(position)' : kind === 'lamp' ? 'curvLamp(position)' : 'curvBeam(position)';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${FLEET_SHADER_DECL}`);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = ${fn};`);
    if (kind === 'body') {
      // greenhouses without glass take the paint colour, so trucks and autos are not dark glass boxes
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
#ifdef USE_INSTANCING_COLOR
// greenhouse: painted roof and painted sides (no glass) take the paint; glass stays its own dark tint;
// wheels and the contact patch keep their own colour
if (aPart > 0.5 && aPart < 1.5) vColor.rgb = (aTr.z < 0.5 || color.r > 0.5) ? instanceColor.rgb : color.rgb;
if (aPart > 1.5) vColor.rgb = color.rgb;
#endif`);
    }
  };
}

// ---------------------------------------------------------------------------
// Lane graph
// ---------------------------------------------------------------------------

export interface Lane {
  id: number; road: Road; pts: Vec2[]; cum: number[]; len: number; speed: number;
  from: number; to: number; next: number[]; source: boolean; sink: boolean;
  /** position across a one-way road, 0 = leftmost, and the road's lane count */
  idx: number; count: number;
  /** front-bumper limit when the junction ahead is taken; past it the car is inside the junction box */
  stop: number; zone: number;
}
interface Connector { from: number; to: number; node: number; p0: Vec2; c: Vec2; p1: Vec2; len: number }

const SPEED: Record<string, number> = { trunk: 19.4, trunk_link: 13.9, tertiary: 13.9, tertiary_link: 11.1, residential: 8.3, service: 5.6 };

function cumulative(p: Vec2[]) { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return c; }

export function buildLaneGraph(radius: number) {
  const lanes: Lane[] = [];
  const inside = (x: number, z: number) => Math.hypot(x, z) < radius;
  for (const r of ROADS) {
    if (!r.drivable || r.construction || !(r.cls in SPEED)) continue;
    // split at every graph node with degree >= 3 so lanes meet at junctions
    let start = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const n = r.nodes[i];
      if (i < r.pts.length - 1 && !(n >= 0 && NODES[n].degree >= 3)) continue;
      const raw = r.pts.slice(start, i + 1);
      const a = r.nodes[start], b = r.nodes[i];
      start = i;
      if (raw.length < 2) continue;
      if (!raw.some(([x, z]) => inside(x, z))) continue;
      const ra = a >= 0 ? NODES[a].radius : 0, rb = b >= 0 ? NODES[b].radius : 0;
      const dirs: { pts: Vec2[]; from: number; to: number; off: number; idx: number; count: number }[] = [];
      const hw = r.width / 2;
      if (r.oneway) {
        const k = Math.max(1, r.lanes);
        for (let l = 0; l < k; l++) dirs.push({ pts: raw, from: a, to: b, off: hw - (l + 0.5) * (r.width / k), idx: l, count: k });
      } else {
        // single-track two-way roads (OSM lanes=1, 3.7 m): opposing cars pass with 2.2 m between
        // centres, each wheel line just at the edge, as they do in practice
        const off = Math.max(r.width / 4, 1.1);
        dirs.push({ pts: raw, from: a, to: b, off, idx: 0, count: 1 });
        dirs.push({ pts: [...raw].reverse(), from: b, to: a, off, idx: 0, count: 1 });
      }
      for (const d of dirs) {
        const t0 = d.from === a ? ra : rb, t1 = d.from === a ? rb : ra;
        const tr = trimPolyline(d.pts, t0, t1);
        if (tr.length < 2) continue;
        const pts = offsetPolyline(tr, d.off, polylineNormals(tr));
        const cum = cumulative(pts);
        const len = cum[cum.length - 1];
        if (len < 4) continue;
        lanes.push({ id: lanes.length, road: r, pts, cum, len, speed: SPEED[r.cls], from: d.from, to: d.to, next: [], source: false, sink: false, idx: d.idx, count: d.count, stop: len, zone: -1 });
      }
    }
  }
  // connectivity: lane A -> lane B when A ends at the node B starts from (no U-turn onto the reverse lane)
  const byFrom = new Map<number, number[]>();
  for (const l of lanes) if (l.from >= 0) { let a = byFrom.get(l.from); if (!a) byFrom.set(l.from, (a = [])); a.push(l.id); }
  const connectors = new Map<string, Connector>();
  // Junction clusters: pads closer than their radii plus 8 m (dual-carriageway crossings, staggered
  // T's) are one intersection for reservation, so two platoons cannot cross inside it at once.
  const cl = new Map<number, number>();
  const find = (a: number): number => { let r = a; while (cl.has(r) && cl.get(r) !== r) r = cl.get(r)!; return r; };
  const jn = NODES.filter((n) => n.radius > 0);
  for (const n of jn) cl.set(n.id, n.id);
  for (let i = 0; i < jn.length; i++) for (let j = i + 1; j < jn.length; j++) {
    const a = jn[i], b = jn[j];
    if (Math.hypot(a.x - b.x, a.z - b.z) < a.radius + b.radius + 8) { const ra = find(a.id), rb = find(b.id); if (ra !== rb) cl.set(rb, ra); }
  }
  const clusterOf = (n: number) => (cl.has(n) ? find(n) : n);
  const link = () => {
  connectors.clear();
  for (const l of lanes) l.next.length = 0;
  for (const l of lanes) {
    const outs = (l.to >= 0 ? byFrom.get(l.to) : undefined) ?? [];
    const end = l.pts[l.pts.length - 1], pre = l.pts[l.pts.length - 2];
    const h0 = Math.atan2(end[1] - pre[1], end[0] - pre[0]);
    const fwd: Vec2 = [Math.cos(h0), Math.sin(h0)];
    const cand = outs.map((o) => {
      const m = lanes[o];
      const s0 = m.pts[0], s1 = m.pts[1];
      const h1 = Math.atan2(s1[1] - s0[1], s1[0] - s0[0]);
      let dh = Math.abs(h1 - h0); dh = Math.min(dh, Math.PI * 2 - dh);
      return { o, s0, h1, uturn: (m.road === l.road && !l.road.oneway && m.to === l.from) || dh > 2.6 };
    });
    // U-turns only where nothing else continues (dead ends with a turning head)
    // A reversal is only driven where the map gives room for it: a dead end's turning head. An acute
    // hairpin at a junction (OSM roads meeting at < 30 deg) would put opposing cars on overlapping
    // pavement, so such a lane ends in a sink instead.
    const use = cand.some((c) => !c.uturn) ? cand.filter((c) => !c.uturn) : cand.filter(() => l.to >= 0 && NODES[l.to].head > 0);
    for (const { o, s0, h1, uturn } of use) {
      const node = NODES[l.to];
      let cx = node.x, cz = node.z;
      if (uturn) {
        // quadratic Bezier apex sits at half the control offset: keep it 1.5 m inside the turning head
        const head = NODES[l.to].head || l.road.width / 2;
        const off = 2 * Math.max(1, head - 1.5);
        cx = (end[0] + s0[0]) / 2 + fwd[0] * off; cz = (end[1] + s0[1]) / 2 + fwd[1] * off;
      } else {
        // control point: intersection of the two tangents
        const den = Math.cos(h0) * Math.sin(h1) - Math.sin(h0) * Math.cos(h1);
        if (Math.abs(den) > 0.05) {
          const t = ((s0[0] - end[0]) * Math.sin(h1) - (s0[1] - end[1]) * Math.cos(h1)) / den;
          if (t > 0 && t < 40) { cx = end[0] + Math.cos(h0) * t; cz = end[1] + Math.sin(h0) * t; }
          else { cx = (end[0] + s0[0]) / 2; cz = (end[1] + s0[1]) / 2; }
        } else { cx = (end[0] + s0[0]) / 2; cz = (end[1] + s0[1]) / 2; }
      }
      const conn: Connector = { from: l.id, to: o, node: clusterOf(l.to), p0: end, c: [cx, cz], p1: s0, len: 0 };
      let L = 0, px = end[0], pz = end[1];
      for (let k = 1; k <= 12; k++) { const q = bez(conn, k / 12); L += Math.hypot(q[0] - px, q[1] - pz); px = q[0]; pz = q[1]; }
      conn.len = Math.max(0.5, L);
      connectors.set(`${l.id}>${o}`, conn);
      l.next.push(o);
    }
  }
  };
  link();
  // Stop lines: a car waiting at the end of a lane must be clear of every path through the same
  // junction that it is not part of, or the platoon holding the junction drives into its nose and
  // both wait forever. Pull each lane end back 1 m at a time (up to 10 m) until its last 5 m stay
  // 2.3 m (two half-widths plus margin) from all other connectors in the cluster, then relink.
  const sampleOf = (c: Connector) => Array.from({ length: 13 }, (_, k) => bez(c, k / 12));
  for (let pass = 0; pass < 3; pass++) {
    const all = [...connectors.values()].map((c) => ({ c, pts: sampleOf(c) }));
    let changed = false;
    for (const l of lanes) {
      if (l.to < 0 || NODES[l.to].radius <= 0) continue;
      const e = l.pts[l.pts.length - 1];
      const samples = all.filter(({ c }) => c.from !== l.id && Math.hypot(c.p0[0] - e[0], c.p0[1] - e[1]) < 60).flatMap((o) => o.pts);
      if (!samples.length) continue;
      const clear = () => {
        // the last 12 m: the stop line and the queue behind it must both keep clear of crossing paths
        for (let d = 0; d <= 12; d += 1) {
          const p = laneAt(l, l.len - d);
          if (samples.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 2.3)) return false;
        }
        return true;
      };
      let cut = 0;
      while (!clear() && cut < 20 && l.len > 24) { cutEnd(l, 1); cut++; }
      if (cut) changed = true;
    }
    // and the mirror case: a lane leaving a junction must not start on another turning path, or a
    // car that has just left the junction stands in the way of the next platoon
    for (const l of lanes) {
      if (l.from < 0 || NODES[l.from].radius <= 0) continue;
      const b0 = l.pts[0];
      const samples = all.filter(({ c }) => c.to !== l.id && Math.hypot(c.p1[0] - b0[0], c.p1[1] - b0[1]) < 60).flatMap((o) => o.pts);
      if (!samples.length) continue;
      const clear = () => {
        for (let d = 0; d <= 6; d += 1) {
          const p = laneAt(l, d);
          if (samples.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 2.3)) return false;
        }
        return true;
      };
      let cut = 0;
      while (!clear() && cut < 20 && l.len > 24) { cutStart(l, 1); cut++; }
      if (cut) changed = true;
    }
    if (!changed) break;
    link();
  }
  // Reservation zones: two junctions whose turning paths come within two car half-widths of each
  // other are one zone, whatever the distance between their OSM nodes.
  {
    const all = [...connectors.values()].map((c) => ({ c, pts: sampleOf(c) }));
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const A = all[i], B = all[j];
      if (A.c.node === B.c.node || find(A.c.node) === find(B.c.node)) continue;
      if (Math.hypot(A.c.p0[0] - B.c.p0[0], A.c.p0[1] - B.c.p0[1]) > 80) continue;
      if (A.pts.some((p) => B.pts.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2.3))) {
        if (!cl.has(A.c.node)) cl.set(A.c.node, A.c.node);
        if (!cl.has(B.c.node)) cl.set(B.c.node, B.c.node);
        cl.set(find(B.c.node), find(A.c.node));
      }
    }
    for (const c of connectors.values()) c.node = find(c.node);
  }
  // Stop lines: the junction box of a lane starts where its centreline first comes within two car
  // half-widths of another turning path in the same zone (scanning the last 30 m). A car waiting for
  // the junction stops with its bumper 0.5 m before that point; a car past it counts as inside.
  {
    const byZone = new Map<number, { c: Connector; pts: Vec2[] }[]>();
    for (const c of connectors.values()) { let a = byZone.get(c.node); if (!a) byZone.set(c.node, (a = [])); a.push({ c, pts: sampleOf(c) }); }
    for (const l of lanes) {
      if (!l.next.length) continue;
      const zone = connectors.get(`${l.id}>${l.next[0]}`)!.node;
      l.zone = zone;
      const others = (byZone.get(zone) ?? []).filter((o) => o.c.from !== l.id).flatMap((o) => o.pts);
      let stop = l.len;
      for (let d = 0; d <= Math.min(30, l.len - 6); d += 0.5) {
        const p = laneAt(l, l.len - d);
        if (others.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 2.3)) stop = l.len - d - 0.5;
      }
      l.stop = Math.max(6, stop);
    }
  }
  for (const l of lanes) {
    const e = l.pts[l.pts.length - 1], s = l.pts[0];
    if (!l.next.length) l.sink = true;
    l.source = !inside(s[0], s[1]) || !lanes.some((o) => o.next.includes(l.id));
    if (!inside(e[0], e[1])) l.sink = true;
  }
  return { lanes, connectors };
}
function bez(c: Connector, t: number): Vec2 {
  const u = 1 - t;
  return [u * u * c.p0[0] + 2 * u * t * c.c[0] + t * t * c.p1[0], u * u * c.p0[1] + 2 * u * t * c.c[1] + t * t * c.p1[1]];
}
/** Shorten a lane by `d` metres at its start. */
function cutStart(l: Lane, d: number) {
  const k = l.cum.findIndex((c) => c > d);
  if (k <= 0) return;
  const p = laneAt(l, d);
  l.pts = [[p.x, p.z], ...l.pts.slice(k)];
  l.cum = cumulative(l.pts);
  l.len = l.cum[l.cum.length - 1];
}
/** Shorten a lane by `d` metres at its end (stop-line setback). */
function cutEnd(l: Lane, d: number) {
  const target = l.len - d;
  let k = l.cum.findIndex((c) => c >= target);
  if (k <= 0) return;
  const p = laneAt(l, target);
  l.pts = [...l.pts.slice(0, k), [p.x, p.z]];
  l.cum = cumulative(l.pts);
  l.len = l.cum[l.cum.length - 1];
}
function laneAt(l: Lane, s: number): { x: number; z: number; h: number } {
  const d = Math.max(0, Math.min(l.len, s));
  let lo = 0, hi = l.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (l.cum[m] <= d) lo = m; else hi = m; }
  const a = l.pts[lo], b = l.pts[hi];
  const seg = l.cum[hi] - l.cum[lo] || 1;
  const f = (d - l.cum[lo]) / seg;
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, h: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

// ---------------------------------------------------------------------------
// Cars
// ---------------------------------------------------------------------------

interface Car {
  lane: number; s: number; v: number; v0: number; len: number;
  /** when on a connector: key and progress in metres; otherwise null */
  conn: Connector | null; cs: number;
  plan: number; // next lane id chosen on entering the current lane
  body: [number, number, number]; color: number; stopped: number; ghost: boolean; respawns?: number; geoHold?: number; why?: string; guardBy?: number; guardT?: number; backed?: number; reverse?: number;
  /** V8 fleet: vehicle kind (index into KINDS, -1 for the V7 unit car), width, paint, own IDM headway and comfort decel */
  kind: number; w: number; hex: string; T: number; a: number;
  /** V8 fleet: where the car was when it last moved on (5 m) and when, for the standstill test */
  anchor?: Vec2; anchorT?: number;
}
const PAINT = ['#f1f1ee', '#f1f1ee', '#f1f1ee', '#ececea', '#e4e5e7', '#c4c7cc', '#a9adb3', '#8e9399', '#2b2e33', '#1c1e22', '#7d1f22', '#2e4f8f', '#cfc3a6', '#5d6b5a'];
/** body scale [length, height, width] of unit car (4.4 x 1.5 x 1.82 m) */
const BODIES: [number, number, number][] = [[0.86, 0.97, 0.92], [1.0, 1.0, 1.0], [1.03, 1.0, 1.0], [1.06, 1.16, 1.04], [1.08, 1.2, 1.06]];

const IDM = { a: 1.4, b: 2.2, T: 1.4, s0: 2.4, delta: 4 };

export interface Traffic {
  group: Group;
  tick(dt: number, timeOfDay: number, reducedMotion: boolean): void;
  /** Camera visibility test used by the gridlock last resort (a car is only recycled where unseen). */
  setVisibility(test: (x: number, z: number) => boolean): void;
  setNight(lamp: number): void;
  stats: { cars: number; lanes: number };
  /** cars recycled out of a far gridlock so far (see step) */
  readonly recycledStuck: number;
  /** Validation snapshot: car centres and headings, plus pairwise min gap on shared lanes. */
  snapshot(): { x: number; z: number; h: number; len: number; w: number; lane: number; onConnector: boolean; respawns: number; s: number; v: number; from: number; plan: number; why: string }[];
  graph: ReturnType<typeof buildLaneGraph>;
  dispose(): void;
}

export function buildTraffic(mobile: boolean, simRadius = mobile ? 520 : 760): Traffic {
  const R = rng(7823);
  const graph = buildLaneGraph(simRadius);
  const { lanes, connectors } = graph;
  const FLEET = fx('fleet');
  const target = FLEET ? (mobile ? 150 : 320) : (mobile ? 70 : 150);

  // ---- deterministic spawn: walk lanes, place cars at headway-respecting spacing ----
  const cars: Car[] = [];
  const order = lanes.map((l) => l.id).sort((a, b) => lanes[b].len - lanes[a].len);
  const totalLen = lanes.reduce((s, l) => s + l.len, 0);
  const density = target / totalLen;
  // fleet: fill the roads the camera stops can resolve first (up to 40 % of the fleet), then the rest of
  // the network. Spread by lane length alone, almost every vehicle started too far away to be seen.
  const NEAR_R = 380, nearCap = Math.round(target * 0.4);
  for (const pass of FLEET ? ['near', 'far'] : ['all']) for (const id of order) {
    const l = lanes[id];
    let s = 6 + R() * 20;
    while (s < l.len - 6 && cars.length < (pass === 'near' ? nearCap : target)) {
      const p = laneAt(l, s);
      const free = (occAt(p.x, p.z) & OCC.BUILDING) === 0 && (occAt(p.x, p.z) & OCC.CARRIAGEWAY) !== 0;
      const here = pass === 'all' || (pass === 'near') === (Math.hypot(p.x, p.z) < NEAR_R);
      if (free && here && R() < (pass === 'near' ? 0.6 : density * 40)) {
        if (!FLEET) {
          const body = BODIES[Math.floor(R() * BODIES.length)];
          const v = l.speed * (0.7 + R() * 0.3), v0 = l.speed * (0.85 + R() * 0.25), color = Math.floor(R() * PAINT.length);
          cars.push({ lane: id, s, v, v0, len: 4.4 * body[0], conn: null, cs: 0, plan: -1, body, color, stopped: 0, ghost: false, kind: -1, w: 1.82 * body[2], hex: PAINT[color], T: IDM.T, a: IDM.a });
          s += 4.4 * body[0] + IDM.s0 + l.speed * IDM.T + R() * 30;
          continue;
        }
        // fleet: pick a kind by share, then its length, paint and driver (headway, comfort, speed)
        let u = R(), kind = 0;
        while (kind < KINDS.length - 1 && (u -= KINDS[kind].w) > 0) kind++;
        if (kind >= 5 && l.road.width < 6) kind = 0;  // no buses or trucks on narrow lanes
        const k = KINDS[kind];
        const len = k.L[0] + R() * (k.L[1] - k.L[0]);
        const hex = k.paint[Math.floor(R() * k.paint.length)];
        const T = IDM.T * (0.85 + R() * 0.45), a = IDM.a * (0.8 + R() * 0.4);
        const v0 = l.speed * k.vmul * (0.78 + R() * 0.4);
        cars.push({ lane: id, s, v: v0 * (0.7 + R() * 0.3), v0, len, conn: null, cs: 0, plan: -1, body: [1, 1, 1], color: 0, stopped: 0, ghost: false, kind, w: k.W, hex, T, a });
        s += len + IDM.s0 + l.speed * T + R() * (pass === 'near' ? 14 : 30);
      } else s += 8 + R() * 25;
    }
  }
  const BIG = (c: Car) => c.kind >= 5;  // bus, truck: 2.5 m wide, need a road wider than a two-way single track
  const pickNext = (l: Lane, big = false) => {
    let cand = l.next;
    if (big) { const wide = cand.filter((o) => lanes[o].road.width >= 6); if (wide.length) cand = wide; }
    return cand.length ? cand[Math.floor(R() * cand.length)] : -1;
  };
  for (const c of cars) c.plan = pickNext(lanes[c.lane], BIG(c));

  // ---- meshes ----
  const group = new Group();
  group.name = 'Traffic_lanes';
  const n = cars.length;
  const carGeo = FLEET ? fleetGeometry() : carGeometry(), lightGeo = FLEET ? fleetLightsGeometry() : lightsGeometry(), beamGeo = beamGeometry();
  if (FLEET) {
    // soft across the beam as well as along it (the V7 cone had hard side edges)
    const cc = beamGeo.attributes.color, uv = beamGeo.attributes.uv;
    for (let i = 0; i < cc.count; i++) {
      const across = 1 - Math.pow(Math.abs(uv.getY(i) * 2 - 1), 2);
      cc.setXYZ(i, cc.getX(i) * across, cc.getY(i) * across, cc.getZ(i) * across);
    }
  }
  const carMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.6, envMapIntensity: 1.25 });
  const lightMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const beamMat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
  const carMesh = new InstancedMesh(carGeo, carMat, n);
  const lightMesh = new InstancedMesh(lightGeo, lightMat, n);
  const beamMesh = new InstancedMesh(beamGeo, beamMat, n);
  const col = new Color();
  cars.forEach((c, i) => carMesh.setColorAt(i, col.set(c.hex)));
  if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
  carMesh.castShadow = true; carMesh.receiveShadow = true;
  // V8 fleet: per-instance dimensions for the morph, and a shadow pass with the same shape
  let depthMat: MeshDepthMaterial | null = null;
  if (FLEET) {
    const kinds = Uint8Array.from(cars, (c) => c.kind), L = Float32Array.from(cars, (c) => c.len), W = Float32Array.from(cars, (c) => c.w);
    const d = fleetInstanceData(n, kinds, L, W);
    const attr = (a: Float32Array) => new InstancedBufferAttribute(a, 4);
    for (const g of [carGeo, lightGeo, beamGeo]) g.setAttribute('aDim', attr(d.dim));
    carGeo.setAttribute('aCab', attr(d.cab)); carGeo.setAttribute('aAx', attr(d.ax)); carGeo.setAttribute('aTr', attr(d.tr));
    carMat.onBeforeCompile = morphVertex('body');
    carMat.customProgramCacheKey = () => 'curv-fleet-body';
    lightMat.onBeforeCompile = morphVertex('lamp');
    lightMat.customProgramCacheKey = () => 'curv-fleet-lamp';
    beamMat.onBeforeCompile = morphVertex('beam');
    beamMat.customProgramCacheKey = () => 'curv-fleet-beam';
    depthMat = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depthMat.onBeforeCompile = morphVertex('body');
    depthMat.customProgramCacheKey = () => 'curv-fleet-depth';
    carMesh.customDepthMaterial = depthMat;
  }
  for (const m of [carMesh, lightMesh, beamMesh]) m.frustumCulled = false;
  beamMesh.renderOrder = 5;
  beamMesh.visible = false;
  group.add(carMesh, lightMesh, beamMesh);

  // ---- per-lane occupancy (cars sorted by s each tick) ----
  const onLane: number[][] = lanes.map(() => []);
  const inNode = new Map<number, Set<number>>(); // node -> car indices on its connectors
  const fromOf = new Map<number, number>();      // car index -> lane it entered the node from

  function pose(c: Car): { x: number; z: number; h: number } {
    if (c.conn) {
      const t = Math.min(1, c.cs / c.conn.len);
      const p = bez(c.conn, t), q = bez(c.conn, Math.min(1, t + 0.02));
      const h = Math.atan2(q[1] - p[1], q[0] - p[0]);
      return { x: p[0], z: p[1], h: Number.isFinite(h) && (q[0] !== p[0] || q[1] !== p[1]) ? h : laneAt(lanes[c.conn.to], 0).h };
    }
    return laneAt(lanes[c.lane], c.s);
  }

  /** Gap (bumper to bumper) and speed of whatever is ahead of car i within `look` metres. */
  function laneLeader(i: number, look: number): { gap: number; v: number } {
    const c = cars[i];
    let best = { gap: Infinity, v: 0 };
    const consider = (gap: number, v: number) => { if (gap < best.gap) best = { gap, v }; };
    if (!c.conn) {
      const l = lanes[c.lane];
      for (const j of onLane[c.lane]) { if (j === i) continue; const o = cars[j]; if (o.s > c.s || (o.s === c.s && j < i)) consider(o.s - c.s - (o.len + c.len) / 2, o.v); }
      const toEnd = l.len - c.s - c.len / 2;
      if (toEnd < look) {
        if (c.plan < 0) { consider(Math.max(0, toEnd - 0.5) + (l.sink ? 1e6 : 0), 0); return best; }
        const conn = connectors.get(`${c.lane}>${c.plan}`)!;
        const occ = inNode.get(conn.node);
        // junction reservation: hold at the stop line unless the node is free or only our platoon is in it
        const blocked = occ && [...occ].some((j) => j !== i && fromOf.get(j) !== c.lane);
        // already inside the box (bumper past the stop line): carry on; otherwise wait at the line
        if (blocked && c.s + c.len / 2 <= l.stop + 0.05) consider(Math.max(0, l.stop - c.s - c.len / 2), 0);
        for (const j of occ ?? []) { const o = cars[j]; if (o.conn && o.conn.to === c.plan) consider(toEnd + o.cs - (o.len + c.len) / 2, o.v); }
        for (const j of onLane[c.plan]) { const o = cars[j]; consider(toEnd + conn.len + o.s - (o.len + c.len) / 2, o.v); }
      }
    } else {
      const conn = c.conn;
      for (const j of inNode.get(conn.node) ?? []) { if (j === i) continue; const o = cars[j]; if (o.conn && o.conn.to === conn.to && o.cs > c.cs) consider(o.cs - c.cs - (o.len + c.len) / 2, o.v); }
      const rest = conn.len - c.cs;
      for (const j of onLane[conn.to]) { const o = cars[j]; consider(rest + o.s - (o.len + c.len) / 2, o.v); }
    }
    return best;
  }


  // ---- geometric safety layer ----
  // Lane order alone misses conflicts between different lanes that share pavement: merges, diverges,
  // a stop line that sits inside the next road's first metres, U-turns. Every car therefore also
  // yields to any car whose body is in a narrow corridor in front of it, and never takes a step that
  // would make the two bodies overlap.
  const P: { x: number; z: number; h: number }[] = cars.map(() => ({ x: 0, z: 0, h: 0 }));
  const GRID = FLEET ? 16 : 12;
  const grid = new Map<number, number[]>();
  const gk = (x: number, z: number) => (Math.floor(x / GRID) + 512) * 4096 + (Math.floor(z / GRID) + 512);
  function rebuildPoses() {
    grid.clear();
    cars.forEach((c, i) => { const p = pose(c); P[i] = p; const k = gk(p.x, p.z); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i); });
  }
  function near(x: number, z: number, out: number[]) {
    out.length = 0;
    const gx = Math.floor(x / GRID), gz = Math.floor(z / GRID);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = grid.get((gx + a + 512) * 4096 + (gz + b + 512)); if (l) out.push(...l); }
    return out;
  }
  // V8: the guard treats every vehicle as at least 1.82 m wide (the validator's footprint), so a 0.36 m
  // two-wheeler keeps the same clearance as a car; the drawn bike keeps its real width
  const halfW = (c: Car) => Math.max(c.w, FLEET ? 1.82 : 0) / 2;
  /** Centre positions of car i along its own planned path, every 1 m for `look` metres. */
  const pathBuf: Vec2[] = Array.from({ length: 16 }, () => [0, 0] as Vec2);
  function pathAhead(c: Car, look: number): number {
    let n = 0;
    let lane = c.lane, s0 = c.s, conn = c.conn, cs = c.cs, plan = c.plan;
    for (let d = 1; d <= look && n < pathBuf.length; d += 1) {
      if (conn) {
        cs += 1;
        if (cs > conn.len) { s0 = cs - conn.len; lane = conn.to; conn = null; plan = -1; }
        else { const q = bez(conn, cs / conn.len); pathBuf[n][0] = q[0]; pathBuf[n][1] = q[1]; n++; continue; }
      } else {
        s0 += 1;
        const l = lanes[lane];
        if (s0 > l.len) {
          const nx = plan >= 0 ? connectors.get(`${lane}>${plan}`) : undefined;
          if (!nx) break;
          conn = nx; cs = s0 - l.len; s0 = 0;
          const q = bez(conn, Math.min(1, cs / conn.len)); pathBuf[n][0] = q[0]; pathBuf[n][1] = q[1]; n++; continue;
        }
      }
      const p = laneAt(lanes[lane], s0); pathBuf[n][0] = p.x; pathBuf[n][1] = p.z; n++;
    }
    return n;
  }
  /** Distance from point (x,z) to the outside of car j's body (<= 0 inside). */
  function boxDist(j: number, x: number, z: number) {
    const b = P[j], o = cars[j];
    const ux = Math.cos(b.h), uz = Math.sin(b.h);
    const dx = x - b.x, dz = z - b.z;
    const u = Math.abs(dx * ux + dz * uz) - o.len / 2, v = Math.abs(-dx * uz + dz * ux) - halfW(o);
    return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
  }
  /** Arc distance along car i's path (already in pathBuf, n points) to car j's body, or -1. */
  function conflictAhead(i: number, j: number, n: number) {
    const hw = halfW(cars[i]) + 0.15;
    if (Math.hypot(P[j].x - P[i].x, P[j].z - P[i].z) > n + 8) return -1;
    for (let k = 0; k < n; k++) if (boxDist(j, pathBuf[k][0], pathBuf[k][1]) < hw) return k + 1;
    return -1;
  }
  const keep: Vec2[] = Array.from({ length: 16 }, () => [0, 0] as Vec2);
  function mutual(j: number, i: number) {
    for (let k = 0; k < 16; k++) { keep[k][0] = pathBuf[k][0]; keep[k][1] = pathBuf[k][1]; }
    const n = pathAhead(cars[j], 14);
    const r = conflictAhead(j, i, n) >= 0;
    for (let k = 0; k < 16; k++) { pathBuf[k][0] = keep[k][0]; pathBuf[k][1] = keep[k][1]; }
    return r;
  }
  const nb: number[] = [];
  function leader(i: number, look: number): { gap: number; v: number; geo?: boolean } {
    const best: { gap: number; v: number; geo?: boolean } = laneLeader(i, look);
    const c = cars[i];
    // held >5 s by a body that is itself standing: stop yielding to it; the overlap guard in step()
    // still stops this car short of contact, so the pair can creep past instead of locking
    const breaker = (c.geoHold ?? 0) > 5;
    const n = pathAhead(c, 14);
    for (const j of near(P[i].x, P[i].z, nb)) {
      if (j === i) continue;
      const at = conflictAhead(i, j, n);
      if (at < 0) continue;
      // two cars whose paths each run into the other (head-on, crossing): the lower index keeps
      // priority so they cannot both wait forever
      if (i < j && mutual(j, i)) continue;
      const o = cars[j];
      if (breaker && o.v < 0.2) continue;
      const gap = at - c.len / 2 - 0.5;
      if (gap < best.gap) { best.gap = Math.max(0, gap); best.v = o.v * Math.max(0, Math.cos(P[j].h - P[i].h)); best.geo = true; (best as { by?: number }).by = j; }
    }
    return best;
  }
  function overlaps(a: { x: number; z: number; h: number }, ca: Car, b: { x: number; z: number; h: number }, cb: Car) {
    // cutoff: the two bounding circles (fleet vehicles reach 12 m; the V7 unit car keeps its 7 m)
    const lim = FLEET ? (ca.len + cb.len) / 2 + (ca.w + cb.w) / 2 + 0.5 : 7;
    if (Math.abs(a.x - b.x) > lim || Math.abs(a.z - b.z) > lim) return false;
    const ax: Vec2[] = [[Math.cos(a.h), Math.sin(a.h)], [-Math.sin(a.h), Math.cos(a.h)]];
    const bx: Vec2[] = [[Math.cos(b.h), Math.sin(b.h)], [-Math.sin(b.h), Math.cos(b.h)]];
    const ea = [ca.len / 2 + 0.1, halfW(ca) + 0.05], eb = [cb.len / 2 + 0.1, halfW(cb) + 0.05];
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const n of [...ax, ...bx]) {
      const pa = ea[0] * Math.abs(ax[0][0] * n[0] + ax[0][1] * n[1]) + ea[1] * Math.abs(ax[1][0] * n[0] + ax[1][1] * n[1]);
      const pb = eb[0] * Math.abs(bx[0][0] * n[0] + bx[0][1] * n[1]) + eb[1] * Math.abs(bx[1][0] * n[0] + bx[1][1] * n[1]);
      if (Math.abs(dx * n[0] + dz * n[1]) > pa + pb) return false;
    }
    return true;
  }

  /** Recycle a car that reached a sink to a source lane whose first 25 m are empty. */
  function respawn(i: number) {
    const c = cars[i];
    // only sources that start beyond 85% of the sim radius, i.e. outside what any camera key resolves
    const srcs = lanes.filter((l) => l.source && l.len > 30 && Math.hypot(l.pts[0][0], l.pts[0][1]) > simRadius * 0.85 && (!BIG(c) || l.road.width >= 6));
    for (let k = 0; k < 12; k++) {
      const l = srcs[Math.floor(R() * srcs.length)];
      if (!l) break;
      if (onLane[l.id].some((j) => cars[j].s < 25)) continue;
      if (near(l.pts[0][0], l.pts[0][1], nb).some((j) => j !== i && Math.hypot(P[j].x - l.pts[0][0], P[j].z - l.pts[0][1]) < 14)) continue;
      c.respawns = (c.respawns ?? 0) + 1; c.lane = l.id; c.s = 2 + c.len / 2; c.v = l.speed * 0.8; c.conn = null; c.cs = 0; c.plan = pickNext(l, BIG(c)); c.stopped = 0;
      for (const set of inNode.values()) set.delete(i);
      onLane[l.id].push(i); P[i] = pose(c);
      return true;
    }
    return false; // keep waiting at the sink; tried again next tick
  }

  const m4 = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scl = new Vector3();
  function rebuildIndex() {
    for (const a of onLane) a.length = 0;
    inNode.clear();
    cars.forEach((c, i) => {
      if (c.conn) { let s = inNode.get(c.conn.node); if (!s) inNode.set(c.conn.node, (s = new Set())); s.add(i); }
      else {
        onLane[c.lane].push(i);
        const l = lanes[c.lane];
        if (l.zone >= 0 && c.s + c.len / 2 > l.stop + 0.05) { let s = inNode.get(l.zone); if (!s) inNode.set(l.zone, (s = new Set())); s.add(i); fromOf.set(i, l.id); }
      }
    });
  }
  function writeMatrices() {
    cars.forEach((c, i) => {
      const p = pose(c);
      q.setFromAxisAngle(up, -p.h);
      pos.set(p.x, 0.07, p.z);
      scl.set(c.body[0], c.body[1], c.body[2]);
      m4.compose(pos, q, scl);
      carMesh.setMatrixAt(i, m4); lightMesh.setMatrixAt(i, m4); beamMesh.setMatrixAt(i, m4);
    });
    carMesh.instanceMatrix.needsUpdate = true; lightMesh.instanceMatrix.needsUpdate = true; beamMesh.instanceMatrix.needsUpdate = true;
  }
  rebuildIndex();
  writeMatrices();

  let densityFactor = 1;
  let recycledStuck = 0;
  let simT = 0; // simulated seconds, for the fleet standstill test
  let visible: (x: number, z: number) => boolean = () => true;
  function step(dt: number) {
    simT += dt;
    rebuildIndex();
    rebuildPoses();
    const acc = new Float32Array(cars.length);
    cars.forEach((c, i) => {
      const v0 = c.v0 * densityFactor * (c.conn ? 0.55 : 1);
      const ld = leader(i, 60);
      const sStar = IDM.s0 + Math.max(0, c.v * c.T + (c.v * (c.v - ld.v)) / (2 * Math.sqrt(c.a * IDM.b)));
      const free = 1 - Math.pow(c.v / Math.max(0.1, v0), IDM.delta);
      const inter = ld.gap === Infinity ? 0 : Math.pow(sStar / Math.max(0.1, ld.gap), 2);
      acc[i] = Math.max(-8, c.a * (free - inter));
    });
    cars.forEach((c, i) => {
      if ((c.reverse ?? 0) > 0) {
        // committed reverse at walking pace, stopping short of anything behind
        const back = 0.8 * dt, s2 = { s: c.s, cs: c.cs };
        if (c.conn) c.cs = Math.max(0, c.cs - back); else c.s = Math.max(0, c.s - back);
        const bp = pose(c);
        const hit = near(bp.x, bp.z, nb).some((k) => k !== i && overlaps(bp, c, P[k], cars[k]) && !overlaps(P[i], c, P[k], cars[k]));
        if (hit || (c.conn ? s2.cs === 0 : s2.s === 0)) { c.s = s2.s; c.cs = s2.cs; c.reverse = 0; }
        else { c.reverse! -= back; c.backed = (c.backed ?? 0) + back; }
        c.v = 0; c.why = 'reverse'; c.guardT = 0;
        P[i] = pose(c);
        return;
      }
      const saved = { lane: c.lane, s: c.s, conn: c.conn, cs: c.cs, plan: c.plan, respawns: c.respawns };
      move(c, i, acc[i], dt);
      if (c.respawns !== saved.respawns) { P[i] = pose(c); return; } // recycled off-screen: checked in respawn()
      const np = pose(c);
      for (const j of near(np.x, np.z, nb)) {
        if (j === i || !overlaps(np, c, P[j], cars[j]) || overlaps(P[i], c, P[j], cars[j])) continue;
        // the step would create an overlap: undo it and stop
        Object.assign(c, saved); c.v = 0; c.why = `guard:${j}`;
        c.guardT = c.guardBy === j ? (c.guardT ?? 0) + dt : 0; c.guardBy = j;
        // Deadlock: this car's nose is in the path of a car that is waiting for it. Back up slowly
        // (as a driver would) up to 4 m, never into anything behind, until the other can pass.
        if ((c.guardT ?? 0) > 4 && cars[j].why === `geo:${i}` && (c.backed ?? 0) < 4) c.reverse = 3.5;
        rebuildNodeEntry(i);
        P[i] = pose(c);
        return;
      }
      if (c.v > 0.5) { c.backed = 0; c.guardT = 0; c.guardBy = -1; }
      P[i] = np;
    });
    // Last resort for gridlock the rules above cannot clear (OSM junctions whose pavements overlap,
    // e.g. the trunk-link complex 730 m north-west): a car that has not moved for 40 s and is either
    // outside the camera frustum or beyond 55% of the simulation radius (a few pixels wide in every
    // camera key) is recycled to a source. No car is ever removed in plain view near the tower.
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const far = Math.hypot(P[i].x, P[i].z) > simRadius * 0.55 || !visible(P[i].x, P[i].z);
      if (FLEET) {
        // V8: a queue that creeps (v above 0.2 now and then) never accrues 40 s of "stopped", so measure
        // standstill by displacement instead: no movement of 5 m for 45 s of simulated time
        if (!c.anchor || Math.hypot(P[i].x - c.anchor[0], P[i].z - c.anchor[1]) > 5) { c.anchor = [P[i].x, P[i].z]; c.anchorT = simT; }
        if (simT - (c.anchorT ?? simT) > 45 && far && respawn(i)) { c.stopped = 0; c.anchor = undefined; recycledStuck++; }
        continue;
      }
      if (c.stopped > 40 && far && respawn(i)) { c.stopped = 0; recycledStuck++; }
    }
  }
  function rebuildNodeEntry(i: number) {
    for (const set of inNode.values()) set.delete(i);
    const c = cars[i];
    if (c.conn) { let set = inNode.get(c.conn.node); if (!set) inNode.set(c.conn.node, (set = new Set())); set.add(i); }
  }
  function move(c: Car, i: number, a: number, dt: number) {
    {
      const v = Math.max(0, c.v + a * dt);
      // never advance past the leader's tail (hard guarantee on top of IDM)
      const ld = leader(i, 60);
      const ds = Math.min(v * dt, Math.max(0, ld.gap - 0.3));
      c.v = ds < v * dt ? ds / Math.max(dt, 1e-3) : v;
      c.stopped = c.v < 0.2 ? c.stopped + dt : 0;
      c.geoHold = ld.geo && c.v < 0.2 ? (c.geoHold ?? 0) + dt : 0;
      c.why = c.v >= 0.2 ? '' : ld.geo ? `geo:${(ld as { by?: number }).by}` : `lane:${ld.gap.toFixed(1)}`;
      if (c.conn) {
        c.cs += ds;
        if (c.cs >= c.conn.len) { const o = c.cs - c.conn.len; c.lane = c.conn.to; c.s = o; c.conn = null; c.plan = pickNext(lanes[c.lane], BIG(c)); }
        return;
      }
      const wasIn = c.s + c.len / 2 > lanes[c.lane].stop + 0.05;
      c.s += ds;
      const l = lanes[c.lane];
      if (!wasIn && l.zone >= 0 && c.s + c.len / 2 > l.stop + 0.05) { let set = inNode.get(l.zone); if (!set) inNode.set(l.zone, (set = new Set())); set.add(i); fromOf.set(i, l.id); }
      if (c.s >= l.len) {
        if (c.plan < 0 || l.sink) { if (!respawn(i)) c.s = l.len; return; }
        const conn = connectors.get(`${c.lane}>${c.plan}`)!;
        c.conn = conn; c.cs = c.s - l.len; c.s = 0;
        let set = inNode.get(conn.node); if (!set) inNode.set(conn.node, (set = new Set())); set.add(i);
        fromOf.set(i, l.id);
      }
      // gridlock relief: after 25 s stationary at a stop line, choose another exit (no teleport)
      if (c.stopped > 25 && l.len - c.s < 8 && l.next.length > 1) { c.plan = l.next[(l.next.indexOf(c.plan) + 1) % l.next.length]; c.stopped = 0; }
    }
  }

  return {
    group, graph,
    stats: { cars: n, lanes: lanes.length },
    get recycledStuck() { return recycledStuck; },
    tick(dt, timeOfDay, reducedMotion) {
      if (reducedMotion || dt <= 0) return;
      densityFactor = timeOfDay > 2.5 ? 0.85 : 1;
      // fixed 1/30 s substeps keep the model stable when a frame takes 100 ms
      let t = Math.min(dt, 0.25);
      while (t > 1e-4) { const h = Math.min(1 / 30, t); step(h); t -= h; }
      writeMatrices();
    },
    setVisibility(test) { visible = test; },
    setNight(lamp) {
      lightMat.color.setScalar(0.35 + lamp * 2.6);
      beamMat.opacity = lamp * 0.22;
      beamMesh.visible = lamp > 0.02;
    },
    snapshot() { return cars.map((c) => { const p = pose(c); return { ...p, len: c.len, w: c.w, lane: c.conn ? c.conn.to : c.lane, onConnector: !!c.conn, respawns: c.respawns ?? 0, s: c.conn ? c.cs : c.s, v: c.v, from: c.conn ? c.conn.from : -1, plan: c.plan, why: c.why ?? '' }; }); },
    dispose() { [carGeo, lightGeo, beamGeo, carMat, lightMat, beamMat, depthMat].forEach((d) => d?.dispose()); },
  };
}

