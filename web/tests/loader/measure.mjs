// Loader timing harness. Serves a built dist folder and records, per run, what the browser actually did
// between navigation and loader dismissal: paints, frame cadence, long tasks, network and our own marks.
// Usage: node tests/loader/measure.mjs <distDir> <label> [runs=5] [profile=desktop|mobile] [outFile]
// The same script is run against the pre-change build and the new build on the same machine.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices } from '@playwright/test';

const [dist, label, runsArg, profile = 'desktop', outFile] = process.argv.slice(2);
if (!dist || !label) { console.error('usage: measure.mjs <distDir> <label> [runs] [profile] [outFile]'); process.exit(1); }
const runs = Number(runsArg || 5);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'walkthrough.html';
  const f = path.join(path.resolve(dist), p);
  if (!f.startsWith(path.resolve(dist)) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || undefined,
  args: (process.env.GL_ARGS ? process.env.GL_ARGS.split(' ') : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']),
});

const INIT = () => {
  const S = { frames: [], samples: [], long: [], lastKey: '' };
  window.__m = S;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push({ s: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true });
  const tick = (t) => {
    S.frames.push(t);
    const v = document.getElementById('veil');
    if (v) {
      const num = document.getElementById('ldNum');
      const stage = document.getElementById('ldStage');
      const bar = document.getElementById('bar');
      const key = [v.className, num && num.textContent, stage && stage.textContent, v.dataset.state || ''].join('|');
      if (key !== S.lastKey) {
        S.lastKey = key;
        S.samples.push({ t, cls: v.className, num: num && num.textContent, stage: stage && stage.textContent, bar: bar && bar.style.transform, state: v.dataset.state || '', slow: !document.getElementById('ldSlow')?.hidden });
      }
    }
    if (!(v && v.classList.contains('gone')) || t < 100) requestAnimationFrame(tick); else S.gone = t;
  };
  requestAnimationFrame(tick);
};

const results = [];
for (let i = 0; i < runs; i++) {
  const opts = profile === 'mobile' ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1440, height: 900 } };
  delete opts.defaultBrowserType;
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  const reqs = [];
  page.on('requestfinished', async (r) => { reqs.push(r.url().replace(base, '')); });
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__m && window.__m.gone, null, { timeout: 170000 }).catch(() => {});
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const S = window.__m;
    const nav = performance.getEntriesByType('navigation')[0];
    const paints = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, p.startTime]));
    const marks = Object.fromEntries(performance.getEntriesByType('mark').filter((m) => m.name.startsWith('curv:')).map((m) => [m.name.slice(5), +m.startTime.toFixed(1)]));
    const measures = Object.fromEntries(performance.getEntriesByType('measure').filter((m) => m.name.startsWith('curv:')).map((m) => [m.name.slice(5), +m.duration.toFixed(1)]));
    const res = performance.getEntriesByType('resource').filter((e) => /curv\.glb|draco|context|three|index-/.test(e.name)).map((e) => ({ n: e.name.split('/').slice(-1)[0], start: +e.startTime.toFixed(1), end: +e.responseEnd.toFixed(1), size: e.transferSize }));
    const fr = S.frames;
    const gaps = [];
    for (let k = 1; k < fr.length; k++) gaps.push(fr[k] - fr[k - 1]);
    const d = window.__curv || {};
    return {
      domContentLoaded: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, paints, marks, measures, res,
      firstRaf: fr[0], frames: fr.length, gone: S.gone ?? null,
      maxGap: Math.max(0, ...gaps), gapsOver50: gaps.filter((g) => g > 50).length, gapsOver100: gaps.filter((g) => g > 100).length,
      p95gap: gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length * 0.95)] ?? 0,
      long: S.long, samples: S.samples, diag: { ready: d.ready, contextReady: d.contextReady, failed: d.failed, timings: d.timings },
    };
  });
  r.requests = reqs;
  results.push(r);
  const g = r.gone;
  console.log(`[${label}#${i}] FP ${r.paints['first-paint']?.toFixed(0)} FCP ${r.paints['first-contentful-paint']?.toFixed(0)} firstRaf ${r.firstRaf?.toFixed(0)} gone ${g?.toFixed(0)} longtasks ${r.long.length} (max ${Math.max(0, ...r.long.map((l) => l.d)).toFixed(0)}ms) maxFrameGap ${r.maxGap.toFixed(0)} gaps>100 ${r.gapsOver100}`);
  await ctx.close();
}
await browser.close();
server.close();
const out = outFile || `test-results/loader-${label}-${profile}.json`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ label, profile, runs: results }, null, 1));
console.log('wrote', out);
