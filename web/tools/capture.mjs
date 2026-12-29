// Screenshot sweep on the real GPU. Usage (from web/):
//   node tools/capture.mjs <baseUrl> <outDir> [--stops=0,1,2,3,4,5] [--tods=0,1,2,3] [--dev=desk,phone] [--q=fx=none] [--uncapped]
// --uncapped lifts vsync, so the frame times show render cost.
// Writes <dev>_<tod>_s<stop>.png and review.json (diagnostics, console errors, frame times).
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const [, , base = 'http://127.0.0.1:5173/', out = 'shots/v8', ...rest] = process.argv;
const opt = Object.fromEntries(rest.map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=')]; }));
const stops = (opt.stops ?? '0,1,2,3,4,5').split(',').map(Number);
const tods = (opt.tods ?? '0,1,2,3').split(',').map(Number);
const devs = (opt.dev ?? 'desk,phone').split(',');
const TOD = ['day', 'golden', 'dusk', 'night'];
const DEV = {
  desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...('uncapped' in opt ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])] });
const report = { errors: [], stats: {} };
for (const dev of devs) {
  const ctx = await browser.newContext({ ...DEV[dev], reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') report.errors.push(`${dev} ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => report.errors.push(`${dev} pageerror: ${e.message}`));
  page.on('requestfailed', (r) => report.errors.push(`${dev} reqfail: ${r.url()}`));
  await page.goto(`${base}?capture=1${opt.q ? `&${opt.q}` : ''}`);
  await page.waitForFunction(() => window.__curv && (window.__curv.contextReady || window.__curv.failed), null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  for (const t of tods) {
    await page.evaluate((i) => document.querySelector(`#tod button[data-t="${i}"]`).click(), t);
    await page.waitForTimeout(2200);
    for (const s of stops) {
      await page.evaluate((k) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * k / 5), s);
      await page.waitForTimeout(1600);
      await page.screenshot({ path: `${out}/${dev}_${TOD[t]}_s${s}.png` });
      report.stats[`${dev}_${TOD[t]}_s${s}`] = await page.evaluate(async () => {
        const dts = []; let last = performance.now();
        for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame((n) => { dts.push(n - last); last = n; r(); }));
        dts.sort((a, b) => a - b);
        const d = window.__curv;
        return { calls: d.drawCalls, tris: d.triangles, medianMs: dts[20], p95Ms: dts[37], heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null };
      });
    }
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/review.json`, JSON.stringify(report, null, 1));
console.log('errors', report.errors.length, report.errors.slice(0, 8));
