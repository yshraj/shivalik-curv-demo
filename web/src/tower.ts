import {
  Color, Group, Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, ShaderChunk, Texture, Vector3, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { TOWER } from './config';
import { mark } from './perf';
import { fx, glassVariant as GV } from './fx';
import { slabY, TOWER_PARAMS } from './towerParams';
import { TowerShadow } from './towershadow';
import { GLAZING_DECL, GLAZING_MAP, GLAZING_REFLECT, GLAZING_ROOM } from './glazing';
import { applyBake, bakeModelUrl } from './bake';
import { getTextureManager } from './textures';
import { detectQuality } from './config';

export interface Tower {
  group: Group;
  glass: MeshPhysicalMaterial;
  /** 0.15 at rest, up to 0.45 during the scroll reveal. Brightens rooms; the glass never becomes transparent. */
  setInteriorMix(v: number): void;
  setNight(glow: number, wash: number, washColor: Color): void;
  /** Sun direction (towards the sun) and how golden the light is (0..1): glazing tint and the fitted shadow. */
  setSun(renderer: WebGLRenderer, dir: Vector3, gold: number): void;
  /** Sky and city reflection maps for the glass, and how far to blend towards the city one (0..1). */
  setReflection(sky: Texture, city: Texture | null, mix: number, intensity: number): void;
}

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
  try { res = early ? await early : await fetch(bakeModelUrl(), { signal }); } catch (e) { if (signal?.aborted) throw e; res = await fetch(bakeModelUrl(), { signal }); }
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
  const quality = detectQuality();
  const u = {
    uGlow: { value: 0 },
    uInteriorMix: { value: 0.15 },
    uInteriorDetail: { value: quality.interiorDetail ? 1 : 0 },
    uWash: { value: 0 },
    uWashCol: { value: new Color('#ffe7c6') },
    uProbe: { value: null as Texture | null },
    uProbeMix: { value: 0 },
    uSunW: { value: new Vector3(0, 1, 0) },
    uGold: { value: 0 },
  };
  const F2F = TOWER.floorToFloor.toFixed(3);
  const CX = TOWER.cx.toFixed(2), CZ = TOWER.cz.toFixed(2);

  /**
   * The white exoskeleton. At night the references do not show it emitting light -
   * it is washed from below by the podium uplighting, so the glow has to fall off
   * with height and keep a warm cast, or the tower reads as a lit cage.
   */
  // ?fx=exomat: a slightly warmer, darker, rougher white for the exoskeleton (test only, default off)
  // ?fx=pbr: use PBR textures from Poly Haven/AmbientCG for realistic concrete surface
  const usePBR = fx('pbr');
  const frame = new MeshStandardMaterial(fx('exomat')
    ? { color: new Color('#d9d5cc'), roughness: 0.6, metalness: 0.0 }
    : { color: new Color('#dedbd3'), roughness: 0.55, metalness: 0.0 });
  
  // PBR texture uniforms (loaded async, null until ready)
  const pbrU = {
    uConcreteColor: { value: null as Texture | null },
    uConcreteNormal: { value: null as Texture | null },
    uConcreteRoughness: { value: null as Texture | null },
    uPBRReady: { value: 0 },  // 0 until textures are loaded
  };
  
  // Load PBR textures async if enabled
  if (usePBR) {
    const q = detectQuality();
    const mgr = getTextureManager(q);
    mgr.load('concrete', 0.25).then((set) => {
      pbrU.uConcreteColor.value = set.color;
      pbrU.uConcreteNormal.value = set.normal;
      pbrU.uConcreteRoughness.value = set.roughness;
      pbrU.uPBRReady.value = 1;
      frame.needsUpdate = true;
    }).catch((err) => console.warn('PBR concrete textures failed to load:', err));
  }
  
  frame.customProgramCacheKey = () => `curv-frame-${+fx('facade')}${+fx('frame')}${+fx('exomat')}${+usePBR}`;
  frame.onBeforeCompile = (sh) => {
    sh.uniforms.uWash = u.uWash;
    sh.uniforms.uWashCol = u.uWashCol;
    sh.uniforms.uGlow = u.uGlow;
    if (usePBR) {
      sh.uniforms.uConcreteColor = pbrU.uConcreteColor;
      sh.uniforms.uConcreteNormal = pbrU.uConcreteNormal;
      sh.uniforms.uConcreteRoughness = pbrU.uConcreteRoughness;
      sh.uniforms.uPBRReady = pbrU.uPBRReady;
    }
    WPOS_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWash; uniform vec3 uWashCol; uniform float uGlow;${COMMON}${usePBR ? `
uniform sampler2D uConcreteColor;
uniform sampler2D uConcreteNormal;
uniform sampler2D uConcreteRoughness;
uniform float uPBRReady;` : ''}${fx('facade') ? `\nfloat cvVnF(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }` : ''}`)
      // Painted concrete at night is not white: it is a mid-grey lit by a few lamps.
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - ${fx('frame') ? '0.46' : '0.52'} * uGlow;${usePBR ? `
{
  // PBR concrete texture - triplanar mapping using world position
  // 4m tile size for architectural scale
  vec2 cUvXZ = vWPos.xz * 0.25;
  vec2 cUvXY = vWPos.xy * 0.25;
  vec2 cUvYZ = vWPos.yz * 0.25;
  
  // Triplanar blend weights
  vec3 blendW = abs(vWNor);
  blendW = max(blendW - 0.2, 0.0);
  blendW /= (blendW.x + blendW.y + blendW.z);
  
  if (uPBRReady > 0.5) {
    vec3 kG = vec3(0.333);
    float fine = dot(texture2D(uConcreteColor, cUvXZ).rgb, kG) * blendW.y + dot(texture2D(uConcreteColor, cUvXY).rgb, kG) * blendW.z + dot(texture2D(uConcreteColor, cUvYZ).rgb, kG) * blendW.x;
    float coarse = dot(texture2D(uConcreteColor, cUvXZ * 0.17).rgb, kG) * blendW.y + dot(texture2D(uConcreteColor, cUvXY * 0.17).rgb, kG) * blendW.z + dot(texture2D(uConcreteColor, cUvYZ * 0.17).rgb, kG) * blendW.x;
    float mean = dot(textureLod(uConcreteColor, vec2(0.5), 12.0).rgb, kG);
    diffuseColor.rgb *= clamp(1.0 + (fine - mean) * 0.16 + (coarse - mean) * 0.2, 0.9, 1.08);
  }
}` : ''}${fx('facade') ? `
{
  // V7: cast concrete. Soft mottling at two scales, faint vertical rain streaks and a slightly dirtier base
  float m1 = cvVnF(vWPos.xz * 0.9 + vWPos.y * 0.35), m2 = cvVnF(vWPos.xz * 3.3 + vWPos.y * 1.3 + 7.0);
  float st = cvVnF(vec2((vWPos.x + vWPos.z) * 1.7, vWPos.y * 0.07));
  float dirt = 1.0 - smoothstep(0.0, 26.0, vWPos.y);
  diffuseColor.rgb *= 0.92 + 0.09 * m1 + 0.05 * m2;
  diffuseColor.rgb *= 1.0 - 0.07 * smoothstep(0.5, 0.9, st) - 0.08 * dirt * (0.4 + 0.6 * m2);
  // ring beams: rain runs from the top arris, and precast panel joints every two glazing bays
  float fy = fract((vWPos.y - ${(TOWER_PARAMS.groundHeight - TOWER_PARAMS.floorToFloor).toFixed(3)}) / ${F2F}) * ${F2F};
  float down = ${F2F} - fy;                                   // metres below the slab top
  float onBeam = step(down, ${TOWER_PARAMS.ringBeamDepth.toFixed(3)}) * (1.0 - step(0.5, abs(vWNor.y)));
  float arcC = atan(vWPos.z, vWPos.x) * 28.0;
  float near = 1.0 - smoothstep(0.02, 0.12, fwidth(arcC));
  float run = smoothstep(0.55, 0.85, cvVnF(vec2(arcC * 5.0, floor(vWPos.y / ${F2F}) * 7.0)));
  diffuseColor.rgb *= 1.0 - onBeam * run * 0.16 * (1.0 - smoothstep(0.1, 1.1, down));
  diffuseColor.rgb *= 1.0 - onBeam * near * 0.35 * gridLine(arcC, 2.9, 0.012);
}` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>${usePBR ? `
{
  // PBR roughness texture - triplanar blend
  vec2 cUvXZ = vWPos.xz * 0.25;
  vec2 cUvXY = vWPos.xy * 0.25;
  vec2 cUvYZ = vWPos.yz * 0.25;
  vec3 blendW = abs(vWNor);
  blendW = max(blendW - 0.2, 0.0);
  blendW /= (blendW.x + blendW.y + blendW.z);
  
  if (uPBRReady > 0.5) {
    float rXZ = texture2D(uConcreteRoughness, cUvXZ).r;
    float rXY = texture2D(uConcreteRoughness, cUvXY).r;
    float rYZ = texture2D(uConcreteRoughness, cUvYZ).r;
    float cRough = rXZ * blendW.y + rXY * blendW.z + rYZ * blendW.x;
    // Blend with base roughness - subtle modulation
    roughnessFactor = mix(roughnessFactor, cRough, 0.5);
  }
}` : ''}${fx('facade') ? `
roughnessFactor = clamp(roughnessFactor + (cvVnF(vWPos.xz * 2.1 + vWPos.y * 0.9) - 0.5) * 0.22, 0.2, 1.0);` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${usePBR ? `
{
  // PBR normal texture - triplanar blend for concrete surface detail
  vec2 cUvXZ = vWPos.xz * 0.25;
  vec2 cUvXY = vWPos.xy * 0.25;
  vec2 cUvYZ = vWPos.yz * 0.25;
  vec3 blendW = abs(vWNor);
  blendW = max(blendW - 0.2, 0.0);
  blendW /= (blendW.x + blendW.y + blendW.z);
  
  if (uPBRReady > 0.5) {
    vec3 nXZ = texture2D(uConcreteNormal, cUvXZ).xyz * 2.0 - 1.0;
    vec3 nXY = texture2D(uConcreteNormal, cUvXY).xyz * 2.0 - 1.0;
    vec3 nYZ = texture2D(uConcreteNormal, cUvYZ).xyz * 2.0 - 1.0;
    // tangent-space slopes swizzled into each projection's world axes, then to view space
    vec3 cNorm = vec3(nXZ.x, 0.0, nXZ.y) * blendW.y + vec3(nXY.x, nXY.y, 0.0) * blendW.z + vec3(0.0, nYZ.x, nYZ.y) * blendW.x;
    
    // Fade out at distance to prevent aliasing
    float fade = 1.0 - smoothstep(50.0, 150.0, length(vWPos - cameraPosition));
    // Apply normal perturbation - subtle
    normal = normalize(normal + mat3(viewMatrix) * cNorm * 0.3 * fade);
  }
}` : ''}${fx('facade') ? `
{
  // fine casting texture as a bump: derivatives of a world-space height, faded out with distance by the fwidth term
  float hh = cvVnF(vWPos.xz * 11.0 + vWPos.y * 4.0) * 0.6 + cvVnF(vWPos.xz * 37.0 + vWPos.y * 14.0) * 0.4;
  vec2 dh = vec2(dFdx(hh), dFdy(hh));
  float fade = 1.0 - smoothstep(0.35, 1.0, length(fwidth(vWPos)) * 40.0);
  normal = normalize(normal - 0.35 * fade * (vec3(dh.x, dh.y, 0.0)));
}` : ''}`)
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
  // Exterior-realism variants (?glass=a|b|c|d). `a` is the V8 material above. `b`+ model coated low-e glass:
  // clear glass F0 is 0.04 (ior 1.5); the coating lifts normal-incidence reflectance to about 0.14, and
  // Fresnel then drives it to 1 at grazing angles. The albedo is a dark neutral blue-grey (what is
  // transmitted into a dim room), not a saturated blue: colour comes from the reflected sky and city.
  // Variant c and d: the ring beam above each floor projects ~0.5 m in front of the glass, so it shades the sky the
  // glass reflects just below its soffit. Strength follows the outset, decay length follows the beam depth (both from
  // curv_params.json). Mullion and transom caps are excluded: they are already drawn as lines.
  const BEAM_OCC = `
  {
    float cvBeamD = ${F2F} - cvLv;                          // metres below the slab above
    float cvBeamOcc = ${(Math.min(0.5, TOWER_PARAMS.ringBeamOutset * 0.7)).toFixed(3)} * exp(-cvBeamD / (0.5 * ${TOWER_PARAMS.ringBeamDepth.toFixed(3)}));
    material.specularColor *= mix(1.0 - cvBeamOcc, 1.0, cvLines);
  }`;
  // Variant d only: pane-to-pane reflectance varies about +-6 % (fixed per pane, not per pixel) and the street-level
  // floors carry a little more dirt (8 % less at grade). The mean reflectance does not change.
  const PANE_REFLECT = `
  {
    float cvRv = h21(vec2(cvPane + 91.0, cvFl + 13.0)) - 0.5;
    float cvDirt = mix(0.92, 1.0, smoothstep(0.0, 40.0, vWPos.y));
    material.specularColor *= (1.0 + 0.12 * cvRv) * cvDirt;
  }`;
  const glass = new MeshPhysicalMaterial(GV === 0 ? {
    color: new Color(fx('panes') ? '#3c4e66' : '#2b4670'), roughness: 0.05, metalness: 0,
    ior: 1.8, specularIntensity: 1, specularColor: new Color(fx('panes') ? '#d3dde8' : '#c4d6ea'),
    transparent: false, opacity: 1, depthWrite: true, envMapIntensity: 2.3,
  } : {
    color: new Color('#1c2a36'), roughness: 0.04, metalness: 0,
    ior: 1.5, specularIntensity: 1, specularColor: new Color().setRGB(2.5, 2.65, 2.8),
    transparent: false, opacity: 1, depthWrite: true, envMapIntensity: 2.3,
  });
  const glazing = fx('glazing');
  const panes = fx('panes'), blinds = fx('blinds'), lobby = fx('lobby'), probe = fx('probe'), facade = fx('facade');
  const GROUND = TOWER_PARAMS.groundHeight.toFixed(3);
  glass.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = u.uGlow;
    if (probe) {
      sh.uniforms.uProbe = u.uProbe;
      sh.uniforms.uProbeMix = u.uProbeMix;
    }
    sh.uniforms.uInteriorMix = u.uInteriorMix;
    if (glazing) { sh.uniforms.uSunW = u.uSunW; sh.uniforms.uGold = u.uGold; sh.uniforms.uInteriorDetail = u.uInteriorDetail; }
    WPOS_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uGlow; uniform float uInteriorMix;${COMMON}${facade ? `
float cvVn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }` : ''}${glazing ? GLAZING_DECL : ''}`)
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
float cvSpan = ${fx('spandrel') ? `1.0 - smoothstep(0.78, 0.82, cvLv) * (1.0 - smoothstep(${F2F} - 0.47, ${F2F} - 0.43, cvLv))` : '0.0'};
${GV === 0 ? `diffuseColor.rgb = mix(diffuseColor.rgb, ${fx('sheen') ? 'vec3(0.09, 0.13, 0.2)' : 'vec3(0.06, 0.085, 0.13)'}, cvSpan);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.05, 0.058), cvLines * 0.85);` : `// v2: spandrel is the same coated glass backed by an opaque frit, so it keeps the reflection and is only a touch
// darker and greyer than the vision glass (a real spandrel is matched to the vision glass, not a black band).
// Mullion and transom caps are thin: their contrast fades out as a line gets close to one pixel wide, which is
// what removes the shimmering stripe read at distance.
float cvPx = max(fwidth(cvArc), fwidth(vWPos.y));
float cvLineFade = 1.0 - smoothstep(0.05, 0.3, cvPx);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.58, 0.62) + vec3(0.004, 0.005, 0.006), cvSpan);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.055, 0.062), cvLines * 0.55 * cvLineFade);
cvLines *= cvLineFade;`}
// one id per glass pane: mullion bay across, floor up
float cvPane = floor((cvArc - 0.725) / 1.45);
float cvBlind = 0.0;${panes ? `
diffuseColor.rgb *= 1.0 + (h21(vec2(cvPane, cvFl + 17.0)) - 0.5) * 0.16 * (1.0 - cvLines);` : ''}${blinds ? `
{
  // G4: blinds drawn to different heights, per room, on roughly a third of the rooms
  float br = h21(vec2(cvBay + 11.0, cvFl + 23.0));
  float drop = step(0.66, br) * (0.25 + 0.55 * h21(vec2(cvFl + 1.0, cvBay + 5.0))) * (${F2F} - 1.25);
  float head = ${F2F} - 0.45;
  cvBlind = smoothstep(head - drop - 0.02, head - drop + 0.02, cvLv) * step(0.01, drop) * (1.0 - cvSpan) * (1.0 - cvLines);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.22, 0.24), cvBlind * 0.6);
}` : ''}${glazing ? GLAZING_MAP(F2F) : ''}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${glazing ? GLAZING_REFLECT : ''}${GV >= 2 ? BEAM_OCC : ''}${GV === 3 ? PANE_REFLECT : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${GV === 0 ? '0.4' : '0.09'}, cvSpan);
roughnessFactor = mix(roughnessFactor, ${GV === 0 ? '0.55' : '0.35'}, cvLines);${panes ? `
roughnessFactor += (h21(vec2(cvPane + 3.0, cvFl)) - 0.5) * 0.04 * (1.0 - cvLines) * (1.0 - cvSpan);` : ''}`)
      // G2: no two panes of a real curtain wall are coplanar, so reflections break up pane by pane.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${panes ? `
{
  vec3 gN = normalize(vec3(vWNor.x, 0.0, vWNor.z));
  vec3 gT = normalize(cross(gN, vec3(0.0, 1.0, 0.0)));
  float pu = fract((cvArc - 0.725) / 1.45) - 0.5;
  float pv = clamp(cvLv / ${F2F}, 0.0, 1.0) - 0.5;
  // fixed tilt of up to about 0.5 degrees, plus a slight bow across each pane
  float tx = (h21(vec2(cvPane, cvFl + 31.0)) - 0.5) * 0.018 + pu * (h21(vec2(cvFl, cvPane + 7.0)) - 0.5) * 0.014;
  float ty = (h21(vec2(cvPane + 13.0, cvFl)) - 0.5) * 0.018 + pv * (h21(vec2(cvPane + 29.0, cvFl)) - 0.5) * 0.014;
  normal = normalize(normal + (viewMatrix * vec4(gT * tx + vec3(0.0, ty, 0.0), 0.0)).xyz * (1.0 - cvLines));
}` : ''}${facade ? `
{
  // V7: large-scale waviness (oil-canning and uneven panes over whole floors): about 2 degrees at 15 to 40 m scale,
  // so a mirror reflection of the sky and the city breaks into soft streaks across the facade, as in the INI renders
  vec3 wN = normalize(vec3(vWNor.x, 0.0, vWNor.z));
  vec3 wT = normalize(cross(wN, vec3(0.0, 1.0, 0.0)));
  vec2 wp = vec2(cvArc, vWPos.y);
  float w1 = cvVn(wp * vec2(0.045, 0.028)) - 0.5, w2 = cvVn(wp * vec2(0.14, 0.09) + 9.0) - 0.5, w3 = cvVn(wp * vec2(0.05, 0.03) + 31.0) - 0.5;
  vec3 wd = wT * (w1 * 0.07 + w2 * 0.025) + vec3(0.0, w3 * 0.07 + w2 * 0.02, 0.0);
  normal = normalize(normal + (viewMatrix * vec4(wd, 0.0)).xyz * (1.0 - cvLines));
}` : ''}`)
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
  float day = 0.0;${lobby ? `
  // G6: the double-height ground floor is a lobby, brighter by day and fully lit after dark
  float isLobby = 1.0 - step(${GROUND}, vWPos.y);
  lights = mix(lights, uGlow * 1.25, isLobby);
  lc = mix(lc, vec3(1.0, 0.8, 0.56), isLobby);
  day = isLobby * 0.22 * (1.0 - uGlow);` : ''}
  vec3 room = tint * surf * (lights * lc + 0.035 * uGlow)            // artificial light + faint base glow
            + tint * surf * 0.35 * uInteriorMix                        // daylight from the far side, scroll reveal lifts it
            + vec3(1.0, 0.9, 0.76) * surf * day;
${glazing ? GLAZING_ROOM : ''}
  // a drawn blind hides the room and glows softly when the room is lit
  room = mix(room, vec3(0.5, 0.47, 0.42) * (lights * 0.55 * lc + 0.05 * uInteriorMix${glazing ? ' + 0.22 * cvSlat * (1.0 - uGlow)' : ''}), cvBlind);

  // Schlick Fresnel: what is not reflected is what the room contributes
  vec3 nv3 = normalize(cameraPosition - vWPos);
  float nv = clamp(dot(nv3, normalize(vec3(vWNor.x, vWNor.y * 0.2, vWNor.z))), 0.0, 1.0);
  // room term uses the same F0 as the material's specular: 0.08 for a and b, 0.13 for c and d (b and c/d specular is ~0.13)
  float fres = ${GV >= 2 ? '0.10' : '0.08'} + (1.0 - ${GV >= 2 ? '0.10' : '0.08'}) * pow(1.0 - nv, 5.0);
  totalEmissiveRadiance += room * (1.0 - fres) * (1.0 - cvLines) * (1.0 - cvSpan);${facade && GV < 2 ? `
  // V7: sky wash. Real curtain wall reads lighter and silvery towards the crown, where it mirrors open sky, and
  // darker at street level, where it mirrors ground, trees and the neighbours. The sky map sampled along an
  // upward-biased normal, blurred, weighted by height and by Fresnel, gives that vertical gradient.
  {
    vec3 vdW = normalize(vViewPosition);
    vec3 nUp = normalize(normal + (viewMatrix * vec4(0.0, 0.55, 0.0, 0.0)).xyz);
    vec3 skyR = getIBLRadiance(vdW, nUp, 0.32);
    float hgt = smoothstep(6.0, 105.0, vWPos.y);
    float wash = (${fx('sheen') ? '0.45 + 0.65 * hgt' : '0.08 + 0.5 * hgt'}) * (0.35 + 0.65 * fres) * (1.0 - cvLines) * (1.0 - cvSpan);
    skyR = mix(vec3(dot(skyR, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.9, 0.95, 1.0), skyR, 0.4);   // silvery, not saturated
    skyR /= 1.0 + 1.6 * dot(skyR, vec3(0.2126, 0.7152, 0.0722));   // bright warm skies must not whiten the glass${glazing ? `
    skyR *= cvTint;
    wash *= 1.0 - 0.45 * uGold;` : ''}
    totalEmissiveRadiance += skyR * wash * (1.0 - cvBlind * 0.6);
  }` : ''}
}`);
    if (probe) {
      // G3: blend the sky reflection towards the captured city. Both PMREM maps have the same size.
      const sample = 'textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) )';
      const chunk = ShaderChunk.envmap_physical_pars_fragment;
      if (chunk.includes(sample)) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>',
          'uniform samplerCube uProbe; uniform float uProbeMix;\n' + chunk.replace(sample,
            `mix( ${sample}, textureLod( uProbe, envMapRotation * reflectVec, roughnessToMip( roughness ) ), uProbeMix )`));
      } else console.warn('glass probe: envmap shader chunk changed, using the sky reflection');
    }
  };
  glass.customProgramCacheKey = () => `curv-glass-v${GV}-${+fx('sheen')}${+fx('spandrel')}${+panes}${+blinds}${+lobby}${+probe}${+facade}${+glazing}`;

  const dark = new MeshStandardMaterial({ color: new Color('#2f343a'), roughness: 0.46, metalness: 0.55 });
  
  // Metal PBR texture uniforms (loaded async, null until ready)
  const metalU = {
    uMetalColor: { value: null as Texture | null },
    uMetalNormal: { value: null as Texture | null },
    uMetalRoughness: { value: null as Texture | null },
    uMetalPBRReady: { value: 0 },
  };
  
  // Load metal PBR textures async if PBR is enabled
  if (usePBR) {
    const q = detectQuality();
    const mgr = getTextureManager(q);
    mgr.load('metal', 1).then((set) => {
      metalU.uMetalColor.value = set.color;
      metalU.uMetalNormal.value = set.normal;
      metalU.uMetalRoughness.value = set.roughness;
      metalU.uMetalPBRReady.value = 1;
      dark.needsUpdate = true;
    }).catch((err) => console.warn('PBR metal textures failed to load:', err));
  }
  
  // ArchViz: add procedural roughness variation to dark metal for subtle surface imperfections
  dark.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = u.uGlow;
    if (usePBR) {
      sh.uniforms.uMetalColor = metalU.uMetalColor;
      sh.uniforms.uMetalNormal = metalU.uMetalNormal;
      sh.uniforms.uMetalRoughness = metalU.uMetalRoughness;
      sh.uniforms.uMetalPBRReady = metalU.uMetalPBRReady;
    }
    WPOS_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uGlow;${COMMON}${usePBR ? `
uniform sampler2D uMetalColor;
uniform sampler2D uMetalNormal;
uniform sampler2D uMetalRoughness;
uniform float uMetalPBRReady;` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${usePBR ? `
{
  // PBR metal texture - triplanar mapping using world position
  // 1m tile size for metal panels
  vec2 mUvXZ = vWPos.xz * 1.0;
  vec2 mUvXY = vWPos.xy * 1.0;
  vec2 mUvYZ = vWPos.yz * 1.0;
  
  // Triplanar blend weights
  vec3 blendW = abs(vWNor);
  blendW = max(blendW - 0.2, 0.0);
  blendW /= (blendW.x + blendW.y + blendW.z);
  
  if (uMetalPBRReady > 0.5) {
    // Sample color from each plane and blend
    vec3 mColXZ = texture2D(uMetalColor, mUvXZ).rgb;
    vec3 mColXY = texture2D(uMetalColor, mUvXY).rgb;
    vec3 mColYZ = texture2D(uMetalColor, mUvYZ).rgb;
    vec3 mCol = mColXZ * blendW.y + mColXY * blendW.z + mColYZ * blendW.x;
    
    // Blend PBR texture with base color (subtle application for metallic surface)
    diffuseColor.rgb *= mix(vec3(1.0), mCol * 1.2, 0.5);
  }
}` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  // Subtle roughness variation for brushed/weathered metal appearance
  float rn = h21(vWPos.xz * 8.3 + vWPos.y * 2.1) * 0.5 + h21(vWPos.xz * 23.0 + vWPos.y * 7.0) * 0.5;
  roughnessFactor = clamp(roughnessFactor + (rn - 0.5) * 0.18, 0.2, 0.8);
}${usePBR ? `
{
  // PBR roughness texture - triplanar blend
  vec2 mUvXZ = vWPos.xz * 1.0;
  vec2 mUvXY = vWPos.xy * 1.0;
  vec2 mUvYZ = vWPos.yz * 1.0;
  vec3 blendW = abs(vWNor);
  blendW = max(blendW - 0.2, 0.0);
  blendW /= (blendW.x + blendW.y + blendW.z);
  
  if (uMetalPBRReady > 0.5) {
    float rXZ = texture2D(uMetalRoughness, mUvXZ).r;
    float rXY = texture2D(uMetalRoughness, mUvXY).r;
    float rYZ = texture2D(uMetalRoughness, mUvYZ).r;
    float mRough = rXZ * blendW.y + rXY * blendW.z + rYZ * blendW.x;
    // Blend with base roughness - subtle modulation for brushed metal
    roughnessFactor = mix(roughnessFactor, mRough, 0.4);
  }
}` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${usePBR ? `
{
  // PBR normal texture - triplanar blend for metal surface detail
  vec2 mUvXZ = vWPos.xz * 1.0;
  vec2 mUvXY = vWPos.xy * 1.0;
  vec2 mUvYZ = vWPos.yz * 1.0;
  vec3 blendW = abs(vWNor);
  blendW = max(blendW - 0.2, 0.0);
  blendW /= (blendW.x + blendW.y + blendW.z);
  
  if (uMetalPBRReady > 0.5) {
    vec3 nXZ = texture2D(uMetalNormal, mUvXZ).xyz * 2.0 - 1.0;
    vec3 nXY = texture2D(uMetalNormal, mUvXY).xyz * 2.0 - 1.0;
    vec3 nYZ = texture2D(uMetalNormal, mUvYZ).xyz * 2.0 - 1.0;
    vec3 mNorm = vec3(nXZ.x, 0.0, nXZ.y) * blendW.y + vec3(nXY.x, nXY.y, 0.0) * blendW.z + vec3(0.0, nYZ.x, nYZ.y) * blendW.x;
    
    // Fade out at distance to prevent aliasing
    float fade = 1.0 - smoothstep(40.0, 100.0, length(vWPos - cameraPosition));
    // Apply normal perturbation - subtle for metallic surfaces
    normal = normalize(normal + mat3(viewMatrix) * mNorm * 0.25 * fade);
  }
}` : ''}`);
    if (fx('band')) {
      // G5: the refuge floor is an open, recessed level screened by louvres, not a flat black stripe
      const y0 = slabY(TOWER_PARAMS.bandFloor - 1).toFixed(2), y1 = slabY(TOWER_PARAMS.bandFloor + 1).toFixed(2);
      const pitch = (TOWER_PARAMS.floorToFloor / TOWER_PARAMS.bandLouvres).toFixed(4);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
float cvBand = step(${y0}, vWPos.y) * step(vWPos.y, ${y1}) * (1.0 - step(0.5, abs(vWNor.y)));
float cvSlat = gridLine(vWPos.y, ${pitch}, 0.11);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.012, 0.012, 0.014), vec3(0.3, 0.31, 0.32), cvSlat), cvBand);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.68, 0.38) * cvBand * (1.0 - cvSlat) * uGlow * 0.16;`);
    }
  };
  dark.customProgramCacheKey = () => `curv-dark-${+fx('band')}${+usePBR}`;

  // ArchViz: polished metal sculpture with subtle surface variation
  const sculpture = new MeshStandardMaterial({ color: new Color('#c7cad0'), roughness: 0.16, metalness: 1, envMapIntensity: 2.2 });
  sculpture.onBeforeCompile = (sh) => {
    WPOS_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${COMMON}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  // Very subtle roughness variation for polished metal with micro-imperfections
  float sn = h21(vWPos.xz * 15.0 + vWPos.y * 5.0) * 0.6 + h21(vWPos.xz * 42.0 + vWPos.y * 14.0) * 0.4;
  roughnessFactor = clamp(roughnessFactor + (sn - 0.5) * 0.08, 0.08, 0.35);
}`);
  };
  sculpture.customProgramCacheKey = () => 'curv-sculpture';

  const mats: Record<string, Material> = {
    CURV_Slab: new MeshStandardMaterial({ color: new Color('#8f8c84'), roughness: 0.84, metalness: 0 }),
    CURV_Core: new MeshStandardMaterial({ color: new Color('#5e5d57'), roughness: 0.9, metalness: 0 }),
    CURV_Frame_White: frame,
    CURV_Frame_DarkMetal: dark,
    CURV_Paving: new MeshStandardMaterial({ color: new Color('#b0aba0'), roughness: 0.86, metalness: 0 }),
    CURV_Accent_Warm: new MeshStandardMaterial({ color: new Color('#9c4a24'), roughness: 0.5, metalness: 0.1 }),
    CURV_Roof: new MeshStandardMaterial({ color: new Color('#a2a19b'), roughness: 0.72, metalness: 0 }),
    CURV_Sculpture: sculpture,
    CURV_Glass: glass,
    CURV_Mullion: new MeshStandardMaterial({ color: new Color('#6b727b'), roughness: 0.34, metalness: 0.85, envMapIntensity: 1.4 }),
  };
  for (const [k, v] of Object.entries(mats)) v.name = k;
  applyBake(mats);   // V8: baked AO/sky/ground on indirect light (no-op with ?fx=none)

  const fitted = fx('fitshadow') ? new TowerShadow(matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600 ? 1024 : 3072) : null;
  if (fitted) for (const m of Object.values(mats)) fitted.patch(m);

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
    // Diagnostic: ?fx=-exo hides the white exoskeleton (members and ring beams) to test the stripe source
    if (src.name === 'CURV_Frame_White' && !fx('exo')) m.visible = false;
    // opaque glass is a solid surface now, so the tower casts a solid shadow
    m.castShadow = true;
    // 70 mm mullions are below shadow-map and AO resolution: keep them out of both passes to stay inside the triangle budget
    if ((m.material as Material).name === 'CURV_Mullion' || m.name.startsWith('CURV_Frame_Mullions')) {
      m.castShadow = false;
      m.onBeforeRender = (_r, _s, _c, geometry, material) =>
        geometry.setDrawRange(0, (material as Material & { isMeshNormalMaterial?: boolean }).isMeshNormalMaterial ? 0 : Infinity);
      m.onAfterRender = (_r, _s, _c, geometry) => geometry.setDrawRange(0, Infinity);
    }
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
    setSun(renderer: WebGLRenderer, dir: Vector3, gold: number) {
      u.uSunW.value.copy(dir);
      u.uGold.value = gold;
      fitted?.update(renderer, group, dir);
    },
    setReflection(sky: Texture, city: Texture | null, mix: number, intensity: number) {
      // Without an explicit envMap three uses scene.environment and ignores material.envMapIntensity.
      glass.envMap = sky;
      glass.envMapIntensity = intensity;
      u.uProbe.value = city ?? sky;
      u.uProbeMix.value = city ? mix : 0;
    },
  };
}
