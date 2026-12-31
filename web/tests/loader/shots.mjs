// Before/after screenshots of every loader phase on three viewports.
// Usage: node tests/loader/shots.mjs <distDir> <outDir> [GL_ARGS in env]
// Phases that cannot be caught reliably by timing alone are held deliberately by delaying ONE network
// response (the model, or the city chunk) while the page does real work; that is a simulated slow
// network, not a faked loader state.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { chromium, devices } from '@playwright/test';

const [dist, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let p = new URL(req.url, 'http://x').pathname; if (p.endsWith('/')) p += 'walkthrough.html'; const f = path.join(path.resolve(dist), p); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const args = (process.env.GL_ARGS || '--use-angle=metal --ignore-gpu-blocklist --enable-gpu').split(' ');
const browser = await chromium.launch({ args });
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 } },
  tablet: { ...devices['iPad (gen 7)'], viewport: { width: 820, height: 1180 } },
  mobile: { ...devices['iPhone 13'] },
};
for (const p of Object.values(profiles)) delete p.defaultBrowserType;
const gone = (page) => page.waitForFunction(() => document.getElementById('veil')?.classList.contains('gone'), null, { timeout: 120000 });
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [name, opts] of Object.entries(profiles)) {
  const fresh = async (route) => {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    if (route) await route(page);
    return { ctx, page };
  };
  const shot = (page, n) => page.screenshot({ path: path.join(out, `${name}_${n}.png`) });
  // 1. earliest paint
  { const { ctx, page } = await fresh(); await page.goto(base, { waitUntil: 'commit' }); await settle(180); await shot(page, '1_early'); await ctx.close(); }
  // 2. model download held back: tower track open
  { const { ctx, page } = await fresh((pg) => pg.route('**/models/curv.glb', async (r) => { await settle(3500); await r.continue(); }));
    await page.goto(base, { waitUntil: 'commit' }); await settle(2200); await shot(page, '2_tower_loading'); await ctx.close(); }
  // 3. city chunk held back: environment track open
  { const { ctx, page } = await fresh((pg) => pg.route('**/assets/context-*.js', async (r) => { await settle(3500); await r.continue(); }));
    await page.goto(base, { waitUntil: 'commit' }); await settle(2200); await shot(page, '3_environment'); await ctx.close(); }
  // 4. completion transition, 280 ms into the veil lifting, then the settled day scene
  { const { ctx, page } = await fresh(); await page.goto(base, { waitUntil: 'commit' }); await gone(page); await settle(280); await shot(page, '4_completion'); await settle(2600); await shot(page, '5_day'); await ctx.close(); }
  // 5. night
  { const { ctx, page } = await fresh(); await page.goto(base + '?tod=3', { waitUntil: 'commit' }); await gone(page); await settle(3000); await shot(page, '6_night'); await ctx.close(); }
  console.log('done', name);
}
await browser.close(); server.close();
