import {
  BoxGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial,
} from 'three';
import { blockKind, blockRect, hash2, rng, useLegacyGrid } from './ground';
import { buildLandmarks, LANDMARKS, placeAtBearing, type LandmarkSet } from './site/landmarks';

export interface Obstacle { x0: number; x1: number; z0: number; z1: number; h: number }

export interface BuildingSet {
  group: Group;
  mesh: InstancedMesh;
  obstacles: Obstacle[];
  uniforms: { uGlow: { value: number }; uLit: { value: number }; uNight: { value: number } };
  footprints: Obstacle[];
  landmarks: LandmarkSet | null;
  stats: { proceduralTris: number; landmarkTris: number; totalDrawCalls: number };
  dispose(): void;
}

/**
 * Facade archetypes. Each one is a different real curtain-wall family, because a
 * skyline of one repeated facade is the single clearest tell of a procedural city.
 * See `07_lighting/curv_night_blue_hour_trails_025.jpg`, where five neighbours are
 * visible and no two share a facade system.
 */
/** Block height caps that keep the scroll path's sightlines to the tower open. */
const SIGHTLINE: Record<string, number> = {
  '0,1': 15, '0,2': 17, '1,0': 18, '1,1': 21, '-1,0': 20, '-1,1': 22, '0,-1': 24,
};

const BAND = 0, PUNCH = 1, FIN = 2, RETAIL = 3, PRECAST = 4;

/** Palette read off the reference renders: warm limestone, bronze, pale concrete, blue-grey glass. */
const WALLS = [
  '#b9ae9b', '#a9a292', '#cfc8ba', '#8e8878', // stone / precast
  '#7d8893', '#69747f', '#94a0ab', // grey curtain-wall frame
  '#a58a6d', '#8d7152', // bronze / terracotta
];

/**
 * Check if a position is near a real landmark (to avoid overlap).
 */
function isNearLandmark(x: number, z: number, margin = 80): boolean {
  for (const lm of LANDMARKS) {
    const pos = placeAtBearing(lm.bearing, lm.distance);
    const dist = Math.hypot(x - pos.x, z - pos.z);
    if (dist < margin) return true;
  }
  return false;
}

interface Box { x: number; z: number; w: number; d: number; h: number; y: number; style: number; tint: Color; ry: number }

/**
 * Illustrative neighbouring massing. The road grid is ours, not surveyed; what is
 * modelled from the references is the *character* of GIFT City's DTA blocks:
 * mid-rise Grade-A offices on podiums, a few taller curtain-wall towers, rooftop
 * plant enclosures and parapets.
 */
export function buildBuildings(rings: number): BuildingSet {
  const boxes: Box[] = [];
  const footprints: Obstacle[] = [];
  const push = (b: Box) => boxes.push(b);

  for (let j = -rings; j <= rings; j++) {
    for (let k = -rings; k <= rings; k++) {
      const kind = blockKind(j, k);
      if (kind === 'plaza' || kind === 'park') continue;
      const b = blockRect(j, k);
      const R = rng(Math.floor(hash2(j, k) * 1e9));
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const dist = Math.hypot(cx, cz);

      // Skip blocks that overlap with real landmarks (H1)
      if (!useLegacyGrid && isNearLandmark(cx, cz, 90)) continue;

      const bw = b.x1 - b.x0 - 20, bd = b.z1 - b.z0 - 20;
      const n = kind === 'low' ? 1 : R() < 0.5 ? 2 : 1;

      for (let i = 0; i < n; i++) {
        let w = Math.min(bw, 34 + R() * 26), d = Math.min(bd, 34 + R() * 26);
        let x = cx, z = cz;
        if (n === 2) {
          const alongX = bw > bd;
          if (alongX) { w = Math.min(w, bw / 2 - 9); x = cx + (i ? 1 : -1) * (bw / 4 + 4); }
          else { d = Math.min(d, bd / 2 - 9); z = cz + (i ? 1 : -1) * (bd / 4 + 4); }
        }
        x += (R() - 0.5) * 7; z += (R() - 0.5) * 7;

        let h: number;
        if (kind === 'low') { w = Math.min(bw, 66 + R() * 48); d = Math.min(bd, 56 + R() * 38); h = 15 + R() * 13; }
        else {
          const cap = dist < 300 ? 74 : dist < 560 ? 96 : 112;
          h = 28 + Math.pow(R(), 1.35) * (cap - 28);
          if (dist > 460 && R() < 0.08) h = Math.min(118, h + 26);
        }
        // Hero sightline: the establishing camera sits SE of the tower across the ring
        // road, so the two blocks it looks over stay low (reference 001 framing).
        // The establishing and approach cameras run along the ring roads SE of the
        // tower; these blocks are what they look across, so they stay low-rise.
        const capBlock = SIGHTLINE[`${j},${k}`];
        if (capBlock !== undefined) h = Math.min(h, capBlock);

        const style = kind === 'low'
          ? (R() < 0.5 ? RETAIL : PUNCH)
          : [BAND, BAND, PUNCH, FIN, PRECAST, BAND][Math.floor(R() * 6)];
        const tint = new Color(WALLS[Math.floor(R() * WALLS.length)]);
        const ry = (R() - 0.5) * 0.06; // surveyed grids are never perfectly square

        // podium
        const podH = kind === 'low' || h < 24 ? 0 : 7 + R() * 9;
        if (podH > 0) {
          const pw = Math.min(bw + 8, w + 9 + R() * 8), pd = Math.min(bd + 8, d + 9 + R() * 8);
          push({ x, z, w: pw, d: pd, h: podH, y: 0, style: RETAIL, tint: tint.clone().lerp(new Color('#c9c2b4'), 0.35), ry });
          footprints.push({ x0: x - pw / 2, x1: x + pw / 2, z0: z - pd / 2, z1: z + pd / 2, h: podH });
          // podium parapet rim
          push({ x, z, w: pw + 0.9, d: pd + 0.9, h: 1.0, y: podH, style: 9, tint: tint.clone().multiplyScalar(0.9), ry });
        }

        // shaft, sometimes with a setback
        const setback = h > 60 && R() < 0.45;
        const h1 = setback ? podH + (h - podH) * (0.52 + R() * 0.2) : h;
        push({ x, z, w, d, h: h1 - podH, y: podH, style, tint, ry });
        footprints.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h });
        if (setback) {
          const sw = w * (0.72 + R() * 0.14), sd = d * (0.72 + R() * 0.14);
          const sx = x + (w - sw) * 0.5 * (R() < 0.5 ? -1 : 1) * 0.6;
          push({ x: sx, z, w: sw, d: sd, h: h - h1, y: h1, style, tint, ry });
          push({ x: sx, z, w: sw + 0.8, d: sd + 0.8, h: 1.1, y: h1 + (h - h1), style: 9, tint: tint.clone().multiplyScalar(0.88), ry });
        } else {
          // parapet rim: the thin lip that stops a roof reading as a cut-off box
          push({ x, z, w: w + 0.8, d: d + 0.8, h: 1.2, y: h, style: 9, tint: tint.clone().multiplyScalar(0.88), ry });
        }

        // rooftop plant: one or two enclosures plus, occasionally, a mast
        const top = h + 1.2;
        const nPlant = h > 40 ? 1 + (R() < 0.5 ? 1 : 0) : R() < 0.4 ? 1 : 0;
        for (let pI = 0; pI < nPlant; pI++) {
          const pw = w * (0.2 + R() * 0.26), pd = d * (0.2 + R() * 0.26);
          push({
            x: x + (R() - 0.5) * (w - pw) * 0.7, z: z + (R() - 0.5) * (d - pd) * 0.7,
            w: pw, d: pd, h: 2.6 + R() * 4.2, y: top, style: 9, tint: new Color('#8d9094'), ry,
          });
        }
        if (h > 70 && R() < 0.35) push({ x, z, w: 0.6, d: 0.6, h: 8 + R() * 9, y: top, style: 9, tint: new Color('#6c7076'), ry });
      }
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

  // Build real landmarks (H1) - only for real site geometry, not legacy grid
  let landmarkSet: LandmarkSet | null = null;
  let landmarkTris = 0;
  if (!useLegacyGrid) {
    landmarkSet = buildLandmarks();
    landmarkTris = landmarkSet.triangleCount;
  }

  // Create a group to hold both procedural and landmark geometry
  const group = new Group();
  group.name = 'GIFT_City_buildings';
  group.add(mesh);
  if (landmarkSet) {
    group.add(landmarkSet.group);
  }

  // Calculate stats
  const proceduralTris = count * 12; // each box has 12 triangles
  const drawCalls = 1 + (landmarkSet ? 4 : 0); // 1 for instanced mesh + up to 4 for landmark materials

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
    vec3 gcol = mix(vec3(0.085,0.135,0.185), vec3(0.26,0.37,0.47), rnd)
              * (0.72 + 0.56 * smoothstep(0.0, 1.0, f.y));
    vec3 wall = vTint * (0.93 + 0.07 * bh(cell * 1.7));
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
    landmarks: landmarkSet,
    stats: {
      proceduralTris: proceduralTris,
      landmarkTris: landmarkTris,
      totalDrawCalls: drawCalls,
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      mesh.dispose();
      landmarkSet?.dispose();
    },
  };
}
