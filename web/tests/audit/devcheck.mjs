#!/usr/bin/env node
/**
 * Fast iteration check: boots one page, prints errors and context stats, and saves a handful of
 * inspection frames. Usage: node tests/audit/devcheck.mjs [port] [outDir] [w] [h]
 */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const port = process.argv[2] ?? '4174';
const out = process.argv[3] ?? '/tmp/curv-dev';
const W = Number(process.argv[4] ?? 1440), H = Number(process.argv[5] ?? 900);
const VIEWS = (process.env.VIEWS ?? 'plan_site,plan_wide,hero,approach,closeup,aerial,street_south,oblique_se').split(',');
const FREE = {
  plan_site: [[0, 420, 1], [0, 0, 0], 50], plan_wide: [[0, 1100, 1], [0, 0, 0], 60], plan_tight: [[10, 190, 1], [10, 0, 0], 50],
  oblique_se: [[260, 120, 260], [0, 10, 0], 45], oblique_nw: [[-260, 120, -260], [0, 10, 0], 45], oblique_ne: [[260, 120, -260], [0, 10, 0], 45], oblique_sw: [[-260, 120, 260], [0, 10, 0], 45],
  street_south: [[-60, 1.7, 110], [40, 3, 90], 55], street_east: [[70, 1.7, 90], [60, 2, 0], 55], street_west: [[-110, 1.7, -20], [-40, 4, 10], 55],
  junction_low: [[120, 35, 160], [60, 0, 80], 45], tower_base: [[70, 12, 30], [0, 8, 0], 50], horizon_edge: [[0, 60, 600], [0, 30, -400], 50],
  hero_top: [[230, 160, 60], [230, 0, 59], 50],
  junction_top: [[88, 60, 76], [88, 0, 75], 50], west_top: [[-70, 70, 0], [-70, 0, 0], 55],
};
const STATIONS = { hero: 0, approach: 0.2, closeup: 0.4, westsweep: 0.6, crown: 0.8, aerial: 1 };

await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver Message|GPU stall/.test(m.text())) errors.push(m.text()); if (m.type() === 'warning') errors.push('warn: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
const tod = process.env.TOD ?? '0';
await page.goto(`http://127.0.0.1:${port}/walkthrough.html?tod=${tod}&capture=1&debug=1`);
await page.waitForFunction(() => window.__curv && (window.__curv.contextReady || window.__curv.failed) && document.getElementById('veil')?.classList.contains('gone'), null, { timeout: 300000 });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
await frames(20);
const d = await page.evaluate(() => window.__curv);
console.log(JSON.stringify({ failed: d.failed, contextReady: d.contextReady, calls: d.drawCalls, tris: d.triangles, build: d.build, stats: d.contextStats }));
for (const v of VIEWS) {
  if (v in STATIONS) {
    await page.evaluate(() => window.__curvDebug.clearFreeCam());
    await page.evaluate((s) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * s), STATIONS[v]);
    await page.waitForFunction((s) => Math.abs(window.__curv.prog - s) < 0.003, STATIONS[v], { timeout: 60000 }).catch(() => {});
  } else {
    const [p, t, f] = FREE[v];
    await page.evaluate(([p, t, f]) => window.__curvDebug.setFreeCam(p, t, f), [p, t, f]);
  }
  await frames(8);
  await page.screenshot({ path: join(out, `${v}.png`) });
  const dd = await page.evaluate(() => window.__curv);
  console.log(v, 'calls', dd.drawCalls, 'tris', dd.triangles);
}
const real = errors.filter((e) => !/GL Driver Message|toNonIndexed/.test(e)); console.log('errors', errors.length, 'non-trivial', real.length, real.slice(0, 5).join('\n').slice(0, 3000));
await browser.close();
