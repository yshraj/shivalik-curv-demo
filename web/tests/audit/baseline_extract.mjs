#!/usr/bin/env node
/** Dumps instance positions of the running build (buildings, trees, cars, lamps) to JSON for offline checks. */
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const port = process.argv[2] ?? '4173', out = process.argv[3] ?? '/tmp/baseline_instances.json';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(`http://127.0.0.1:${port}/walkthrough.html?capture=1&debug=1`);
await page.waitForFunction(() => window.__curv?.contextReady, null, { timeout: 300000 });
const dump = async () => page.evaluate(() => {
  const res = [];
  window.__curvDebug.scene.traverse((o) => {
    if (!o.isInstancedMesh) return;
    const e = o.instanceMatrix.array, n = o.count, pos = [];
    for (let i = 0; i < n; i++) pos.push([+e[i * 16 + 12].toFixed(2), +e[i * 16 + 13].toFixed(2), +e[i * 16 + 14].toFixed(2), +Math.atan2(-e[i * 16 + 2], e[i * 16]).toFixed(3), +Math.hypot(e[i*16], e[i*16+1], e[i*16+2]).toFixed(2), +Math.hypot(e[i*16+4], e[i*16+5], e[i*16+6]).toFixed(2), +Math.hypot(e[i*16+8], e[i*16+9], e[i*16+10]).toFixed(2)]);
    const path = []; let p = o; while (p) { path.push(p.name || p.type); p = p.parent; }
    res.push({ path: path.reverse().join('/'), verts: o.geometry.attributes.position.count, count: n, pos });
  });
  return res;
});
const t0 = await dump();
await page.waitForTimeout(6000);
const t1 = await dump();
await writeFile(out, JSON.stringify({ t0, t1 }));
console.log(t0.map((m) => `${m.path} verts=${m.verts} count=${m.count}`).join('\n'));
await browser.close();
