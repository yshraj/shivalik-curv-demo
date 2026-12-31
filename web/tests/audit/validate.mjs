#!/usr/bin/env node
/** Prints the in-browser spatial validation report, at t=0 and after simulated traffic time. */
import { chromium } from 'playwright';
const port = process.argv[2] ?? '4174';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })).newPage();
await page.goto(`http://127.0.0.1:${port}/walkthrough.html?capture=1&debug=1`);
await page.waitForFunction(() => window.__curv?.contextReady, null, { timeout: 300000 });
const report = (label) => page.evaluate(() => window.__curvDebug.validate()).then((r) => {
  console.log(`\n== ${label}`, JSON.stringify({ ok: r.ok, count: r.count, metrics: r.metrics, totals: r.totals }));
  const by = {};
  for (const i of r.issues) (by[i.check] ??= []).push(i.detail);
  for (const [k, v] of Object.entries(by)) console.log(`  ${k}: ${v.slice(0, 6).join(' | ')}`);
  return r;
});
await report('t=0');
let prev = await page.evaluate(() => window.__curvDebug.cars());
for (const t of [30, 90, 180]) {
  await page.evaluate((s) => window.__curvDebug.stepTraffic(s), t === 30 ? 30 : 60);
  await report(`t=${t}s`);
  const cur = await page.evaluate(() => window.__curvDebug.cars());
  const recycled = cur.filter((c, i) => c.respawns !== prev[i].respawns).length;
  const moved = cur.map((c, i) => (c.respawns !== prev[i].respawns ? -1 : Math.hypot(c.x - prev[i].x, c.z - prev[i].z))).filter((m) => m >= 0);
  const still = moved.filter((m) => m < 0.5).length;
  const jumps = moved.filter((m) => m > (t === 30 ? 30 : 60) * 22).length; // faster than 80 km/h average = teleport
  console.log(`  recycled at off-screen sources: ${recycled}`);
  console.log(`  movement: median ${moved.sort((a, b) => a - b)[moved.length >> 1].toFixed(1)} m, stationary ${still}/${cur.length}, implausible jumps ${jumps}`);
  prev = cur;
}
await browser.close();
