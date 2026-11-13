import '@fontsource-variable/inter';
import './style.css';
import {
  ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { detectQuality, TOWER } from './config';
import { Sky } from './sky';
import { makeState, sampleTod, TM_GAIN, TOD_COUNT } from './tod';
import { loadTower, type Tower } from './tower';
import { CameraRig } from './rig';
import type { Context } from './context';


const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('gl');
const veil = $('veil'), bar = $('bar'), ldStage = $('ldStage'), ldNum = $('ldNum'), ldSlow = $('ldSlow'), failEl = $('fail'), failMsg = $('failMsg');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const q = detectQuality();

// Capture and comparison switches. `?tm=` picks the tone-mapping curve (default stays ACES until
// the owner chooses). `?capture=1` freezes adaptive resolution so screenshots are never upscaled.
const params = new URLSearchParams(location.search);
const TONE_MAPS = { aces: ACESFilmicToneMapping, agx: AgXToneMapping, neutral: NeutralToneMapping } as const;
const tmKey = (params.get('tm') ?? 'neutral').toLowerCase();
const tmName: keyof typeof TONE_MAPS = tmKey in TONE_MAPS ? (tmKey as keyof typeof TONE_MAPS) : 'neutral';
const capture = params.get('capture') === '1';

const diag = {
  ready: false, contextReady: false, failed: '' as string, tod: 0, todTarget: 0, prog: 0,
  fps: 0, dpr: q.dprMax, drawCalls: 0, triangles: 0, mobile: q.mobile, contextStats: {} as Record<string, number>,
  camera: [0, 0, 0] as number[], interiorMix: 0.15, tm: 'aces' as string, capture: false,
};
(window as unknown as { __curv: typeof diag }).__curv = diag;

function fatal(msg: string, retry = false) {
  failMsg.textContent = msg;
  $('retry').style.display = retry ? '' : 'none';
  failEl.hidden = false;
  veil.classList.add('gone'); // never leave an error behind the loader
  diag.failed = msg;
}

let renderer: WebGLRenderer;
try {
  renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
} catch {
  fatal('WebGL is not available on this device.');
  throw new Error('webgl-unavailable');
}
renderer.setPixelRatio(q.dprMax);
renderer.outputColorSpace = 'srgb';
renderer.toneMapping = TONE_MAPS[tmName];
diag.tm = tmName;
diag.capture = capture;
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new Scene();
scene.fog = new FogExp2(0xc4d4e1, 0.0003);
const camera = new PerspectiveCamera(32, 1, 1.5, 7000);
const rig = new CameraRig(camera, q.mobile);

const sky = new Sky(q.cloudOctaves);
scene.add(sky.mesh);

const sun = new DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
const E = q.shadowExtent;
Object.assign(sun.shadow.camera, { left: -E, right: E, top: E, bottom: -E, near: 10, far: 1400 });
sun.shadow.bias = -0.00022;
sun.shadow.normalBias = 0.28;
sun.target.position.set(TOWER.cx, 40, TOWER.cz);
scene.add(sun, sun.target);
const hemi = new HemisphereLight(0xbcd6f0, 0x8b8777, 1);
scene.add(hemi);

// lightweight ground that exists from the first frame; the detailed city replaces its look when it arrives
const baseGround = new Mesh(new PlaneGeometry(14000, 14000), new MeshStandardMaterial({ color: new Color('#aaa291'), roughness: 1 }));
baseGround.rotation.x = -Math.PI / 2;
baseGround.position.y = -0.2;
baseGround.receiveShadow = true;
scene.add(baseGround);

// image-based lighting from the live sky
const pmrem = new PMREMGenerator(renderer);
const envScene = new Scene();
envScene.add(sky.envMesh);
// Without a floor the probe reflects sky in every direction, so glass lights up
// from below and loses the dark lower half that real curtain wall always has.
const envFloorMat = new MeshStandardMaterial({ color: new Color('#6d6a60'), roughness: 1 });
const envFloor = new Mesh(new PlaneGeometry(400, 400), envFloorMat);
envFloor.rotation.x = -Math.PI / 2;
envFloor.position.y = -6;
envScene.add(envFloor);
let envRT: WebGLRenderTarget | null = null;
function rebuildEnv() {
  const next = pmrem.fromScene(envScene, 0, 0.1, 100, { size: q.envSize });
  scene.environment = next.texture;
  envRT?.dispose();
  envRT = next;
}

// ---------- post ----------
// One multisampled HDR target for the whole chain, so MSAA survives the composer
// and tone mapping happens once, at the end, on linear values (OutputPass).
const rt = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: q.msaa });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
/**
 * Ground-truth ambient occlusion. Without it every object sits on the ground with
 * no contact at all, which is the difference between a render and a model - the
 * shadow line where a kerb meets a pavement is most of what reads as "photograph".
 */
let gtao: GTAOPass | null = null;
if (!q.mobile) {
  gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.blendIntensity = 1;
  gtao.updateGtaoMaterial({
    radius: 2.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.0,
    samples: 16, distanceFallOff: 1.0, screenSpaceRadius: false,
  });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 });
  composer.addPass(gtao);
}
const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.0, 0.62, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// Mobile renders without MSAA (q.msaa === 0) and v4 had no other anti-aliasing, so mullions and
// bay edges shimmered. SMAA runs after OutputPass because it expects tone-mapped sRGB input.
if (q.msaa === 0) composer.addPass(new SMAAPass());

let tower: Tower | null = null;
let ctx: Context | null = null;
const st = makeState();
const sunDir = new Vector3();
const themeNight = () => document.documentElement.dataset.theme === 'night';
let envDirty = true, lastEnv = 0;

function applyTod(t: number) {
  sampleTod(t, st);
  const az = (st.sunAz * Math.PI) / 180, el = (st.sunEl * Math.PI) / 180;
  sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 600);
  sun.color.copy(st.sunColor);
  sun.intensity = st.sunInt;
  hemi.color.copy(st.hemiSky); hemi.groundColor.copy(st.hemiGround); hemi.intensity = st.hemiInt;
  (scene.fog as FogExp2).color.copy(st.fog);
  (scene.fog as FogExp2).density = st.fogDensity;
  const gain = TM_GAIN[tmName];
  renderer.toneMappingExposure = st.exposure * (gain.day + (gain.night - gain.day) * st.night);
  scene.environmentIntensity = st.envInt;
  sky.set(sunDir, st);
  envFloorMat.color.copy(st.hemiGround).lerp(st.fog, 0.35);
  tower?.setNight(st.glow, st.washInt, st.facadeWash);
  ctx?.setNight(st.glow, st.lamp);
  bloom.strength = st.bloom;
  if (gtao) gtao.blendIntensity = st.aoInt;
  const night = t > 1.8;
  if (night !== themeNight()) {
    if (night) document.documentElement.dataset.theme = 'night'; else delete document.documentElement.dataset.theme;
  }
  renderer.shadowMap.needsUpdate = true;
  envDirty = true;
  diag.tod = t;
}

// ---------- UI ----------
const todEl = $('tod');
const pill = $('pill');
const todBtns = Array.from(todEl.querySelectorAll<HTMLButtonElement>('button'));
let todCur = 0, todFrom = 0, todTo = 0, todStart = 0, todDur = 3.2, todMoving = false;
function placePill(i: number) {
  const b = todBtns[i];
  pill.style.width = `${b.offsetWidth}px`;
  pill.style.transform = `translateX(${b.offsetLeft - 3}px)`;
}
function setTod(i: number) {
  todBtns.forEach((b, k) => b.setAttribute('aria-checked', String(k === i)));
  placePill(i);
  todFrom = todCur; todTo = i; todStart = performance.now() / 1000; todMoving = true;
  todDur = reduce ? 0.3 : 1.3 + Math.abs(i - todCur) * 0.85;
  diag.todTarget = i;
}
todBtns.forEach((b, i) => b.addEventListener('click', () => setTod(i)));
todEl.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const cur = todBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true');
  const n = Math.max(0, Math.min(TOD_COUNT - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
  setTod(n); todBtns[n].focus(); e.preventDefault();
});

const resetBtn = $('reset');
resetBtn.addEventListener('click', () => {
  rig.resetOffsets();
  scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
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
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  const dpr = renderer.getPixelRatio();
  composer.setSize(w, h);
  composer.setPixelRatio(dpr);
  bloom.resolution.set(w, h);
  gtao?.setSize(w, h);
  camera.aspect = w / h;
  // narrow screens need a wider vertical FOV to keep the tower framed
  camera.updateProjectionMatrix();
  placePill(todBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true'));
}
addEventListener('resize', resize);
resize();

// ---------- loading ----------
let progressVal = 0;   // real progress, 0..1
let shown = 0;         // displayed progress; chases real progress, never leads it
const t0 = performance.now();
const MIN_SHOW_MS = 1700; // the wordmark needs time to land even on a warm cache
let stageNow = 'Preparing';
const setProgress = (v: number, stage?: string) => {
  progressVal = Math.max(progressVal, v);
  if (stage) stageNow = stage;
};
function ldStep() {
  const elapsed = performance.now() - t0;
  // the readout may not finish before the minimum display time has elapsed
  const cap = progressVal >= 1 ? Math.min(1, elapsed / MIN_SHOW_MS) : 0.97;
  const target = Math.min(progressVal, cap);
  shown += (target - shown) * 0.07;
  if (target - shown < 0.0008) shown = target;
  bar.style.transform = `scaleX(${shown})`;
  ldNum.textContent = String(Math.round(shown * 100)).padStart(3, '0');
  // The label follows the displayed value, not the real pipeline: when loading is fast the readout still
  // counts up over MIN_SHOW_MS, and saying "Ready" at 30% looked like a bug.
  const label = stageNow === 'Ready' && shown < 0.995 ? 'Finishing' : stageNow;
  if (ldStage.textContent !== label) ldStage.textContent = label;
  if (elapsed > 9000 && progressVal < 1) ldSlow.hidden = false;
  if (!veil.classList.contains('gone')) requestAnimationFrame(ldStep);
}
requestAnimationFrame(ldStep);

async function boot() {
  failEl.hidden = true;
  setProgress(0.04, 'Preparing');
  ldSlow.hidden = true;
  applyTod(0);
  rebuildEnv();
  try {
    tower = await loadTower((f) => setProgress(0.04 + f * 0.4, 'Tower'));
  } catch (e) {
    console.warn('tower load failed', e);
    fatal('The model could not be loaded.', true);
    return;
  }
  scene.add(tower.group);
  applyTod(todCur);
  setProgress(0.5, 'Lighting');
  renderer.shadowMap.needsUpdate = true;
  diag.ready = true;

  let ctxDone = false;
  const lift = () => {
    if (veil.classList.contains('gone')) return;
    const wait = Math.max(0, MIN_SHOW_MS + 250 - (performance.now() - t0));
    setTimeout(() => { shown = 1; bar.style.transform = 'scaleX(1)'; ldNum.textContent = '100'; veil.classList.add('gone'); }, wait);
  };
  const timer = setTimeout(() => { if (!ctxDone) lift(); }, 7000);
  try {
    const mod = await import('./context');
    ctx = await mod.buildContext(q, renderer.capabilities.getMaxAnisotropy(), (l) => setProgress(l === 'ground' ? 0.6 : l === 'buildings' ? 0.75 : l === 'trees' ? 0.88 : 0.95, l === 'ground' ? 'Ground' : l === 'buildings' ? 'Neighbourhood' : l === 'trees' ? 'Planting' : 'Finishing'));
    scene.add(ctx.group);
    baseGround.visible = false;
    rig.setObstacles(ctx.obstacles);
    ctx.setNight(st.glow, st.lamp);
    diag.contextStats = ctx.stats;
    diag.contextReady = true;
  } catch (e) {
    console.warn('context unavailable, continuing with tower only', e);
  }
  ctxDone = true;
  clearTimeout(timer);
  renderer.shadowMap.needsUpdate = true;
  setProgress(1, 'Ready');
  requestAnimationFrame(() => requestAnimationFrame(lift));
}
$('retry').addEventListener('click', () => { progressVal = 0; shown = 0; void boot(); });

// ---------- loop ----------
const DPR_FLOOR = 0.85;
let last = performance.now(), emaDt = 1 / 60, slow = 0, fast = 0, clock = 0, frames = 0;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function tick(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  frames++;

  if (todMoving) {
    const k = Math.min(1, (now / 1000 - todStart) / todDur);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    todCur = todFrom + (todTo - todFrom) * e;
    applyTod(todCur);
    if (k >= 1) { todMoving = false; todCur = todTo; }
  }
  if (envDirty && (now - lastEnv > (q.mobile ? 260 : 130) || !todMoving)) {
    rebuildEnv(); envDirty = false; lastEnv = now;
  }

  const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const sp = Math.min(1, Math.max(0, scrollY / maxScroll));
  rig.update(dt, sp);
  diag.prog = rig.prog;
  resetBtn.classList.toggle('show', rig.userOffset > 0.03 || scrollY > 80);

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

  renderer.info.reset(); // composer runs several passes; count them all, not just the last
  composer.render();

  emaDt += (dt - emaDt) * 0.05;
  diag.fps = Math.round(1 / emaDt);
  diag.camera = [camera.position.x, camera.position.y, camera.position.z];
  { diag.drawCalls = renderer.info.render.calls; diag.triangles = renderer.info.render.triangles; }
  // adaptive resolution: step DPR down under sustained load, creep back up when there is headroom
  if (emaDt > 1 / 38) { slow++; fast = 0; } else if (emaDt < 1 / 56) { fast++; slow = 0; } else { slow = fast = 0; }
  const cur = renderer.getPixelRatio();
  // floor raised 0.7 to 0.85: at 0.7 the lit bays and mullions were visibly upscaled and soft
  if (capture) { slow = fast = 0; }
  else if (slow > 90 && cur > DPR_FLOOR) { setDpr(Math.max(DPR_FLOOR, cur - 0.2)); slow = 0; }
  else if (fast > 600 && cur < q.dprMax) { setDpr(Math.min(q.dprMax, cur + 0.1)); fast = 0; }
}

function setDpr(v: number) {
  renderer.setPixelRatio(v);
  composer.setPixelRatio(v);
  diag.dpr = renderer.getPixelRatio();
}

function start() { last = performance.now(); renderer.setAnimationLoop(tick); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) renderer.setAnimationLoop(null); else start();
});
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); renderer.setAnimationLoop(null); fatal('Graphics context was lost. Reload to continue.'); });
canvas.addEventListener('webglcontextrestored', () => location.reload());

placePill(0);
start();
void boot();
