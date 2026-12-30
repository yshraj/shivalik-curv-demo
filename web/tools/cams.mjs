// Fixed-camera visual baseline. Usage (from web/):
//   node tools/cams.mjs <baseUrl> <outDir> [--q=fx=...] [--dev=desk|phone] [--tods=0,1] [--views=a,b] [--set=benchmark]
// Needs ?debug=1 (exposes __curvDebug.setFreeCam / setTodInstant). Writes <view>_<tod>.png at full device resolution.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
const [, , base = 'http://127.0.0.1:4190/', out = 'shots/cams', ...rest] = process.argv;
const opt = Object.fromEntries(rest.map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=')]; }));
const dev = opt.dev ?? 'desk';
const tods = (opt.tods ?? '0,1').split(',').map(Number);
const TOD = ['day', 'golden', 'dusk', 'night'];
// three.js space: y up, tower at origin, roof about 120 m
let VIEWS = {
  hero: { p: [150, 70, 190], t: [0, 58, 0], fov: 38 },
  glass_close: { p: [34, 40, 46], t: [0, 52, 0], fov: 34 },
  glass_mid: { p: [110, 62, 120], t: [0, 62, 0], fov: 22 },
  concrete_base: { p: [14, 8, 26], t: [0, 14, 0], fov: 42 },
  ground_trees: { p: [55, 2.2, 70], t: [18, 9, 8], fov: 60 },
  road_ground: { p: [-40, 1.7, 60], t: [-10, 0, 0], fov: 55 },
  neighbours: { p: [330, 90, 330], t: [10, 35, 0], fov: 48 },
  low_angle: { p: [58, 3, 96], t: [0, 62, 0], fov: 50 },
  metal_close: { p: [30, 76, 34], t: [0, 74, 0], fov: 30 },
  plaza: { p: [62, 12, 52], t: [6, 4, 6], fov: 46 },
};
// --set=benchmark: use the shared fixed cameras (modeling/benchmark/cameras.json) so Cycles and three.js see the same views
if (opt.set === 'benchmark') {
  const cj = JSON.parse(readFileSync(new URL('../../modeling/benchmark/cameras.json', import.meta.url), 'utf8'));
  VIEWS = Object.fromEntries(Object.entries(cj.views).map(([k, v]) => [k, { p: v.p, t: v.t, fov: v.fov }]));
}
const views = opt.views ? opt.views.split(',') : Object.keys(VIEWS);
const DEV = {
  desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ ...DEV[dev], reducedMotion: 'reduce' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const q = `debug=1${opt.q ? `&${opt.q}` : ''}`;
await page.goto(`${base}?${q}`);
await page.waitForFunction(() => window.__curv && (window.__curv.contextReady || window.__curv.failed), null, { timeout: 180000 });
// benchmark captures are clean: hide every DOM overlay, keep only the WebGL canvas
if (opt.set === 'benchmark' || opt.clean === '1') await page.addStyleTag({ content: 'body > *:not(#gl){display:none !important}' });
await page.waitForTimeout(3000);
const written = [];
for (const t of tods) {
  await page.evaluate((k) => window.__curvDebug.setTodInstant(k), t);
  await page.waitForTimeout(1500);
  for (const v of views) {
    await page.evaluate(([p, tt, f]) => window.__curvDebug.setFreeCam(p, tt, f), [VIEWS[v].p, VIEWS[v].t, VIEWS[v].fov]);
    await page.waitForTimeout(1800);
    const name = `${v}_${TOD[t]}.png`;
    await page.screenshot({ path: `${out}/${name}` });
    written.push(name);
  }
}
await browser.close();
writeFileSync(`${out}/index.json`, JSON.stringify({ base, q, dev, written, errors: errors.slice(0, 20) }, null, 1));
console.log('wrote', written.length, 'errors', errors.length);
