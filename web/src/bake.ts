/**
 * V8 baked lightmaps for the tower (fx 'bake'). The data is made by modeling/scripts/bake_lightmaps.py:
 *   R = short-range ambient occlusion (3 m), G = sky visibility (upper hemisphere, direct and indirect),
 *   B = irradiance from the ground. All are 0..1 with no sun, so they hold for every time of day.
 * The texture is gamma 2.2 encoded in the file; the shader decodes them with pow(x, 2.2).
 *
 * The bake is applied to INDIRECT light only: the environment/hemisphere term is scaled by sky + ground
 * visibility (about 1 on an open facade), by AO, and gets a warm ground bounce. Direct light gets only a
 * light AO. Nothing here reads the existing GTAO pass, so the two do not double-darken.
 *
 * Composable: applyBake() wraps onBeforeCompile and customProgramCacheKey of the given materials, so it can
 * run after tower.ts has set its own shader patches. Unbaked texels are filled with neutral values so a
 * failed or missing atlas leaves the lighting at its non-baked level.
 */
import {
  DataTexture, Material, RGBAFormat, LinearMipmapLinearFilter, LinearFilter, NoColorSpace, Texture, TextureLoader,
} from 'three';
import { fx } from './fx';

const BASE = import.meta.env.BASE_URL;
/** 
 * The lightmap model. ?fx=none and ?fx=-bake load the original curv.glb (the baseline).
 * ?fx=bevels loads the beveled model (curv_beveled.glb) for improved edge highlights.
 */
export const bakeModelUrl = (): string => {
  if (fx('bake')) return `${BASE}models/curv_lm.glb`;
  if (fx('bevels')) return `${BASE}models/curv_beveled.glb`;
  return `${BASE}models/curv.glb`;
};

/**
 * Not baked: the roof parapet (its faces are buried in the slab and bake black), glass (glazing.ts shades its own depth, and a lightmap reads as dirt on it) and the dark louvre
 * band (3 m AO between tight louvres turns the whole band black and hides them).
 */
const UNBAKED = new Set(['CURV_Glass', 'CURV_Frame_DarkMetal', 'CURV_Roof', 'CURV_Mullion']);
/**
 * The frame members are too narrow for a lightmap, so their baked light is a smoothed per-vertex attribute
 * (`_BAKE` in the GLB, `_bake` in three). Everything else reads atlas B (slabs, core, podium, sculpture).
 */
const VERTEX_MATS = new Set(['CURV_Frame_White']);

// neutral texel: linear (1, 0.5, 0.5) -> visibility sum 1, no occlusion. 0.5^(1/2.2) = 0.7297 -> 186
const NEUTRAL = (() => {
  const t = new DataTexture(new Uint8Array([255, 186, 186, 255]), 1, 1, RGBAFormat);
  t.colorSpace = NoColorSpace;
  t.needsUpdate = true;
  return t;
})();

const uLmB = { value: NEUTRAL as Texture };
const BOUNCE = 0.34;
const uBounce = { value: BOUNCE };

/**
 * The ground only bounces light it receives, so the warm term follows the time of day: full while the sun
 * is up, a trace at dusk, none at night (where a fixed term read as floodlighting on the frame).
 */
export function setBakeLight(sunY: number, night: number): void {
  uBounce.value = BOUNCE * Math.min(1, Math.max(0, sunY * 6 + 0.1)) * (1 - night) ** 2;
}

let loaded = false;
let settleAtlas: () => void = () => {};
const atlas = new Promise<void>((r) => { settleAtlas = r; });
/** Resolves once the atlas has arrived or failed. A stalled download gives up after a few seconds. */
export const bakeReady = (ms = 6000): Promise<unknown> =>
  loaded ? Promise.race([atlas, new Promise((r) => setTimeout(r, ms))]) : Promise.resolve();
function loadAtlases(): void {
  if (loaded) return;
  loaded = true;
  const loader = new TextureLoader();
  const setup = (t: Texture) => {
    // the atlases are written top-row first with glTF orientation: sample them with flipY off
    t.flipY = false;
    t.colorSpace = NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  loader.load(`${BASE}models/curv_lm_b.webp`, (t) => { uLmB.value = setup(t); settleAtlas(); }, undefined, () => { console.warn('bake: atlas B missing, lighting unbaked'); settleAtlas(); });
}

const COMMON_VERT = 'attribute vec2 uv1;\nvarying vec2 vBkUv;';
const COMMON_FRAG = `uniform sampler2D uLmB; uniform float uBounce; varying vec2 vBkUv;`;

/**
 * Wrap a material. `atlas` picks the texture; the shader reads it through TEXCOORD_1 (the 'uv1' attribute).
 * Call once per material after its own onBeforeCompile and customProgramCacheKey are set.
 */
function patch(m: Material, perVertex: boolean): void {
  const prevBC = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, renderer) => {
    prevBC?.call(m, sh, renderer);
    sh.uniforms.uLmB = uLmB;
    sh.uniforms.uBounce = uBounce;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${perVertex ? 'attribute vec3 _bake;\nvarying vec3 vBk;' : COMMON_VERT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${perVertex ? 'vBk = _bake;' : 'vBkUv = uv1;'}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON_FRAG}${perVertex ? '\nvarying vec3 vBk;' : ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
{
  // V8 bake: decode the gamma-2.2 atlas. R = AO (3 m), G = sky visibility, B = ground irradiance.
  vec3 bk = ${perVertex ? 'vBk' : `pow(texture2D(uLmB, vBkUv).rgb, vec3(2.2))`};
  float bkAo = bk.r;
  // Environment light is already in indirectDiffuse. An open facade has G + B = 1, so this keeps it unchanged.
  float bkVis = clamp(bk.g + bk.b, 0.0, 1.5);
  reflectedLight.indirectDiffuse *= mix(1.0, bkAo, 0.75) * mix(1.0, bkVis, 0.8);
  // Warm bounce from the ground, strongest where the ground irradiance is high (lower floors)
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0, 0.66, 0.42) * bk.b * uBounce;
  // Approximate specular occlusion and a light direct-light AO
  reflectedLight.indirectSpecular *= mix(1.0, bkAo, 0.6);
  reflectedLight.directDiffuse *= mix(1.0, bkAo, 0.15);
}`);
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey.call(m) : ''}-bk${perVertex ? 'v' : ''}`;
}

/**
 * Apply the lightmaps to the tower's material set. No-op when fx('bake') is off or the model has no TEXCOORD_1
 * (the atlas textures load in the background; neutral values are used until they arrive).
 */
export function applyBake(mats: Record<string, Material>): void {
  if (!fx('bake')) return;
  loadAtlases();
  for (const [name, m] of Object.entries(mats)) if (!UNBAKED.has(name)) patch(m, VERTEX_MATS.has(name));
}
