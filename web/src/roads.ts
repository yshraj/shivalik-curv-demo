import {
  BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
} from 'three';
import {
  NODES, ROADS, convexHull, isSurfaced, offsetPolyline, polylineLength, polylineNormals, trimPolyline, walkRuns,
  type Road, type Vec2,
} from './site/network';
import { injectCloudShadow } from './ground';

/**
 * 3D road surfaces built from the validated OSM network (site/network.ts).
 *
 * Layering, all at grade:
 *   ground 0.00  <  footways 0.03  <  carriageway 0.06  <  junction pads 0.062  <  markings 0.075
 *   sidewalks are raised slabs, top at 0.17; their inner face is the kerb.
 * Carriageways stop `node.radius` short of every junction and a convex pad built from the
 * trimmed ends joins them, so no two road ribbons overlap in a junction and there are no holes.
 * Sidewalks stop at the same radius, which leaves the corner verges as open ground.
 */

const Y = { foot: 0.03, road: 0.06, pad: 0.062, mark: 0.075, walk: 0.17 };
/** Max distance from the plot at which markings are generated; beyond it they are sub-pixel. */
const MARK_R = 900;

interface Buf { pos: number[]; nor: number[]; uv: number[]; col: number[] }
const buf = (): Buf => ({ pos: [], nor: [], uv: [], col: [] });
function toGeo(b: Buf) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(b.nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(b.uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(b.col, 3));
  g.computeBoundingSphere();
  return g;
}
function tri(b: Buf, p: number[][], uv: number[][], c: Color, n = [0, 1, 0]) {
  for (let i = 0; i < 3; i++) { b.pos.push(...p[i]); b.nor.push(...n); b.uv.push(...uv[i]); b.col.push(c.r, c.g, c.b); }
}
function quad(b: Buf, a: number[], bb: number[], c: number[], d: number[], ua: number[], ub: number[], uc: number[], ud: number[], col: Color, n = [0, 1, 0]) {
  tri(b, [a, bb, c], [ua, ub, uc], col, n); tri(b, [a, c, d], [ua, uc, ud], col, n);
}

/** Ribbon between offsets `o0` and `o1` (left-positive) along a polyline. uv.x across 0..1, uv.y along metres. */
function ribbon(b: Buf, p: Vec2[], o0: number, o1: number, y: number, col: Color, s0 = 0) {
  if (p.length < 2) return;
  const n = polylineNormals(p);
  const L = offsetPolyline(p, o0, n), R = offsetPolyline(p, o1, n);
  let s = s0;
  for (let i = 1; i < p.length; i++) {
    const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    // winding: counter-clockwise seen from +y
    const flip = o1 > o0;
    const A = [L[i - 1][0], y, L[i - 1][1]], B = [R[i - 1][0], y, R[i - 1][1]], C = [R[i][0], y, R[i][1]], D = [L[i][0], y, L[i][1]];
    if (flip) quad(b, A, D, C, B, [0, s], [0, s + l], [1, s + l], [1, s], col);
    else quad(b, A, B, C, D, [0, s], [1, s], [1, s + l], [0, s + l], col);
    s += l;
  }
}
/** Vertical wall along a polyline at offset `o`, from y0 to y1, facing toward `face` (+1 left, -1 right). */
function wall(b: Buf, p: Vec2[], o: number, y0: number, y1: number, face: number, col: Color) {
  if (p.length < 2) return;
  const n = polylineNormals(p);
  const q = offsetPolyline(p, o, n);
  for (let i = 1; i < p.length; i++) {
    const nx = (n[i][0] + n[i - 1][0]) / 2 * face, nz = (n[i][1] + n[i - 1][1]) / 2 * face;
    const ln = Math.hypot(nx, nz) || 1;
    const N = [nx / ln, 0, nz / ln];
    const A = [q[i - 1][0], y0, q[i - 1][1]], B = [q[i][0], y0, q[i][1]], C = [q[i][0], y1, q[i][1]], D = [q[i - 1][0], y1, q[i - 1][1]];
    // choose winding so the face normal matches N
    const ex = B[0] - A[0], ez = B[2] - A[2];
    const outward = (ez * N[0] - ex * N[2]) > 0;
    if (outward) quad(b, A, D, C, B, [0, 0], [0, 1], [1, 1], [1, 0], col, N);
    else quad(b, A, B, C, D, [0, 0], [1, 0], [1, 1], [0, 1], col, N);
  }
}
function disc(b: Buf, x: number, z: number, r: number, y: number, col: Color, seg = 20) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    tri(b, [[x, y, z], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r]], [[0.5, 0], [0.5, 0], [0.5, 0]], col);
  }
}

const ASPHALT = { trunk: '#2f3134', tertiary: '#35373a', tertiary_link: '#36383b', residential: '#3a3b3d', service: '#414243', trunk_link: '#323437' } as Record<string, string>;
const GRAVEL = new Color('#8f8574');
const PAVER = new Color('#b3ad9f');
const KERB = new Color('#cfcabd');
const KERB_FACE = new Color('#b9b4a8');
const FOOT = new Color('#a59e8f');
const TRACK = new Color('#9a8c74');
const WHITE = new Color('#e9e7df');
const YELLOW = new Color('#d8b23a');

/** Interior junction nodes (a road passing straight through a T) split the ribbon too. */
function pieces(r: Road): { p: Vec2[]; t0: number; t1: number }[] {
  const out: { p: Vec2[]; t0: number; t1: number }[] = [];
  let start = 0;
  for (let i = 1; i < r.pts.length; i++) {
    const n = r.nodes[i];
    const last = i === r.pts.length - 1;
    if (last || (n >= 0 && NODES[n].radius > 0)) {
      const p = r.pts.slice(start, i + 1);
      const ns = r.nodes[start], ne = r.nodes[i];
      out.push({ p, t0: ns >= 0 ? NODES[ns].radius : 0, t1: ne >= 0 ? NODES[ne].radius : 0 });
      start = i;
    }
  }
  return out;
}

export interface Roads { group: Group; stats: { triangles: number; pads: number; crossings: number }; dispose(): void }

export function buildRoads(mobile: boolean): Roads {
  const asphalt = buf(), walks = buf(), marks = buf(), paths = buf();
  let pads = 0, crossings = 0;

  for (const r of ROADS) {
    if (r.cls === 'footway') { ribbon(paths, r.pts, 1, -1, Y.foot, FOOT); continue; }
    if (r.cls === 'track') { ribbon(paths, r.pts, 1.75, -1.75, Y.foot, TRACK); continue; }
    const col = r.construction ? GRAVEL : new Color(ASPHALT[r.cls] ?? '#3a3b3d');
    const hw = r.width / 2;
    const near = Math.min(...r.pts.map(([x, z]) => Math.hypot(x, z))) < MARK_R;
    for (const pc of pieces(r)) {
      const p = trimPolyline(pc.p, Math.max(0, pc.t0 - 0.3), Math.max(0, pc.t1 - 0.3));
      if (p.length < 2) continue;
      ribbon(asphalt, p, hw, -hw, Y.road, col);
      if (r.construction) continue;
      // sidewalks: raised slab, the inner face is the kerb
      if (r.sidewalk > 0 && !(mobile && !near)) {
        const pw = trimPolyline(pc.p, pc.t0, pc.t1);
        if (pw.length >= 2) {
          for (const side of [1, -1]) {
            if ((side > 0 && !r.walkLeft) || (side < 0 && !r.walkRight)) continue;
            const o0 = side * hw, o1 = side * (hw + r.sidewalk);
            for (const run of walkRuns(r, pw, side * (hw + r.sidewalk / 2), r.sidewalk / 2 + 0.5)) {
              ribbon(walks, run, o0, o0 + side * 0.3, Y.walk, KERB);
              ribbon(walks, run, o0 + side * 0.3, o1, Y.walk, PAVER);
              wall(walks, run, o0, Y.road - 0.02, Y.walk, -side, KERB_FACE);
              wall(walks, run, o1, 0, Y.walk, side, KERB_FACE);
            }
          }
        }
      }
      if (!near || !r.drivable) continue;
      // ---- markings ----
      const pm = trimPolyline(pc.p, pc.t0 + 1.5, pc.t1 + 1.5);
      if (pm.length < 2) continue;
      const Lm = polylineLength(pm);
      const dash = (off: number, w: number, on: number, gap: number, c: Color) => {
        for (let s = 0; s < Lm - on; s += on + gap) ribbon(marks, trimPolyline(pm, s, Lm - s - on), off + w / 2, off - w / 2, Y.mark, c);
      };
      if (!r.oneway && r.lanes >= 2) dash(0, 0.14, 3, 4.5, r.cls === 'tertiary' ? YELLOW : WHITE);
      if (r.oneway && r.lanes >= 2) for (let k = 1; k < r.lanes; k++) dash(hw - (k * r.width) / r.lanes, 0.12, 3, 6, WHITE);
      if (r.cls === 'tertiary' || r.cls === 'trunk') { ribbon(marks, pm, hw - 0.3, hw - 0.42, Y.mark, WHITE); ribbon(marks, pm, -hw + 0.42, -hw + 0.3, Y.mark, WHITE); }
      // stop line, then zebra crossing, at junction approaches
      const ends: { at: 'start' | 'end'; t: number }[] = [];
      if (pc.t0 > 0) ends.push({ at: 'start', t: pc.t0 });
      if (pc.t1 > 0) ends.push({ at: 'end', t: pc.t1 });
      const Lp = polylineLength(pc.p);
      for (const e of ends) {
        if (Lp < e.t * 2 + 16) continue;
        const sZebra = e.t + 1.2, sStop = e.t + 5.2;
        const along = (s: number, len: number) => (e.at === 'start' ? trimPolyline(pc.p, s, Lp - s - len) : trimPolyline(pc.p, Lp - s - len, s));
        const zp = along(sZebra, 3.0);
        if (zp.length >= 2 && (r.cls === 'tertiary' || r.cls === 'residential' || r.cls === 'tertiary_link')) {
          for (let o = -hw + 0.6; o < hw - 0.4; o += 1.1) ribbon(marks, zp, o + 0.55, o, Y.mark, WHITE);
          crossings++;
        }
        const sp = along(sStop, 0.4);
        if (sp.length >= 2) {
          // India drives on the left: traffic arriving at the end node uses the left (+) half
          const [a, b] = r.oneway ? [hw - 0.3, -hw + 0.3] : (e.at === 'end' ? [hw - 0.3, 0.15] : [-0.15, -hw + 0.3]);
          ribbon(marks, sp, a, b, Y.mark, WHITE);
        }
      }
    }
    // dead-end caps: a turning head, not a road chopped off with a square edge
    for (const [i, ni] of [[0, r.nodes[0]], [r.pts.length - 1, r.nodes[r.nodes.length - 1]]] as const) {
      if (ni < 0) continue;
      const n = NODES[ni];
      if (n.head > 0) disc(asphalt, r.pts[i][0], r.pts[i][1], n.head, Y.road - 0.001, col);
    }
  }

  // ---- junction pads ----
  for (const n of NODES) {
    if (n.radius <= 0) continue;
    const pts: Vec2[] = [[n.x, n.z]];
    let col: Color | null = null;
    for (const ri of n.roads) {
      const r = ROADS[ri];
      if (!isSurfaced(r)) continue;
      col ??= new Color(ASPHALT[r.cls] ?? '#3a3b3d');
      for (let i = 0; i < r.pts.length; i++) {
        if (r.nodes[i] !== n.id) continue;
        const L = polylineLength(r.pts);
        // walk `radius` along the road away from the node, in both directions where it continues
        const sAt = polylineLength(r.pts.slice(0, i + 1));
        for (const dir of [-1, 1]) {
          const s = sAt + dir * n.radius;
          if (s < 0 || s > L) continue;
          const p = dir > 0 ? trimPolyline(r.pts, s, 0).slice(0, 2) : trimPolyline(r.pts, 0, L - s).slice(-2);
          if (p.length < 2) continue;
          const q = dir > 0 ? p[0] : p[1];
          const o = dir > 0 ? p[1] : p[0];
          const tx = o[0] - q[0], tz = o[1] - q[1], tl = Math.hypot(tx, tz) || 1;
          const nx = tz / tl, nz = -tx / tl, hw = r.width / 2;
          pts.push([q[0] + nx * hw, q[1] + nz * hw], [q[0] - nx * hw, q[1] - nz * hw]);
        }
      }
    }
    const h = convexHull(pts);
    if (h.length < 3 || !col) continue;
    let cx = 0, cz = 0; for (const p of h) { cx += p[0]; cz += p[1]; } cx /= h.length; cz /= h.length;
    for (let i = 0; i < h.length; i++) {
      const a = h[i], b = h[(i + 1) % h.length];
      tri(asphalt, [[cx, Y.pad, cz], [b[0], Y.pad, b[1]], [a[0], Y.pad, a[1]]], [[0.5, 0], [0.5, 0], [0.5, 0]], col);
    }
    pads++;
  }

  const group = new Group();
  group.name = 'Roads_OSM';
  const geos = [toGeo(asphalt), toGeo(walks), toGeo(marks), toGeo(paths)];
  const uWear = { value: 1 };
  const roadMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  roadMat.onBeforeCompile = (sh) => {
    injectCloudShadow(sh);
    sh.uniforms.uWear = uWear;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRUv; varying vec3 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRUv = uv; vRW = (modelMatrix * vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vRUv; varying vec3 vRW; uniform float uWear;
float rh(vec2 p){ p = fract(p*vec2(127.31,311.77)); p += dot(p,p+19.19); return fract(p.x*p.y); }
float rn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(rh(i),rh(i+vec2(1,0)),f.x), mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 w = vRW.xz;
  // large resurfacing patches, mid-scale mottling, fine aggregate
  float patches = smoothstep(0.55, 0.62, rn(w * 0.035));
  float mott = rn(w * 0.22) * 0.6 + rn(w * 0.9) * 0.4;
  float grain = rh(floor(w * 9.0));
  float f = 0.86 + 0.16 * mott + 0.06 * (grain - 0.5) - 0.07 * patches;
  // tyre tracks: two darker polished bands per lane (uv.x runs 0..1 across the carriageway)
  float u = vRUv.x;
  float track = 0.0;
  if (u > 0.001 && u < 0.999 && abs(u - 0.5) > 0.002) {
    float x = fract(u * 2.0);
    track = smoothstep(0.08, 0.0, abs(x - 0.27)) + smoothstep(0.08, 0.0, abs(x - 0.73));
  }
  f -= 0.05 * track * uWear;
  diffuseColor.rgb *= f;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor - 0.12 * smoothstep(0.55, 0.62, rn(vRW.xz * 0.035)), 0.55, 1.0);`);
  };
  const walkMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  walkMat.onBeforeCompile = (sh) => {
    injectCloudShadow(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRW = (modelMatrix * vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRW;
float wh(vec2 p){ p = fract(p*vec2(233.3,851.7)); p += dot(p,p+23.4); return fract(p.x*p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // 600 x 300 mm pavers in stretcher bond, with joints and per-slab tone
  vec2 w = vRW.xz / vec2(0.6, 0.3);
  w.x += step(1.0, mod(floor(w.y), 2.0)) * 0.5;
  vec2 f = fract(w);
  float joint = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.08, f.y) * smoothstep(1.0, 0.92, f.y);
  float fw = max(fwidth(w.x), fwidth(w.y));
  joint = mix(joint, 0.9, smoothstep(0.15, 0.5, fw));
  diffuseColor.rgb *= (0.9 + 0.12 * wh(floor(w))) * mix(0.78, 1.0, joint);
}`);
  };
  const markMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const pathMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const mats = [roadMat, walkMat, markMat, pathMat];
  geos.forEach((g, i) => {
    const m = new Mesh(g, mats[i]);
    m.receiveShadow = true;
    m.castShadow = i === 1;
    m.name = ['road_surface', 'sidewalks_kerbs', 'road_markings', 'footways_tracks'][i];
    group.add(m);
  });
  const triangles = geos.reduce((s, g) => s + g.attributes.position.count / 3, 0);
  return {
    group,
    stats: { triangles, pads, crossings },
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); },
  };
}
