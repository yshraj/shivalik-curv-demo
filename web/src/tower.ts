import {
  Color, Group, Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { TOWER } from './config';
import { mark } from './perf';

export interface Tower {
  group: Group;
  glass: MeshPhysicalMaterial;
  /** 0.15 at rest, up to 0.45 during the scroll reveal. Brightens rooms; the glass never becomes transparent. */
  setInteriorMix(v: number): void;
  setNight(glow: number, wash: number, washColor: Color): void;
}

const GLB_URL = `${import.meta.env.BASE_URL}models/curv.glb`;
const DRACO_PATH = `${import.meta.env.BASE_URL}draco/`;

// One decoder for the page: disposing it immediately after a load aborts the
// worker's own wasm fetch, which shows up as a failed request in the console.
let draco: DRACOLoader | null = null;
const getDraco = () => (draco ??= new DRACOLoader().setDecoderPath(DRACO_PATH));
/** Start fetching the decoder script and wasm now, so they arrive while the model is still downloading. */
export function warmDecoder() { getDraco().preload(); }
interface Prefetch { p: Promise<Response>; abort(): void }
/** The model request started by the inline script in index.html. It can be taken only once. */
function takePrefetch(): Promise<Response> | null {
  const w = window as unknown as { __curvGlb?: Prefetch };
  const pf = w.__curvGlb;
  w.__curvGlb = undefined;
  return pf ? pf.p : null;
}
/** Download with byte progress. Reads the body stream so progress is real, not interpolated. */
async function download(onProgress: (f: number) => void, signal: AbortSignal | undefined, early: Promise<Response> | null): Promise<ArrayBuffer> {
  let res: Response;
  try { res = early ? await early : await fetch(GLB_URL, { signal }); } catch (e) { if (signal?.aborted) throw e; res = await fetch(GLB_URL, { signal }); }
  if (!res.ok) throw new Error(`curv.glb ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) { const b = await res.arrayBuffer(); onProgress(1); return b; }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    // content-length is the encoded size; decoded bytes may exceed it, so never report completion from the stream
    if (total) onProgress(Math.min(0.99, got / total));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  onProgress(1);
  return out.buffer;
}
async function loadOnce(onProgress: (f: number) => void, signal: AbortSignal | undefined, early: Promise<Response> | null) {
  const buf = await download(onProgress, signal, early);
  mark('glb-downloaded');
  const loader = new GLTFLoader().setDRACOLoader(getDraco());
  const gltf = await loader.parseAsync(buf, `${import.meta.env.BASE_URL}models/`);
  mark('glb-parsed');
  return gltf.scene;
}
/**
 * Load with bounded retries and backoff. Rejects after the last attempt so the UI can offer a manual retry.
 * `onProgress` receives 0..1 for the download only; parsing has no measurable fraction and is reported by the caller.
 */
export async function loadTower(onProgress: (f: number) => void, attempts = 3, signal?: AbortSignal): Promise<Tower> {
  let last: unknown;
  let early = takePrefetch();
  for (let i = 0; i < attempts; i++) {
    try {
      const root = await loadOnce(onProgress, signal, early);
      const t = build(root);
      mark('tower-built');
      return t;
    } catch (e) {
      last = e;
      early = null;
      if (signal?.aborted) throw e;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw last;
}
/** Shared GLSL: world position, and a one-pixel-wide line used for the mullion grid. */
const COMMON = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNor;
float h21(vec2 p){ p = fract(p*vec2(233.34,851.73)); p += dot(p,p+23.45); return fract(p.x*p.y); }
float gridLine(float x, float period, float width){
  float q = x / period;
  float d = abs(fract(q) - 0.5) * period;
  float w = max(fwidth(x) * 0.6, 0.004);
  return 1.0 - smoothstep(width - w, width + w, d);
}`;

const WPOS_VERT = (sh: { vertexShader: string }) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vWPos = (modelMatrix * vec4(position,1.0)).xyz;
vWNor = normalize(mat3(modelMatrix) * objectNormal);`);
};

function build(root: Group): Tower {
  const u = {
    uGlow: { value: 0 },
    uInteriorMix: { value: 0.15 },
    uWash: { value: 0 },
    uWashCol: { value: new Color('#ffe7c6') },
  };
  const F2F = TOWER.floorToFloor.toFixed(3);
  const CX = TOWER.cx.toFixed(2), CZ = TOWER.cz.toFixed(2);

  /**
   * The white exoskeleton. At night the references do not show it emitting light -
   * it is washed from below by the podium uplighting, so the glow has to fall off
   * with height and keep a warm cast, or the tower reads as a lit cage.
   */
  const frame = new MeshStandardMaterial({ color: new Color('#eeece6'), roughness: 0.48, metalness: 0.02 });
  frame.onBeforeCompile = (sh) => {
    sh.uniforms.uWash = u.uWash;
    sh.uniforms.uWashCol = u.uWashCol;
    sh.uniforms.uGlow = u.uGlow;
    WPOS_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWash; uniform vec3 uWashCol; uniform float uGlow;${COMMON}`)
      // Painted concrete at night is not white: it is a mid-grey lit by a few lamps.
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - 0.52 * uGlow;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // Podium and landscape uplighting: bright at the base, almost gone by the crown,
  // with a thin rim where a band's soffit faces down into the light.
  float up = exp(-max(vWPos.y, 0.0) / 46.0);
  float soffit = clamp(-vWNor.y, 0.0, 1.0);
  totalEmissiveRadiance += uWashCol * uWash * (0.04 + 0.34 * up) * (0.55 + 0.75 * soffit);
}`);
  };

  /**
   * Vision glass. c012 shows a reflective silver-blue that goes near-black against a
   * dark sky, so most of what is seen is the environment, not the albedo; and it is
   * divided by secondary mullions at roughly 1.45 m, which v2 recorded as absent.
   */
  // v5 / iteration 1: the glass is OPAQUE. v4 used transparent + opacity 0.9 (0.4 mid-scroll),
  // which showed trees and sky straight through the lower floors. Real curtain wall is a
  // coated mirror with a dim room behind it, so the room is drawn in the shader
  // (interior mapping) and mixed with the Fresnel reflection, never with the scene behind.
  // ior 1.8 gives normal-incidence reflectance F0 ~ 0.08 (coated low-e is 0.08 to 0.15);
  // specularColor tints the reflection blue-grey. Both are ESTIMATED against the INI renders.
  const glass = new MeshPhysicalMaterial({
    color: new Color('#2b4670'), roughness: 0.05, metalness: 0,
    ior: 1.8, specularIntensity: 1, specularColor: new Color('#c4d6ea'),
    transparent: false, opacity: 1, depthWrite: true, envMapIntensity: 2.3,
  });
  glass.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = u.uGlow;
    sh.uniforms.uInteriorMix = u.uInteriorMix;
    WPOS_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uGlow; uniform float uInteriorMix;${COMMON}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
// Declared at main() scope on purpose: the roughness and emissive chunks below reuse them.
float cvAng = atan(vWPos.z - (${CZ}), vWPos.x - (${CX}));
float cvArc = cvAng * 28.0;                       // arc length round the curve, metres
// Mullions every 1.45 m. Rooms are 4.35 m = 3 bays and their seams are shifted onto a
// mullion line (lines sit at 0.725 + 1.45 k), so no room edge is ever visible mid-pane.
float cvMull = gridLine(cvArc, 1.45, 0.030);
float cvTran = gridLine(vWPos.y - 0.9, ${F2F}, 0.055);
float cvLines = clamp(cvMull + cvTran, 0.0, 1.0);
float cvFlF = (vWPos.y - 0.9) / ${F2F};
float cvFl = floor(cvFlF);
float cvLv = (cvFlF - cvFl) * ${F2F};              // metres above the floor line
float cvRoomU = (cvArc - 0.725) / 4.35;
float cvBay = floor(cvRoomU);
float cvLu = fract(cvRoomU) * 4.35;                // metres along the room
// Spandrel: opaque dark panel over the slab edge (bottom 0.8 m) and the ceiling void (top 0.45 m).
// ESTIMATED sizes; tuned against the INI renders.
float cvSpan = 1.0 - smoothstep(0.78, 0.82, cvLv) * (1.0 - smoothstep(${F2F} - 0.47, ${F2F} - 0.43, cvLv));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.085, 0.13), cvSpan);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.05, 0.058), cvLines * 0.85);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.4, cvSpan);
roughnessFactor = mix(roughnessFactor, 0.55, cvLines);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // ---- room behind the glass (interior mapping, three planes tested per pixel) ----
  vec3 nh = normalize(vec3(vWNor.x, 0.0, vWNor.z));
  vec3 tg = normalize(cross(nh, vec3(0.0, 1.0, 0.0)));
  vec3 rd = normalize(vWPos - cameraPosition);               // camera to surface
  float dx = dot(rd, tg), dy = rd.y, dz = max(dot(rd, -nh), 0.02); // dz > 0 goes into the building
  vec3 p0 = vec3(cvLu, cvLv, 0.0);
  float tx = (dx > 0.0 ? 4.35 - p0.x : -p0.x) / (abs(dx) > 1e-4 ? dx : 1e-4);
  float ty = (dy > 0.0 ? ${F2F} - p0.y : -p0.y) / (abs(dy) > 1e-4 ? dy : 1e-4);
  float tz = 7.0 / dz;
  float t = min(min(tx, ty), tz);
  // 1 = ceiling fixtures, then back wall, side walls, floor
  float surf = (t == ty && dy > 0.0) ? 1.0 : (t == tz ? 0.62 : (t == ty ? 0.2 : 0.45));

  // occupancy: a floor is either active or not (28%), bays inside an active floor are mostly on (70%): about 21% of rooms lit.
  // Matches the 15 to 25% lit share and floor clustering in curv_night_blue_hour_trails_025.jpg.
  float rf = h21(vec2(cvFl, 3.0));
  float rb = h21(vec2(cvBay + 40.0, cvFl + 9.0));
  float fAct = step(rf, 0.28);
  float on = mix(step(rb, 0.05), step(rb, 0.70), fAct);
  float jit = 0.7 + 0.6 * h21(vec2(cvBay + cvFl * 3.1, 7.0));
  // 3000 to 3500 K warm, about 10% at 4500 K
  vec3 lc = mix(vec3(1.0, 0.76, 0.5), vec3(0.88, 0.92, 1.0), step(0.90, h21(vec2(cvFl + 5.0, cvBay))));
  vec3 tint = mix(vec3(0.82, 0.8, 0.76), vec3(0.7, 0.74, 0.8), h21(vec2(cvBay, cvFl + 2.0)));

  // fixtures are bright, so the ceiling reads as a crisp light band at the top of a lit window
  float lights = on * uGlow * jit * 0.95;
  vec3 room = tint * surf * (lights * lc + 0.035 * uGlow)            // artificial light + faint base glow
            + tint * surf * 0.35 * uInteriorMix;                       // daylight from the far side, scroll reveal lifts it

  // Schlick Fresnel: what is not reflected is what the room contributes
  vec3 nv3 = normalize(cameraPosition - vWPos);
  float nv = clamp(dot(nv3, normalize(vec3(vWNor.x, vWNor.y * 0.2, vWNor.z))), 0.0, 1.0);
  float fres = 0.08 + 0.92 * pow(1.0 - nv, 5.0);
  totalEmissiveRadiance += room * (1.0 - fres) * (1.0 - cvLines) * (1.0 - cvSpan);
}`);
  };

  const mats: Record<string, Material> = {
    CURV_Slab: new MeshStandardMaterial({ color: new Color('#8f8c84'), roughness: 0.84, metalness: 0 }),
    CURV_Core: new MeshStandardMaterial({ color: new Color('#5e5d57'), roughness: 0.9, metalness: 0 }),
    CURV_Frame_White: frame,
    CURV_Frame_DarkMetal: new MeshStandardMaterial({ color: new Color('#2f343a'), roughness: 0.46, metalness: 0.55 }),
    CURV_Paving: new MeshStandardMaterial({ color: new Color('#b0aba0'), roughness: 0.86, metalness: 0 }),
    CURV_Accent_Warm: new MeshStandardMaterial({ color: new Color('#9c4a24'), roughness: 0.5, metalness: 0.1 }),
    CURV_Roof: new MeshStandardMaterial({ color: new Color('#a2a19b'), roughness: 0.72, metalness: 0 }),
    CURV_Sculpture: new MeshStandardMaterial({ color: new Color('#c7cad0'), roughness: 0.16, metalness: 1, envMapIntensity: 2.2 }),
    CURV_Glass: glass,
  };
  for (const [k, v] of Object.entries(mats)) v.name = k;

  const group = new Group();
  group.name = 'CURV';
  const nodes: Object3D[] = [];
  root.traverse((o) => nodes.push(o));
  for (const o of nodes) {
    const m = o as Mesh;
    if (!m.isMesh) continue;
    const src = Array.isArray(m.material) ? m.material[0] : m.material;
    const rep = mats[src.name];
    if (rep) { m.material = rep; src.dispose(); }
    // opaque glass is a solid surface now, so the tower casts a solid shadow
    m.castShadow = true;
    m.receiveShadow = true;
  }

  // v4 gave the slab and core their own emissive, which glowed through the glass and doubled
  // every lit bay. The interior layer in the glass shader carries all interior light now.
  group.add(root);

  return {
    group, glass,
    setInteriorMix(v: number) { u.uInteriorMix.value = v; },
    setNight(glow: number, wash: number, washColor: Color) {
      u.uGlow.value = glow;
      u.uWash.value = wash;
      u.uWashCol.value.copy(washColor);
    },
  };
}
