// V6 before/after captures, behaviour snapshot and real-GPU frame cost.
// usage: node tests/audit/v6_capture.mjs <url> <outdir> <equiv|review|behaviour|perf> [extra query, e.g. fx=none]
//   equiv     SwiftShader, reduced motion, canvas pixels only: compare two builds pixel by pixel
//   review    real GPU (Metal), full page, all stops and times of day, desktop and phone
//   behaviour camera per stop, TOD samples, seeded traffic, request counts, scene stats (JSON)
//   perf      real GPU with the frame-rate limit off: median frame time, draw calls, triangles
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const [, , baseUrl = 'http://127.0.0.1:4180/', out = 'shots/v6', mode = 'review', extra = ''] = process.argv;
mkdirSync(out, { recursive: true });
const equiv = mode === 'equiv' || mode === 'behaviour';
const args = equiv ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist'];
if (mode === 'perf') args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');

const url = new URL(baseUrl);
url.searchParams.set('capture', '1');
url.searchParams.set('debug', '1');
for (const [k, v] of new URLSearchParams(extra)) url.searchParams.set(k, v);

const DESK = { name: 'desk', viewport: { width: 1440, height: 900 }, deviceScaleFactor: mode === 'perf' ? 2 : 1 };
const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const STOPS = 6;
const TODS = ['day', 'golden', 'dusk', 'night'];

const browser = await chromium.launch({ args });
const errors = [];
const result = {};

for (const vp of [DESK, PHONE]) {
  const { name, ...opts } = vp;
  const ctx = await browser.newContext({ ...opts, reducedMotion: mode === 'perf' ? 'no-preference' : 'reduce' });
  const page = await ctx.newPage();
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name} pageerror ${e.message}`));
  page.on('requestfailed', (r) => errors.push(`${name} requestfailed ${r.url()}`));
  page.on('request', (r) => requests.push(new URL(r.url()).pathname.replace(/-[\w-]{8}(\.\w+)$/, '$1')));
  await page.goto(url.toString());
  await page.waitForFunction(() => window.__curv?.phase === 'ready' || window.__curv?.failed, null, { timeout: 240000 });

  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const goto = async (stop) => {
    const p = stop / (STOPS - 1);
    await page.evaluate((p) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * p), p);
    await page.waitForFunction((p) => Math.abs(window.__curv.prog - p) < 0.0015, p, { timeout: 120000 });
    await frames(3);
  };
  const tod = async (t) => { await page.evaluate((t) => window.__curvDebug.setTodInstant(t), t); await frames(4); };

  if (mode === 'equiv') {
    await page.addStyleTag({ content: 'body > *:not(canvas) { visibility: hidden !important; }' });
    for (let t = 0; t < TODS.length; t++) {
      await tod(t);
      for (let s = 0; s < STOPS; s++) { await goto(s); await page.screenshot({ path: `${out}/${name}_${TODS[t]}_s${s}.png`, timeout: 120000 }); }
    }
  } else if (mode === 'review') {
    for (let t = 0; t < TODS.length; t++) {
      await tod(t);
      for (let s = 0; s < STOPS; s++) {
        await goto(s); await page.waitForTimeout(700);
        await page.screenshot({ path: `${out}/${name}_${TODS[t]}_s${s}.png` });
      }
    }
  } else if (mode === 'behaviour') {
    const r = (result[name] = { camera: [], tod: [] });
    for (let s = 0; s < STOPS; s++) { await goto(s); r.camera.push(await page.evaluate(() => window.__curv.camera.map((v) => +v.toFixed(2)))); }
    await goto(0);
    for (let t = 0; t <= 3; t += 0.25) {
      await tod(t);
      r.tod.push(await page.evaluate(() => {
        const s = window.__curvDebug.scene;
        const sun = s.children.find((o) => o.isDirectionalLight);
        return { t: window.__curv.tod, sun: sun.position.toArray().map((v) => +v.toFixed(2)), int: +sun.intensity.toFixed(3), env: +s.environmentIntensity.toFixed(3), fog: +s.fog.density.toFixed(6) };
      }));
    }
    await tod(0);
    r.cars = await page.evaluate(() => { window.__curvDebug.stepTraffic(60); return window.__curvDebug.cars().map((c) => [+c.x.toFixed(2), +c.z.toFixed(2), +c.h.toFixed(3)]); });
    r.stats = await page.evaluate(() => window.__curv.contextStats);
    r.frame = await page.evaluate(() => ({ calls: window.__curv.drawCalls, triangles: window.__curv.triangles }));
    r.requests = requests.reduce((a, p) => ((a[p] = (a[p] ?? 0) + 1), a), {});
  } else if (mode === 'perf') {
    const r = (result[name] = { stops: [], timings: await page.evaluate(() => window.__curv.timings) });
    for (const t of [0, 3]) {
      await tod(t);
      for (let s = 0; s < STOPS; s++) {
        await goto(s); await page.waitForTimeout(800);
        r.stops.push(await page.evaluate(([s, t]) => new Promise((done) => {
          const dt = []; let last = performance.now(); const end = last + 2500;
          const f = (now) => {
            dt.push(now - last); last = now;
            if (now < end) return requestAnimationFrame(f);
            dt.sort((a, b) => a - b);
            done({ stop: s, tod: t, ms: +dt[dt.length >> 1].toFixed(2), p95: +dt[Math.floor(dt.length * 0.95)].toFixed(2), calls: window.__curv.drawCalls, triangles: window.__curv.triangles });
          };
          requestAnimationFrame(f);
        }), [s, TODS[t]]));
      }
    }
  }
  console.log(name, 'done');
  await ctx.close();
}
result.errors = errors;
writeFileSync(`${out}/${mode}.json`, JSON.stringify(result, null, 1));
console.log(errors.length ? errors.join('\n') : 'no console errors / failed requests');
await browser.close();
