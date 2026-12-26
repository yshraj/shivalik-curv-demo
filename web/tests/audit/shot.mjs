// Quick targeted captures. usage: node tests/audit/shot.mjs <url> <outdir> <stops e.g. 0,2,3> <tods e.g. 0,1> [desk|phone] [extra query]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [, , baseUrl, out, stopsArg = '0', todsArg = '0', vp = 'desk', extra = ''] = process.argv;
mkdirSync(out, { recursive: true });
const url = new URL(baseUrl); url.searchParams.set('capture', '1'); url.searchParams.set('debug', '1');
for (const [k, v] of new URLSearchParams(extra)) url.searchParams.set(k, v);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const opts = vp === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } };
const page = await (await browser.newContext({ ...opts, reducedMotion: 'reduce' })).newPage();
const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); }); page.on('pageerror', (e) => errs.push(e.message));
await page.goto(url.toString());
await page.waitForFunction(() => window.__curv?.phase === 'ready' || window.__curv?.failed, null, { timeout: 240000 });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const NAMES = ['day', 'golden', 'dusk', 'night'];
for (const t of todsArg.split(',').map(Number)) {
  await page.evaluate((t) => window.__curvDebug.setTodInstant(t), t); await frames(4);
  for (const s of stopsArg.split(',').map(Number)) {
    const p = s / 5;
    await page.evaluate((p) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * p), p);
    await page.waitForFunction((p) => Math.abs(window.__curv.prog - p) < 0.0015, p, { timeout: 120000 });
    await frames(4); await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${vp}_${NAMES[t]}_s${s}.png` });
  }
}
console.log(errs.length ? errs : 'ok');
await browser.close();
