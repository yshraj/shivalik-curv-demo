#!/usr/bin/env node
/** Steps traffic in 5 s increments for N minutes and tallies every validation finding. */
import { chromium } from 'playwright';
const port = process.argv[2] ?? '4174', minutes = +(process.argv[3] ?? 10), mobile = process.argv[4] === 'mobile';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' } : { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
await page.goto(`http://127.0.0.1:${port}/walkthrough.html?capture=1&debug=1`);
await page.waitForFunction(() => window.__curv?.contextReady, null, { timeout: 300000 });
const tally = {}, samples = {};
let prev = await page.evaluate(() => window.__curvDebug.cars()); const stuckAt = [];
for (let t = 5; t <= minutes * 60; t += 5) {
  const r = await page.evaluate(() => { window.__curvDebug.stepTraffic(5); return window.__curvDebug.validate(); });
  if (t % 60 === 0) { const cur = await page.evaluate(() => window.__curvDebug.cars()); stuckAt.push(cur.filter((c, k) => c.respawns === prev[k].respawns && Math.hypot(c.x - prev[k].x, c.z - prev[k].z) < 0.5).length); prev = cur; }
  for (const i of r.issues) { tally[i.check] = (tally[i.check] ?? 0) + 1; (samples[i.check] ??= []).length < 5 && samples[i.check].push(`t=${t} ${i.detail}`); }
}
const fin = await page.evaluate(() => window.__curvDebug.validate().recycledStuck);
console.log(JSON.stringify({ minutes, mobile, tally, samples, stationaryPerMinute: stuckAt, recycledStuck: fin }));
await browser.close();
