import '@fontsource-variable/inter';
import { embedded, createRevealPass, loadPlate, coverScale, type CurvEmbed } from './embed';
import './style.css';
import {
  ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, HalfFloatType, 
  Object3D, Frustum, Matrix4, PerspectiveCamera, Scene, ShaderChunk, Sphere, Texture, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { detectQuality, TOWER } from './config';
import { TOD_COUNT } from './tod';
import { createLighting } from './lighting';
import { loadTower, warmDecoder, type Tower } from './tower';
import { bakeReady } from './bake';
import { Loader, type Track } from './loader';
import { mark, span, timings } from './perf';
import { CameraRig } from './rig';
import { installStory } from './story';
import { installTourUi } from './embed-ui';
import { installInterior } from './interior';
import type { Context } from './context';
import { fx } from './fx';
import { installHint } from './hint';
import { CityProbe } from './probe';


mark('main-eval');
// Everything that can start without the renderer starts now, in parallel: the city module (download,
// parse and compile happen off the critical path) and the Draco decoder fetch. The model request
// itself began in index.html at parse time.
const ctxModule = import('./context');
ctxModule.catch(() => { /* reported by startContext(); this only prevents an unhandled-rejection warning */ });
warmDecoder();
// Let the browser paint the HTML loader before the first long task (renderer creation) can delay it.
// The timeout covers background tabs, where animation frames are paused.
await new Promise<void>((r) => {
  const t = setTimeout(r, 120);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); r(); }, 0));
});
mark('loader-painted');
if (embedded) document.documentElement.classList.add('embed');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('gl');
const failEl = $('fail'), failMsg = $('failMsg');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const q = detectQuality();

// Capture and comparison switches. `?tm=` picks the tone-mapping curve (default stays ACES until
// the owner chooses). `?capture=1` freezes adaptive resolution so screenshots are never upscaled.
const params = new URLSearchParams(location.search);
const TONE_MAPS = { aces: ACESFilmicToneMapping, agx: AgXToneMapping, neutral: NeutralToneMapping } as const;
const tmKey = (params.get('tm') ?? 'aces').toLowerCase();
const tmName: keyof typeof TONE_MAPS = tmKey in TONE_MAPS ? (tmKey as keyof typeof TONE_MAPS) : 'aces';
const capture = params.get('capture') === '1';

const diag = {
  ready: false, contextReady: false, failed: '' as string, tod: 0, todTarget: 0, prog: 0,
  fps: 0, dpr: q.dprMax, drawCalls: 0, triangles: 0, mobile: q.mobile, contextStats: {} as Record<string, number>,
  camera: [0, 0, 0] as number[], interiorMix: 0.15, tm: 'aces' as string, capture: false,
  qualityLevel: 0, // M3: 0 = full quality, higher = more degraded
  build: __BUILD_REV__,
  // start-up state machine (see loader.ts and boot() below)
  phase: 'preparing' as string, interactive: false, bootCount: 0, contextFailed: '',
  timings, loader: null as unknown,
};
(window as unknown as { __curv: typeof diag }).__curv = diag;
const loader = new Loader();
diag.loader = loader;
let webglFailed = false;

function fatal(msg: string, retry = false) {
  failMsg.textContent = msg;
  $('retry').style.display = retry ? '' : 'none';
  failEl.hidden = false;
  loader.fail(loader.attempt); // the veil stays up behind the error; boot() restores it completely on retry
  diag.failed = msg;
  diag.phase = 'error';
}
$('retry').addEventListener('click', () => {
  if (webglFailed) { location.reload(); return; }
  void boot(); // ignored while a start is already running
});
let renderer: WebGLRenderer;
try {
  renderer = span('renderer-create', () => new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false }));
} catch {
  // A new page load is the only reliable way to get a fresh WebGL context, so Retry reloads.
  webglFailed = true;
  fatal('WebGL is not available on this device or browser.', true);
  throw new Error('webgl-unavailable');
}
mark('renderer-created');
renderer.setPixelRatio(q.dprMax);
renderer.outputColorSpace = 'srgb';
renderer.toneMapping = TONE_MAPS[tmName];
diag.tm = tmName;
diag.capture = capture;
renderer.info.autoReset = false;
// Program creation must not stall on the link status query: with this off, compiles are queued to the GPU
// process and run while the main thread keeps building. Turned back on once the first frame is up.
renderer.debug.checkShaderErrors = false;

// `?fx=fog`: height-dependent fog. The built-in fog depends on view distance only; here the factor is
// raised near the ground and lowered with altitude, so the street level haze thickens while the tower
// crown stays crisp. Applied by patching the shared fog chunks before any program compiles.
if (fx('fog')) {
  ShaderChunk.fog_pars_vertex = ShaderChunk.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogY;');
  ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogY = ( inverse( viewMatrix ) * mvPosition ).y;');
  ShaderChunk.fog_pars_fragment = ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogY;');
  ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace('gl_FragColor.rgb = mix(', 'fogFactor = clamp( fogFactor * mix( 1.2, 0.7, smoothstep( 0.0, 150.0, vFogY ) ), 0.0, 1.0 );\n\n\tgl_FragColor.rgb = mix(');
}

const scene = new Scene();
const camera = new PerspectiveCamera(32, 1, 1.5, 7000);
const rig = new CameraRig(camera, q.mobile);
rig.plateFit = embedded;

const light = createLighting(renderer, scene, q, tmName);
const { sky, baseGround, pmrem, st, sunDir } = light;

// G0 + G3: the glass reflects the sky map, then cross-fades to a captured city once the time of day settles
const probe = fx('probe') && !q.mobile ? new CityProbe(renderer, pmrem, q.envSize, new Vector3(TOWER.cx, 45, TOWER.cz)) : null;
let cityMap: Texture | null = null, cityFor = -1, cityMix = 0;
function updateReflection(dt: number) {
  const envRT = light.envRT;
  if (!tower || !envRT || !fx('probe')) return;
  if (probe && ctx && !scrubbing && !envDirty && cityFor !== todCur && !renderer.shadowMap.needsUpdate) {
    cityMap = probe.capture(scene, tower.group, sky.mesh);
    cityFor = todCur;
  }
  const want = cityMap && cityFor === todCur ? 1 : 0;
  // reduced motion and captures switch at once
  cityMix = reduce || capture ? want : Math.min(1, Math.max(0, cityMix + (want ? dt : -dt) / 0.5));
  tower.setReflection(envRT.texture, cityMap, cityMix, st.envInt * st.glassEnv);
}

// ---------- post ----------
// One multisampled HDR target for the whole chain, so MSAA survives the composer
// and tone mapping happens once, at the end, on linear values (OutputPass).
const rt = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: q.msaa });
const composer = new EffectComposer(renderer, rt);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
/**
 * Ground-truth ambient occlusion. Without it every object sits on the ground with
 * no contact at all, which is the difference between a render and a model - the
 * shadow line where a kerb meets a pavement is most of what reads as "photograph".
 */
let gtao: GTAOPass | null = null;
if (!q.mobile && fx('gtao')) {
  gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.blendIntensity = 1;
  // ArchViz: tuned GTAO for natural architectural contact shadows
  // Reduced radius prevents over-darkening in tight spaces
  gtao.updateGtaoMaterial({
    radius: 2.2, distanceExponent: 1.5, thickness: 1.0, scale: 1.0,
    samples: 16, distanceFallOff: 1.2, screenSpaceRadius: false,
  });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 });
  composer.addPass(gtao);
}
const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.0, 0.62, 0.86);
if (fx('bloom')) composer.addPass(bloom);
composer.addPass(new OutputPass());
// `?fx=shafts`: screen-space sun shafts. Bright pixels near the sun are smeared radially towards it; the tower and
// trees block them naturally because they are dark. Strong with a low sun, almost off at noon and at night.
const shaftU = { uSun: { value: new Vector2(0.5, 0.5) }, uStr: { value: 0 } };
const shaftPass = fx('shafts') ? new ShaderPass({
  name: 'CurvShafts',
  uniforms: { tDiffuse: { value: null }, uSun: shaftU.uSun, uStr: shaftU.uStr },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uStr; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      if (uStr < 0.002) { gl_FragColor = c; return; }
      vec2 d = (uSun - vUv);
      float len = length(d);
      vec2 stp = d / float(${q.mobile ? 8 : 12}) * 0.9;
      vec2 uv = vUv + stp * h(vUv * 931.7);
      vec3 acc = vec3(0.0); float w = 1.0, wsum = 0.0;
      for (int i = 0; i < ${q.mobile ? 8 : 12}; i++) {
        vec3 s = texture2D(tDiffuse, uv).rgb;
        float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
        acc += s * smoothstep(0.55, 0.9, l) * w; wsum += w;
        uv += stp; w *= 0.955;
      }
      acc /= max(wsum, 1.0);
      float fall = exp(-len * 1.6);
      gl_FragColor = vec4(min(c.rgb + acc * uStr * fall * vec3(1.0, 0.93, 0.82), vec3(1.0)), c.a);
    }`,
}) : null;
if (shaftPass) composer.addPass(shaftPass);
// `?fx=grade`: a light photographic grade on the tone-mapped image (sRGB). A gentle S-curve for
// contrast, warm shadows and cool highlights, and a faint vignette. One full-screen pass, no extra targets.
if (fx('grade')) {
  composer.addPass(new ShaderPass({
    name: 'CurvGrade',
    uniforms: { tDiffuse: { value: null }, uVig: { value: q.mobile ? 0.12 : 0.18 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; varying vec2 vUv;
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 x = c.rgb;
        vec3 s = x * x * (3.0 - 2.0 * x);                  // smoothstep S-curve
        x = mix(x, s, 0.28);
        float l = dot(x, vec3(0.2126, 0.7152, 0.0722));
        x += vec3(0.010, 0.003, -0.008) * (1.0 - smoothstep(0.0, 0.45, l));   // warm shadows
        x += vec3(-0.004, 0.0, 0.010) * smoothstep(0.55, 1.0, l);              // cool highlights
        vec2 d = vUv - 0.5; d.x *= 1.15;
        x *= 1.0 - uVig * smoothstep(0.25, 0.85, length(d));
        gl_FragColor = vec4(clamp(x, 0.0, 1.0), c.a);
      }`,
  }));
}
// Mobile renders without MSAA (q.msaa === 0) and v4 had no other anti-aliasing, so mullions and
// bay edges shimmered. SMAA runs after OutputPass because it expects tone-mapped sRGB input.
if (q.msaa === 0) composer.addPass(new SMAAPass());
const revealPass = embedded ? createRevealPass() : null;
if (revealPass) composer.addPass(revealPass);

mark('post-ready');
let tower: Tower | null = null;
let ctx: Context | null = null;
const shaftSunP = new Vector3();
const themeNight = () => document.documentElement.dataset.theme === 'night';
let envDirty = true, lastEnv = 0;
// Floor walkthrough: pick a floor, walk an office. Its chunk is requested on the first Enter only.
// on phones the embedded view stays lightweight: no floor picking or office walkthrough there
const interior = embedded && q.mobile ? null : installInterior({
  renderer, scene, camera, composer, renderPass, gtao, canvas,
  getTower: () => tower?.group ?? null,
  tod: st, lowQuality: q.mobile, reduce,
});
let storyHidden = false;
// Story scrubber: a continuous time-of-day drag. applyTod (shadow map and env invalidation) is throttled to 10 Hz.
let scrubbing = false, scrubPending = -1, lastScrubApply = 0;
function setTodScalar(t: number, final: boolean) {
  todCur = t;
  scrubbing = !final;
  const n = Math.round(t);
  todBtns.forEach((b, k) => b.setAttribute('aria-checked', String(k === n)));
  placePill(n);
  diag.todTarget = n;
  const now = performance.now();
  if (final || now - lastScrubApply > 100) {
    applyTod(t); lastScrubApply = now; scrubPending = -1;
    if (final) envDirty = true; // one PMREM rebuild on release
  } else scrubPending = t;
}

function applyTod(t: number) {
  light.apply(t, tower, ctx);
  bloom.strength = st.bloom;
  if (gtao) gtao.blendIntensity = st.aoInt;
  const night = t > 1.8;
  if (night !== themeNight()) {
    if (night) document.documentElement.dataset.theme = 'night'; else delete document.documentElement.dataset.theme;
  }
  envDirty = true;
  diag.tod = t;
}

// ---------- UI ----------
const todEl = $('tod');
const pill = $('pill');
const todBtns = Array.from(todEl.querySelectorAll<HTMLButtonElement>('button'));
let todCur = 0;
function placePill(i: number) {
  const b = todBtns[i];
  pill.style.width = `${b.offsetWidth}px`;
  pill.style.transform = `translateX(${b.offsetLeft - 3}px)`;
}
/**
 * A change of light is a dissolve from a still of the old light to the finished new one. Animating the
 * values instead showed hard steps: the sky map, the theme and the shadows cannot be interpolated.
 */
let dissolveEl: HTMLCanvasElement | null = null;
let dissolveRun = 0;
function setTod(i: number) {
  todBtns.forEach((b, k) => b.setAttribute('aria-checked', String(k === i)));
  placePill(i);
  diag.todTarget = i;
  if (i === todCur) return;
  const run = ++dissolveRun;
  let still: HTMLCanvasElement | null = null;
  if (loopEnabled && !reduce && !capture) {
    still = document.createElement('canvas');
    still.width = canvas.width; still.height = canvas.height;
    composer.render(); // the drawing buffer is only readable in the task that drew it
    const g = still.getContext('2d')!;
    g.drawImage(canvas, 0, 0);
    if (dissolveEl) { g.globalAlpha = Number(getComputedStyle(dissolveEl).opacity); g.drawImage(dissolveEl, 0, 0, still.width, still.height); }
    still.className = 'tod-still';
    still.setAttribute('aria-hidden', 'true');
    canvas.after(still);
  }
  dissolveEl?.remove();
  dissolveEl = still;
  todCur = i;
  applyTod(i);
  if (!still) return;
  const t0 = performance.now();
  const fade = () => {
    if (run !== dissolveRun) return;
    // hold the still until the new sky is in place (or has had long enough)
    if ((envDirty || !light.envFor(i)) && performance.now() - t0 < 4000) { requestAnimationFrame(fade); return; }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      still.style.opacity = '0';
      setTimeout(() => { still.remove(); if (dissolveEl === still) dissolveEl = null; }, 1300);
    }));
  };
  requestAnimationFrame(fade);
}
todBtns.forEach((b, i) => b.addEventListener('click', () => setTod(i)));
todEl.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const cur = todBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true');
  const n = Math.max(0, Math.min(TOD_COUNT - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
  setTod(n); todBtns[n].focus(); e.preventDefault();
});

// Secondary settings live in one panel that opens on request.
const optsBtn = $<HTMLButtonElement>('opts');
const panel = $('panel');
function setPanel(open: boolean) {
  panel.hidden = !open;
  optsBtn.setAttribute('aria-expanded', String(open));
  // the pill is measured from laid-out buttons, so place it only once the panel is visible
  if (open) placePill(todBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true'));
}
optsBtn.addEventListener('click', () => setPanel(Boolean(panel.hidden)));
// preventDefault tells the website around an embedded view that this Escape is used up
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); setPanel(false); optsBtn.focus(); } });
addEventListener('pointerdown', (e) => { if (!panel.hidden && !$('ui').contains(e.target as Node)) setPanel(false); });
$('tour').addEventListener('click', () => setPanel(false));
if (!embedded) installHint(); // inside the website the tour UI owns #hint

const resetBtn = $('reset');
resetBtn.addEventListener('click', () => {
  rig.resetOffsets();
  if (!embedded) scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); // embedded: stay at this stop
});

// ---------- input ----------
const pointers = new Map<number, { x: number; y: number }>();
let pinch = 0;
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already-ended pointer */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.classList.add('drag');
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch > 0) rig.zoomBy(pinch / d);
    pinch = d;
  } else rig.drag(dx, dy, innerWidth, innerHeight);
});
const up = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = 0;
  if (!pointers.size) { rig.release(); canvas.classList.remove('drag'); }
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return; // plain wheel scrolls the story
  e.preventDefault();
  rig.zoomBy(Math.exp(e.deltaY * 0.0025));
}, { passive: false });
canvas.addEventListener('dblclick', () => resetBtn.click());
canvas.tabIndex = 0;
canvas.addEventListener('keydown', (e) => {
  const step = 0.12;
  if (e.key === 'ArrowLeft') rig.drag(-step * 400, 0, innerWidth, innerHeight);
  else if (e.key === 'ArrowRight') rig.drag(step * 400, 0, innerWidth, innerHeight);
  else if (e.key === 'ArrowUp') rig.drag(0, -step * 300, innerWidth, innerHeight);
  else if (e.key === 'ArrowDown') rig.drag(0, step * 300, innerWidth, innerHeight);
  else if (e.key === '+' || e.key === '=') rig.zoomBy(0.88);
  else if (e.key === '-') rig.zoomBy(1.14);
  else if (e.key === '0') resetBtn.click();
  else return;
  rig.release();
  e.preventDefault();
});

// ---------- resize ----------
let bloomScale = 1.0;
function resize(scale = 1) {
  const w = Math.max(16, Math.round(innerWidth * scale)), h = Math.max(16, Math.round(innerHeight * scale));
  renderer.setSize(w, h, false);
  const dpr = renderer.getPixelRatio();
  composer.setSize(w, h);
  composer.setPixelRatio(dpr);
  sizePasses(w, h);
  camera.aspect = innerWidth / innerHeight;
  // narrow screens need a wider vertical FOV to keep the tower framed
  camera.updateProjectionMatrix();
  placePill(todBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true'));
}
/**
 * The composer resizes every pass to device pixels. AO stays at CSS pixels, and bloom honours the
 * scale the performance monitor picked, so both are sized again after any composer resize.
 */
function sizePasses(w = innerWidth, h = innerHeight) {
  const dpr = renderer.getPixelRatio();
  bloom.setSize(w * dpr * bloomScale, h * dpr * bloomScale);
  gtao?.setSize(w, h);
}
addEventListener('resize', () => resize());
resize();

// ---------- loading ----------
/**
 * Start-up is a small state machine owned by `loader` (preparing, loading architecture, building
 * environment, preparing rendering, finalizing, ready, error). Model download and decode, the city
 * build and shader compilation run in parallel, and the veil lifts only when a complete frame has been
 * rendered and presented. There are no timers: nothing waits for a minimum display time or a fallback.
 *
 *   tower track  : fetch bytes -> parse/decode (worker) -> add to scene -> compileAsync (GPU, off thread)
 *   city track   : city module (already loading) -> build in yielding steps -> add -> compileAsync
 *   join         : post-processing warm-up, first frame, loop start, two presented frames -> finish
 */
let loopEnabled = false;
let booting: Promise<void> | null = null;
let towerLoad: Promise<Tower> | null = null;
let ctxBuild: Promise<Context | null> | null = null;
let ctxSteps = { done: 0, total: 1 };
let onCtxStep: ((done: number, total: number) => void) | null = null;
const towerCtl = new AbortController();
/**
 * Start compiling an object's programs now. They must be compiled against the composer's HDR target, not the
 * canvas: tone mapping and output colour space are decided by the active render target, so compiling for the
 * canvas would build the wrong variants and the first frame would compile everything again.
 */
function compileFor(obj: Object3D): Promise<unknown> {
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.readBuffer);
  try { return renderer.compileAsync(obj, camera, scene); } finally { renderer.setRenderTarget(prev); }
}
const paintOpportunity = () => new Promise<void>((r) => {
  const t = setTimeout(r, 100);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); r(); }, 0));
});
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);
function startContext(): Promise<Context | null> {
  return (ctxBuild ??= (async () => {
    try {
      const mod = await ctxModule;
      mark('ctx-module');
      const c = await mod.buildContext(q, renderer.capabilities.getMaxAnisotropy(), undefined, (done, total) => {
        ctxSteps = { done, total };
        onCtxStep?.(done, total);
      });
      mark('ctx-built');
      return c;
    } catch (e) {
      // The city is secondary. Without it the tower still stands on the base ground, which is a usable experience.
      console.warn('context unavailable, continuing with tower only', e);
      diag.contextFailed = errText(e);
      return null;
    }
  })());
}
function startTower(): Promise<Tower> {
  return (towerLoad ??= loadTower((f) => bootProgress?.('architecture', f * 0.9), 3, towerCtl.signal).catch((e) => { towerLoad = null; throw e; }));
}
let bootProgress: ((t: Track, f: number) => void) | null = null;
/** Starts start-up once. Calling it while a start is running returns that same run: no duplicate boots. */
function boot(): Promise<void> {
  if (booting) return booting;
  const p = run().finally(() => { if (booting === p) booting = null; });
  return (booting = p);
}
async function run() {
  const at = loader.begin();
  diag.bootCount++;
  diag.failed = ''; diag.phase = 'loading'; diag.interactive = false;
  failEl.hidden = true;
  const P = (t: Track, f: number) => loader.progress(at, t, f);
  bootProgress = P;
  // Four observable steps in the rendering track. Shares follow measured time: the warm-up render is
  // where nearly all of the shader work lands, the two compile hand-offs are near instant.
  let rendering = 0;
  const renderStep = (share: number) => P('rendering', (rendering += share));
  try {
    if (!scene.environment) { applyTod(todCur); light.rebuildEnv(); envDirty = false; lastEnv = performance.now(); } // programs compile against the environment
    mark('env-ready');
    P('prepare', 1);
    const towerPart = (async () => {
      const t = await startTower();
      tower = t;
      P('architecture', 1);
      if (t.group.parent !== scene) scene.add(t.group);
      applyTod(todCur); // lights the glazing and draws the fitted shadow before the first compile
      if (light.envRT && fx('probe')) t.setReflection(light.envRT.texture, null, 0, st.envInt * st.glassEnv); // before compile
      diag.ready = true; diag.phase = 'subject';
      mark('tower-in-scene');
      await compileFor(t.group);
      mark('tower-compiled');
      renderStep(0.1);
    })();
    // Prevent an unhandled rejection if the city finishes first and boot() has already moved on.
    towerPart.catch(() => {});
    const cityPart = (async () => {
      onCtxStep = (done, total) => P('environment', done / total);
      if (ctxSteps.done) P('environment', ctxSteps.done / ctxSteps.total);
      const c = await startContext();
      onCtxStep = null;
      P('environment', 1);
      if (c) {
        ctx = c;
        scene.add(c.group);
        baseGround.visible = false;
        rig.setObstacles(c.obstacles);
        const fr = new Frustum(), pm = new Matrix4(), sph = new Sphere(new Vector3(), 4);
        // traffic recycles a gridlocked car only where the camera cannot see it
        c.setTrafficVisibility((x, z) => {
          pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          fr.setFromProjectionMatrix(pm);
          sph.center.set(x, 1, z);
          return fr.intersectsSphere(sph);
        });
        c.setNight(st.glow, st.lamp);
        diag.contextStats = c.stats;
        mark('ctx-in-scene');
        await compileFor(c.group);
        mark('ctx-compiled');
      }
      renderStep(0.1);
    })();
    cityPart.catch(() => {});
    await Promise.all([towerPart, cityPart]);
    await bakeReady(); // an unbaked first frame would visibly change when the atlas lands
    if (loader.attempt !== at) return;
    diag.phase = 'environment';
    // Finish rendering set-up while the label says so, then do the one blocking step (post-processing shaders).
    await paintOpportunity();
    renderer.shadowMap.needsUpdate = true;
    // One tiny render first: it compiles every pass and material program for a few hundred pixels of
    // raster work, then the full-size frame only pays for pixels. Programs do not depend on target size.
    span('warm-render', () => { resize(0.05); composer.render(); });
    mark('programs-warm');
    renderStep(0.6);
    span('first-frame', () => { resize(); composer.render(); });
    mark('first-frame-rendered');
    renderer.debug.checkShaderErrors = true; // later programs (rare) report errors as usual
    // The per-program check was off during start-up, so verify every program that was built meanwhile.
    { const gl = renderer.getContext(); for (const p of renderer.info.programs ?? []) { const prog = p.program as WebGLProgram; if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error('THREE.WebGLProgram: link failed', p.name, gl.getProgramInfoLog(prog)); } }
    P('rendering', 1);
    start();
    await nextFrame(); await nextFrame();
    mark('frames-presented');
    P('finalize', 1);
    diag.contextReady = !!ctx;
    diag.interactive = true; diag.phase = 'interactive';
    await loader.finish(at);
    mark('veil-gone');
    diag.phase = 'ready';
  } catch (e) {
    console.warn('start-up failed', e);
    if (loader.attempt !== at) return;
    // a tower that failed to load is retryable; anything later means this page cannot render
    fatal(tower ? 'The scene could not be prepared.' : 'The model could not be loaded.', true);
  } finally {
    if (bootProgress === P) bootProgress = null;
  }
}
// a page kept in the back/forward cache comes back as it was, so the walkthrough is only torn down for good
addEventListener('pagehide', (e) => { if (!e.persisted) interior?.dispose(); towerCtl.abort(); loader.cancel(); });
// ---------- loop ----------
/**
 * M3: Quality Controller (Iteration 6)
 *
 * Graceful degradation under sustained load, following the order from ROADMAP_v5.md:
 * 1. Bloom resolution (reduce to half/quarter)
 * 2. GTAO (disable on desktop)
 * 3. Tree LOD distance (reduce visible tree radius)
 * 4. City density (reduce building ring count) - not runtime-adjustable, skip
 * 5. DPR last, with floor of 0.85
 *
 * Each step is tried before the next. The controller tracks a "quality level" 0-4:
 * - Level 0: Full quality (DPR max, bloom full, GTAO on, trees full)
 * - Level 1: Bloom at half resolution
 * - Level 2: GTAO disabled (desktop only)
 * - Level 3: DPR reduced by 0.2 steps
 * - Level 4: DPR at floor (0.85)
 */
const DPR_FLOOR = 0.85;
let qualityLevel = 0;
let gtaoEnabled = !!gtao;
let last = performance.now(), emaDt = 1 / 60, slow = 0, fast = 0, clock = 0, frames = 0;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function tick(now: number) {
  // rAF timestamps are frame-start times and can precede `last` (taken inside an earlier task), so never go negative
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  clock += dt;
  frames++;

  if (scrubPending >= 0 && now - lastScrubApply > 100) { applyTod(scrubPending); lastScrubApply = now; scrubPending = -1; }
  if (envDirty && (!scrubbing || now - lastEnv > 100)) {
    // Use HDRI-based IBL when available, fall back to procedural sky. During a change of light the
    // sky is swapped once, at the midpoint, not at every preset passed on the way.
    light.updateHdriEnv(todCur); envDirty = false; lastEnv = now;
  }

  const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const sp = Math.min(1, Math.max(0, scrollY / maxScroll));
  const owned = interior?.update(dt) ?? false; // true while the walkthrough is flying, inside, or leaving
  if (owned !== storyHidden) { storyHidden = owned; story?.setHidden(owned); }
  if (owned) { /* the walkthrough owns the camera */ } else if (freeCam) {
    camera.position.set(...freeCam.p);
    camera.fov = freeCam.fov;
    camera.lookAt(...freeCam.t);
    camera.updateProjectionMatrix();
  } else rig.update(dt, sp);
  story?.update(sp);
  diag.prog = rig.prog;
  resetBtn.classList.toggle('show', rig.userOffset > 0.03 || (!embedded && scrollY > 80));

  if (tower) {
    // architectural reveal: the rooms behind the glass brighten while the camera studies the frame,
    // core and atrium. The glass itself stays opaque; v4 faded its opacity to 0.4 here.
    const p = rig.prog;
    const bump = smooth(0.46, 0.58, p) * (1 - smooth(0.7, 0.8, p));
    const mix = 0.15 + 0.3 * bump;
    tower.setInteriorMix(mix);
    diag.interiorMix = mix;
  }
  sky.mesh.position.copy(camera.position);
  sky.tick(reduce ? 0 : clock);
  ctx?.tick(reduce ? 0 : clock);
  // H5/H7: Update moving traffic with delta time and time-of-day
  ctx?.tickTraffic(reduce || trafficPaused ? 0 : dt, todCur, reduce || trafficPaused);
  // M2: Update cloud shadows with time-of-day strength and wind time
  ctx?.setCloudShadow(st.cloudShadow, reduce ? 0 : clock);

  updateReflection(dt); // before the counters reset, so a probe capture is not counted as frame cost
  renderer.info.reset(); // composer runs several passes; count them all, not just the last
  if (shaftPass) {
    const p = shaftSunP.copy(sunDir).multiplyScalar(2000).add(camera.position).project(camera);
    const facing = p.z < 1 ? 1 : 0;
    shaftPass.uniforms.uSun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    shaftPass.uniforms.uStr.value = facing * (0.02 + 0.13 * (1 - Math.min(1, Math.max(0, (sunDir.y - 0.12) / 0.5)))) * (1 - st.night) * (sunDir.y > -0.02 ? 1 : 0);
    shaftPass.enabled = shaftPass.uniforms.uStr.value > 0.002;
  }
  emaDt += (dt - emaDt) * 0.05;
  // M3: Quality controller - graceful degradation under sustained load
  // Disabled in capture mode to ensure consistent screenshot quality
  // Not during start-up or the reveal, whose compile spikes say nothing about steady state.
  if (!capture && diag.phase === 'ready' && !revealPass?.enabled) {
    // Detect sustained low/high FPS
    if (emaDt > 1 / 38) { slow++; fast = 0; } else if (emaDt < 1 / 56) { fast++; slow = 0; } else { slow = fast = 0; }

    // Degrade quality in order when slow for >90 frames (~1.5s at 60fps)
    if (slow > 90) {
      const cur = renderer.getPixelRatio();

      // Step 1: Reduce bloom resolution (half, then quarter)
      if (fx('bloom') && bloomScale > 0.5) {
        bloomScale = 0.5;
        sizePasses();
        slow = 0;
      }
      // Step 2: Disable GTAO on desktop
      else if (gtaoEnabled && gtao) {
        gtaoEnabled = false;
        gtao.enabled = false;
        slow = 0;
      }
      // Step 3+: Reduce DPR in 0.2 steps, floor at 0.85
      else if (cur > DPR_FLOOR) {
        setDpr(Math.max(DPR_FLOOR, cur - 0.2));
        slow = 0;
      }
      qualityLevel = (bloomScale < 1 ? 1 : 0) + (!gtaoEnabled && gtao ? 1 : 0) + (cur < q.dprMax ? 1 : 0);
    }

    // Restore quality when fast for >600 frames (~10s at 60fps)
    if (fast > 600) {
      const cur = renderer.getPixelRatio();

      // Restore in reverse order: DPR first, then GTAO, then bloom
      if (cur < q.dprMax) {
        setDpr(Math.min(q.dprMax, cur + 0.1));
        fast = 0;
      } else if (gtao && !gtaoEnabled) {
        gtaoEnabled = true;
        gtao.enabled = true;
        fast = 0;
      } else if (bloomScale < 1.0) {
        bloomScale = 1.0;
        sizePasses();
        fast = 0;
      }
      qualityLevel = (bloomScale < 1 ? 1 : 0) + (!gtaoEnabled && gtao ? 1 : 0) + (cur < q.dprMax ? 1 : 0);
      diag.qualityLevel = qualityLevel;
    }
  }

  composer.render();
  diag.fps = Math.round(1 / emaDt);
  diag.camera = [camera.position.x, camera.position.y, camera.position.z];
  { diag.drawCalls = renderer.info.render.calls; diag.triangles = renderer.info.render.triangles; }
}

function setDpr(v: number) {
  renderer.setPixelRatio(v);
  composer.setPixelRatio(v);
  sizePasses();
  diag.dpr = renderer.getPixelRatio();
}

function start() { loopEnabled = true; last = performance.now(); emaDt = 1 / 60; slow = fast = 0; renderer.setAnimationLoop(tick); }

/**
 * Audit hooks. `?tod=0..3` opens at a time of day (deep links and captures).
 * `?debug=1` exposes a free camera and traffic pause to the capture pipeline in
 * tests/audit; it is inert unless the flag is present.
 */
let freeCam: { p: [number, number, number]; t: [number, number, number]; fov: number } | null = null;
let trafficPaused = false;
{
  const t0 = Number(params.get('tod'));
  if (params.has('tod') && Number.isInteger(t0) && t0 >= 0 && t0 < TOD_COUNT) {
    todCur = t0;
    todBtns.forEach((b, k) => b.setAttribute('aria-checked', String(k === t0)));
    diag.todTarget = t0;
    applyTod(t0);
    requestAnimationFrame(() => placePill(t0));
  }
  if (params.get('debug') === '1') {
    (window as unknown as { __curvDebug: unknown }).__curvDebug = {
      scene, camera, rig,
      setFreeCam(p: [number, number, number], t: [number, number, number], fov = 40) { freeCam = { p, t, fov }; },
      clearFreeCam() { freeCam = null; },
      setTraffic(paused: boolean) { trafficPaused = paused; },
      setTodInstant(t: number) { todCur = t; applyTod(t); },
      get context() { return ctx; },
      validate() { return ctx?.validation() ?? null; },
      cars() { return ctx?.carSnapshot() ?? []; },
      /** Advance traffic by `seconds` of simulated time in fixed steps (deterministic). */
      stepTraffic(seconds: number) { for (let t = 0; t < seconds; t += 0.1) ctx?.tickTraffic(0.1, todCur, false); },
    };
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) renderer.setAnimationLoop(null); else if (loopEnabled) start();
});
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); renderer.setAnimationLoop(null); fatal('Graphics context was lost. Reload to continue.'); });
canvas.addEventListener('webglcontextrestored', () => location.reload());

placePill(todCur);
// Story layer (captions, rail, ?stop=, ?present=1, scrubber). Hidden while the user is inside an office.
const story = fx('story') ? installStory({ rig, setTod, setTodScalar, getTod: () => todCur, reduced: reduce }) : null;
if (embedded) {
  let settled = false;
  const ready = boot().then(settle).then(() => { settled = true; });
  ready.catch(() => {});
  let revealRun = 0;
  let session = 0; // bumped by every resume, so a leave that is still settling does not pause a new visit
  const tourUi = installTourUi({ q, story, canvas });
  const jumpTod = (i: number) => {
    dissolveEl?.remove(); dissolveRun++; scrubbing = false; todCur = i;
    todBtns.forEach((b, k) => b.setAttribute('aria-checked', String(k === i)));
    diag.todTarget = i;
    applyTod(i);
  };
  /** Back to the state of a first visit, so the next entry starts at the first stop in daylight. */
  async function leave() {
    const mine = session;
    document.documentElement.classList.remove('live');
    tourUi.end();
    story?.stop();
    setPanel(false);
    interior?.reset();
    // an office walk can only be left once it has arrived
    while (interior && interior.state !== 'idle' && mine === session) { interior.exit(); await new Promise((r) => setTimeout(r, 100)); }
    if (mine !== session) return;
    scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    rig.resetOffsets(); rig.snap(); rig.prog = 0;
    jumpTod(0);
    const until = performance.now() + 4000;
    while (performance.now() < until && (envDirty || (!!probe && !!ctx && cityMix < 1))) await new Promise((r) => setTimeout(r, 100));
    await nextFrame(); await nextFrame();
    if (mine === session) { loopEnabled = false; renderer.setAnimationLoop(null); }
  }
  (window as unknown as { curvEmbed: CurvEmbed }).curvEmbed = {
    ready,
    // start-up is most of the wait, settling (reflections, sky) is the rest
    progress: () => loader.actual * 0.92 + (settled ? 0.08 : 0),
    stage: () => (loader.state === 'ready' && !settled ? 'Setting the light' : loader.stage),
    start() {
      document.documentElement.classList.add('live');
      tourUi.begin();
      if (!q.mobile) light.preload();
    },
    escape() {
      if (tourUi.escape()) return true;
      if (!panel.hidden) { setPanel(false); return true; }
      if (interior?.inside) { interior.exit(); return true; }
      return !!story?.endTour();
    },
    leave,
    pause() { loopEnabled = false; renderer.setAnimationLoop(null); },
    resume() { session++; if (!loopEnabled) start(); },
    async reveal(url, ms, onStart) {
      const run = ++revealRun; // a newer call (exit, then enter again) takes over the pass
      const plate = await loadPlate(url);
      if (run !== revealRun) return plate.dispose();
      const u = revealPass!.uniforms;
      u.tPlate.value = plate;
      u.uP.value = 0;
      // framed before the first frame shows it, or the plate jumps on screen
      u.uAspect.value = camera.aspect;
      coverScale(plate, camera.aspect, u.uCover.value as Vector2);
      revealPass!.enabled = true;
      rig.resetOffsets(); rig.snap();
      if (!loopEnabled) start();
      await nextFrame(); await nextFrame();
      onStart();
      const t0 = performance.now();
      await new Promise<void>((done) => {
        const step = () => {
          const k = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
          u.uP.value = k * k * (3 - 2 * k);
          u.uAspect.value = camera.aspect;
          coverScale(plate, camera.aspect, u.uCover.value as Vector2);
          if (k < 1 && run === revealRun) setTimeout(step, 16); else done();
        };
        step();
      });
      if (run === revealRun) revealPass!.enabled = false;
      plate.dispose();
    },
  };
} else {
  mark('boot-start');
  void boot();
}

/** Wait until nothing is still popping in: environment map, city reflection (desktop only) and textures. */
async function settle(): Promise<void> {
  if (diag.failed) throw new Error(diag.failed);
  const until = performance.now() + 6000;
  const pending = () => !light.hdriReady() || (!!probe && !!ctx && cityMix < 1) || performance.now() < until - 5200;
  while (pending() && performance.now() < until) await new Promise((r) => setTimeout(r, 100));
  await nextFrame(); await nextFrame();
}
