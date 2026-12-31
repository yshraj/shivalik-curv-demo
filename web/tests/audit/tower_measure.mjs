#!/usr/bin/env node
/** Measures the loaded tower GLB in-browser: height, plan extents per level band, lean and plan rotation. */
import { chromium } from 'playwright';
const port = process.argv[2] ?? '4174';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: 'reduce' })).newPage();
await page.goto(`http://127.0.0.1:${port}/walkthrough.html?capture=1&debug=1`);
await page.waitForFunction(() => window.__curv?.ready, null, { timeout: 300000 });
const out = await page.evaluate(() => {
  const { scene } = window.__curvDebug;
  let root = null;
  scene.traverse((o) => { if (!root && /curv|tower/i.test(o.name) && o.children.length) root = o; });
  const names = []; scene.children.forEach((c) => names.push(c.name));
  if (!root) return { names };
  root.updateWorldMatrix(true, true);
  const pts = []; const v = new (root.position.constructor)();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(p.count / 20000));
    for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pts.push([v.x, v.y, v.z]); }
  });
  const ys = pts.map((p) => p[1]); const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const bands = [];
  for (const f of [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.97]) {
    const yc = y0 + f * (y1 - y0);
    const sl = pts.filter((p) => Math.abs(p[1] - yc) < 1.5);
    if (sl.length < 10) continue;
    const cx = sl.reduce((a, p) => a + p[0], 0) / sl.length, cz = sl.reduce((a, p) => a + p[2], 0) / sl.length;
    // principal axis of the slice = plan orientation
    let sxx = 0, szz = 0, sxz = 0;
    for (const p of sl) { const dx = p[0] - cx, dz = p[2] - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz) * 180 / Math.PI;
    const xs = sl.map((p) => p[0]), zs = sl.map((p) => p[2]);
    bands.push({ f, y: +yc.toFixed(1), cx: +cx.toFixed(1), cz: +cz.toFixed(1), axisDeg: +ang.toFixed(1), ex: +(Math.max(...xs) - Math.min(...xs)).toFixed(1), ez: +(Math.max(...zs) - Math.min(...zs)).toFixed(1) });
  }
  // floor slabs: histogram of horizontal-ish vertex heights
  return { name: root.name, y0: +y0.toFixed(2), y1: +y1.toFixed(2), height: +(y1 - y0).toFixed(2), bands };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
