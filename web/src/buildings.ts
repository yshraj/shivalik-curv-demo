import { fx } from './fx';
import {
  BoxGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial,
} from 'three';
import { rng } from './ground';
import {
  AREAS, FOOTPRINTS, OCC, carriagewayClearance, occNear, orientedRect, pointInPolygon, type Footprint, type Vec2,
} from './site/network';

export interface Obstacle { x0: number; x1: number; z0: number; z1: number; h: number }

export interface PlacedBuilding {
  id: string; name: string; source: 'osm' | 'illustrative'; heightSource: string;
  cx: number; cz: number; w: number; d: number; ry: number; h: number; polygon: Vec2[];
}

export interface BuildingSet {
  group: Group;
  mesh: InstancedMesh;
  obstacles: Obstacle[];
  uniforms: { uGlow: { value: number }; uLit: { value: number }; uNight: { value: number } };
  footprints: Obstacle[];
  placed: PlacedBuilding[];
  stats: { proceduralTris: number; landmarkTris: number; totalDrawCalls: number; osm: number; illustrative: number };
  dispose(): void;
}

const BAND = 0, PUNCH = 1, FIN = 2, RETAIL = 3, PRECAST = 4;

/** Palette read off the reference renders: warm limestone, bronze, pale concrete, blue-grey glass. */
const WALLS = [
  '#b9ae9b', '#a9a292', '#cfc8ba', '#8e8878',
  '#7d8893', '#69747f', '#94a0ab',
  '#a58a6d', '#8d7152',
];

interface Box { x: number; z: number; w: number; d: number; h: number; y: number; style: number; tint: Color; ry: number }

/**
 * Height of an OSM building. Tags win; where `height` implies under 2.5 m per storey the tag is
 * treated as wrong and the level count is used (Pragya Phase 1: 24 levels tagged 50 m).
 * Untagged buildings get a conservative size-based estimate and are reported as estimated.
 */
function osmHeight(b: Footprint): { h: number; src: string } {
  const byLevels = b.levels ? b.levels * 3.8 + 4 : null;
  if (b.heightSource === 'tag:height' && b.height) {
    if (b.levels && b.height / b.levels < 2.5) return { h: byLevels!, src: 'levels (height tag inconsistent)' };
    return { h: b.height, src: 'tag:height' };
  }
  if (byLevels) return { h: byLevels, src: 'tag:levels' };
  if (b.id === 922077120) return { h: 18, src: 'research: JNS School, 4 floors' };
  if (b.kind === 'train_station') return { h: 14, src: 'estimated (station)' };
  if (b.areaM2 < 400) return { h: 6, src: 'estimated (<400 m2)' };
  if (b.areaM2 < 2000) return { h: 12, src: 'estimated (<2000 m2)' };
  return { h: 16, src: 'estimated' };
}

/**
 * Neighbouring massing.
 *
 * 1. Every OpenStreetMap building footprint within 1.3 km, at its surveyed position and
 *    orientation (minimum-area rectangle of the polygon, scaled to preserve area).
 * 2. Illustrative infill ONLY inside OSM `landuse=construction` parcels that hold no mapped
 *    building yet: GIFT City is being built out, and those parcels are active sites. They are
 *    set back from the parcel edge and checked against the road raster, and flagged
 *    `illustrative` in the returned list.
 * No building is placed anywhere else, so nothing can stand on a road the OSM network does not know.
 */
export function buildBuildings(_rings: number): BuildingSet {
  const boxes: Box[] = [];
  const footprints: Obstacle[] = [];
  const placed: PlacedBuilding[] = [];
  const push = (b: Box) => boxes.push(b);
  const aabb = (cx: number, cz: number, w: number, d: number, ry: number) => {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2;
    return { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz };
  };

  const mass = (R: () => number, x: number, z: number, w: number, d: number, ry: number, h: number, style: number, tint: Color, podium: boolean) => {
    const podH = podium && h > 30 ? 6 + R() * 6 : 0;
    let sw = w, sd = d;
    if (podH > 0) {
      push({ x, z, w, d, h: podH, y: 0, style: RETAIL, tint: tint.clone().lerp(new Color('#c9c2b4'), 0.35), ry });
      push({ x, z, w: w + 0.9, d: d + 0.9, h: 1.0, y: podH, style: 9, tint: tint.clone().multiplyScalar(0.9), ry });
      sw = w * 0.82; sd = d * 0.82;
    }
    push({ x, z, w: sw, d: sd, h: h - podH, y: podH, style, tint, ry });
    push({ x, z, w: sw + 0.8, d: sd + 0.8, h: 1.2, y: h, style: 9, tint: tint.clone().multiplyScalar(0.88), ry });
    const nPlant = h > 40 ? 2 : h > 14 ? 1 : 0;
    for (let k = 0; k < nPlant; k++) {
      const pw = sw * (0.18 + R() * 0.2), pd = sd * (0.18 + R() * 0.2);
      const ox = (R() - 0.5) * (sw - pw) * 0.6, oz = (R() - 0.5) * (sd - pd) * 0.6;
      const c = Math.cos(ry), s2 = Math.sin(ry);
      push({ x: x + ox * c + oz * s2, z: z - ox * s2 + oz * c, w: pw, d: pd, h: 2.6 + R() * 3.4, y: h + 1.2, style: 9, tint: new Color('#8d9094'), ry });
    }
    const bb = aabb(x, z, w, d, ry);
    footprints.push({ ...bb, h });
  };

  // ---- 1. OSM footprints ----
  for (const b of FOOTPRINTS) {
    const R = rng(b.id % 2147483647);
    const r = orientedRect(b.pts);
    const fill = Math.min(1, b.areaM2 / Math.max(1, r.w * r.d));
    let k = Math.sqrt(Math.max(0.55, fill));
    // The minimum-area rectangle of an L- or wedge-shaped footprint overshoots the polygon. Where the
    // overshoot reaches a mapped carriageway, shrink the mass (never below 75% of its edge length)
    // rather than let it stand on the road; the polygon itself is not moved.
    const hitsRoad = (kk: number) => {
      const c = Math.cos(-r.ry), sn = Math.sin(-r.ry), hw = (r.w * kk) / 2, hd = (r.d * kk) / 2;
      for (let u = -hw; u <= hw + 1e-6; u += Math.max(1, hw / 12)) for (let v = -hd; v <= hd + 1e-6; v += Math.max(1, hd / 12)) {
        if (carriagewayClearance(r.cx + u * c - v * sn, r.cz + u * sn + v * c, 30) < 0.3) return true;
      }
      return false;
    };
    for (const k0 = k; hitsRoad(k) && k > k0 * 0.75; ) k -= 0.02;
    const { h, src } = osmHeight(b);
    const tall = h > 45;
    const style = b.kind === 'apartments' ? PUNCH : b.kind === 'commercial' ? (tall ? BAND : FIN) : h < 10 ? RETAIL : PRECAST;
    const tint = new Color(b.kind === 'commercial' ? WALLS[4 + Math.floor(R() * 3)] : WALLS[Math.floor(R() * 4)]);
    mass(R, r.cx, r.cz, r.w * k, r.d * k, r.ry, h, style, tint, b.kind === 'commercial' && tall);
    placed.push({ id: `osm:${b.id}`, name: b.name, source: 'osm', heightSource: src, cx: r.cx, cz: r.cz, w: r.w * k, d: r.d * k, ry: r.ry, h, polygon: b.pts });
  }

  // ---- 2. illustrative infill in empty construction parcels ----
  const RI = rng(55291);
  for (const a of AREAS) {
    if (a.kind !== 'construction' || a.areaM2 < 9000 || a.areaM2 > 120000) continue;
    if (FOOTPRINTS.some((b) => b.pts.some(([x, z]) => pointInPolygon(x, z, a.pts)))) continue;
    const box = orientedRect(a.pts);
    const c = Math.cos(-box.ry), s2 = Math.sin(-box.ry);
    // one or two blocks along the parcel's long axis
    const n = box.w * box.d > 30000 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const along = n === 1 ? 0 : (i ? 1 : -1) * box.w * 0.22;
      const x = box.cx + along * c, z = box.cz + along * s2;
      const w = Math.min(box.w / n - 26, 30 + RI() * 30), d = Math.min(box.d - 26, 22 + RI() * 24);
      if (w < 14 || d < 14) continue;
      // every corner, inset 4 m, must be inside the parcel and clear of roads and walks
      let ok = true;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const lx = (u * w) / 2, lz = (v * d) / 2;
        const px = x + lx * c - lz * s2, pz = z + lx * s2 + lz * c;
        if (!pointInPolygon(px, pz, a.pts) || occNear(px, pz, 8, OCC.CARRIAGEWAY | OCC.WALK | OCC.JUNCTION | OCC.BUILDING | OCC.PLOT)) ok = false;
      }
      if (!ok) continue;
      const h = 24 + Math.pow(RI(), 1.3) * 60;
      const style = [BAND, PUNCH, PRECAST, FIN][Math.floor(RI() * 4)];
      mass(RI, x, z, w, d, box.ry, h, style, new Color(WALLS[Math.floor(RI() * WALLS.length)]), h > 40);
      placed.push({ id: `infill:${a.id}:${i}`, name: '', source: 'illustrative', heightSource: 'illustrative', cx: x, cz: z, w, d, ry: box.ry, h, polygon: [] });
    }
  }

  const count = boxes.length;
  const geo = new BoxGeometry(1, 1, 1);
  const size = new Float32Array(count * 4);
  const tint = new Float32Array(count * 3);
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0 });
  const mesh = new InstancedMesh(geo, mat, count);
  const m4 = new Matrix4(), rot = new Matrix4();
  boxes.forEach((b, i) => {
    rot.makeRotationY(b.ry);
    m4.makeScale(b.w, b.h, b.d).premultiply(rot).setPosition(b.x, b.y + b.h / 2, b.z);
    mesh.setMatrixAt(i, m4);
    size.set([b.w, b.h, b.d, b.style], i * 4);
    tint.set([b.tint.r, b.tint.g, b.tint.b], i * 3);
  });
  geo.setAttribute('aSize', new InstancedBufferAttribute(size, 4));
  geo.setAttribute('aTint', new InstancedBufferAttribute(tint, 3));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // Create a group to hold both procedural and landmark geometry
  const group = new Group();
  group.name = 'GIFT_City_buildings';
  group.add(mesh);

  // Calculate stats
  const proceduralTris = count * 12; // each box has 12 triangles
  const drawCalls = 1;

  const uniforms = { uGlow: { value: 0 }, uLit: { value: 0.1 }, uNight: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = uniforms.uGlow;
    sh.uniforms.uLit = uniforms.uLit;
    sh.uniforms.uNight = uniforms.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aSize; attribute vec3 aTint;
varying vec2 vFUv; varying vec4 vInfo; varying vec3 vTint;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 nn = abs(normal);
  vec2 fuv; float side = 1.0;
  if (nn.y > 0.5) { side = 0.0; fuv = position.xz * aSize.xz; }
  else if (nn.x > 0.5) { fuv = vec2(position.z * aSize.z, (position.y + 0.5) * aSize.y); }
  else { fuv = vec2(position.x * aSize.x, (position.y + 0.5) * aSize.y); }
  vFUv = fuv;
  vInfo = vec4(aSize.w, side, fract(aSize.x*0.137 + aSize.z*0.071 + aSize.y*0.013), aSize.y);
  vTint = aTint;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vFUv; varying vec4 vInfo; varying vec3 vTint;
uniform float uGlow; uniform float uLit; uniform float uNight;
float bh(vec2 p){ p = fract(p*vec2(233.34,851.73)); p += dot(p,p+23.45); return fract(p.x*p.y); }
/* Band-limited step: the edge softens to exactly one pixel, so a facade never
   aliases into moire when the block is a few pixels wide. */
float aastep(float e, float x, float w){ return smoothstep(e - w, e + w, x); }`)
      .replace('#include <map_fragment>', `
float gmask = 0.0; float fade = 1.0; vec2 cell = vec2(0.0);
if (vInfo.y > 0.5) {
  float style = vInfo.x;
  vec2 bay;
  vec2 lo, hi;
  if (style < 0.5)      { bay = vec2(1.55, 3.85); lo = vec2(0.03, 0.30); hi = vec2(0.97, 0.95); }   // banded curtain wall
  else if (style < 1.5) { bay = vec2(3.40, 3.80); lo = vec2(0.28, 0.24); hi = vec2(0.72, 0.80); }   // punched window
  else if (style < 2.5) { bay = vec2(1.25, 60.0); lo = vec2(0.20, 0.01); hi = vec2(0.80, 0.99); }   // vertical fin
  else if (style < 3.5) { bay = vec2(2.60, 4.60); lo = vec2(0.05, 0.10); hi = vec2(0.95, 0.86); }   // retail / podium
  else                  { bay = vec2(2.20, 3.70); lo = vec2(0.16, 0.20); hi = vec2(0.84, 0.84); }   // precast grid
  if (style > 8.5) { // parapets, plant, masts: solid
    diffuseColor.rgb = vTint * 0.86;
  } else {
    vec2 q = vFUv / bay;
    vec2 fw = fwidth(q);
    // Below one bay per pixel the pattern carries no information: dissolve to the
    // area average instead of letting it shimmer.
    fade = 1.0 - smoothstep(0.30, 0.75, max(fw.x, fw.y));
    cell = floor(q);
    vec2 f = fract(q);
    vec2 w = max(fw * 0.6, vec2(0.012));
    vec2 e = vec2(aastep(lo.x, f.x, w.x) * (1.0 - aastep(hi.x, f.x, w.x)),
                  aastep(lo.y, f.y, w.y) * (1.0 - aastep(hi.y, f.y, w.y)));
    gmask = e.x * e.y;
    float cover = (hi.x - lo.x) * (hi.y - lo.y);
    float rnd = bh(cell + vInfo.z * 17.0);
    // Glass takes its colour from the sky it faces, which is why real curtain wall
    // reads lighter near the top of a facade and darker at its feet.
    vec3 gcol = ${fx('cityglass') ? 'mix(vec3(0.16,0.27,0.40), vec3(0.34,0.50,0.66), rnd)' : 'mix(vec3(0.085,0.135,0.185), vec3(0.26,0.37,0.47), rnd)'}
              * (0.72 + 0.56 * smoothstep(0.0, 1.0, f.y));
    vec3 wall = vTint * (0.93 + 0.07 * bh(cell * 1.7));${fx('cityglass') ? `
    // the renders show glass towers around the site, so banded and finned blocks carry blue-grey frames
    if (style < 0.5 || (style > 1.5 && style < 2.5)) wall = mix(wall, vec3(0.30, 0.40, 0.50) * (0.85 + 0.3 * vInfo.z), 0.65);` : ''}
    vec3 avg = mix(wall, mix(vec3(0.14,0.2,0.26), vec3(0.24,0.34,0.43), 0.5), cover);
    gmask *= fade;
    diffuseColor.rgb = mix(mix(wall, avg, 1.0 - fade), gcol, gmask);
    // soot and shade at street level
    float ground = 1.0 - smoothstep(0.0, 6.0, vFUv.y);
    diffuseColor.rgb *= 1.0 - 0.30 * ground;
  }
} else {
  // Roofs: grey membrane and gravel, never the wall colour - a tinted roof is the
  // fastest way to make a block read as an untextured box.
  float rn = bh(floor(vFUv * 0.22) + vInfo.z * 7.0);
  diffuseColor.rgb = mix(vec3(0.255,0.258,0.250), vec3(0.345,0.340,0.322), rn)
                   * (0.9 + 0.2 * bh(floor(vFUv * 1.1)));
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.80, 0.10, gmask);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = gmask * 0.6;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vInfo.y > 0.5 && gmask > 0.45) {
  // Lit floors cluster: offices light up by floor plate, not by random window.
  float floorRnd = bh(vec2(cell.y, vInfo.z * 31.0));
  float winRnd = bh(cell * 1.37 + vInfo.z * 41.0);
  float on = step(1.0 - uLit, mix(winRnd, floorRnd, 0.45)) * uGlow;
  float tone = bh(cell + 9.0);
  totalEmissiveRadiance += mix(vec3(1.0,0.76,0.48), vec3(0.78,0.86,1.0), step(0.82, tone))
                         * on * (0.28 + 0.34 * tone) * fade;
}`);
  };

  return {
    group,
    mesh,
    obstacles: footprints,
    footprints,
    uniforms,
    placed,
    stats: {
      proceduralTris, landmarkTris: 0, totalDrawCalls: drawCalls,
      osm: placed.filter((p) => p.source === 'osm').length, illustrative: placed.filter((p) => p.source === 'illustrative').length,
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      mesh.dispose();
    },
  };
}
