#!/usr/bin/env node
/**
 * Reproducible visual audit capture for Shivalik CURV.
 *
 * Usage: node tests/audit/capture.mjs --out ../deliverables/web/v5_baseline [--label baseline] [--quick]
 * Requires `npm run preview` on 127.0.0.1:4173.
 *
 * Earlier capture scripts passed `?tod=` and `?scroll=` query params that the app never read, so
 * every "variant" was the same hero frame. This script drives the real controls instead:
 * - time of day through `?tod=N` (now parsed by main.ts) and verified via window.__curv.tod
 * - scroll by scrolling the document and waiting until the rig's progress converges
 * - inspection views through the `?debug=1` free camera
 * Every shot gets a metadata record (viewport, tier, tod, station, scroll, camera, build, time).
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg('out', '../deliverables/web/v5_audit_baseline'));
const LABEL = arg('label', 'baseline');
const QUICK = process.argv.includes('--quick');
const BASE = 'http://127.0.0.1:4173/';
const SHOTS = join(OUT, 'screenshots');

const VIEWPORTS = [
  { id: 'desk1920', w: 1920, h: 1080, category: 'desktop', touch: false },
  { id: 'desk1440', w: 1440, h: 900, category: 'desktop', touch: false },
  { id: 'tab1024', w: 1024, h: 768, category: 'tablet', touch: true },
  { id: 'mob390', w: 390, h: 844, category: 'mobile', touch: true },
  { id: 'mob430', w: 430, h: 932, category: 'mobile', touch: true },
];
const TODS = [{ i: 0, name: 'day' }, { i: 1, name: 'golden' }, { i: 2, name: 'dusk' }, { i: 3, name: 'night' }];
// The rig has six keys spread evenly over scroll progress (rig.ts KEYS).
const STATIONS = [
  { name: 'hero', s: 0.0 }, { name: 'approach', s: 0.2 }, { name: 'closeup', s: 0.4 },
  { name: 'westsweep', s: 0.6 }, { name: 'crown', s: 0.8 }, { name: 'aerial', s: 1.0 },
];
const INTERMEDIATE = [0.1, 0.3, 0.5, 0.7, 0.9];
// Inspection cameras in local metres (+x east, -z north). Positions are chosen to look at
// specific parts of the site, independent of the scroll path.
const FREECAMS = [
  { name: 'plan_wide', p: [0, 1100, 1], t: [0, 0, 0], fov: 60, purpose: 'Top-down layout, +/-630 m: roads vs buildings vs trees' },
  { name: 'plan_site', p: [0, 420, 1], t: [0, 0, 0], fov: 50, purpose: 'Top-down tower plot and adjacent roads, +/-195 m' },
  { name: 'oblique_ne', p: [260, 120, -260], t: [0, 10, 0], fov: 45, purpose: 'Oblique from NE: north ring, school block' },
  { name: 'oblique_nw', p: [-260, 120, -260], t: [0, 10, 0], fov: 45, purpose: 'Oblique from NW: boulevard, curved connector' },
  { name: 'oblique_sw', p: [-260, 120, 260], t: [0, 10, 0], fov: 45, purpose: 'Oblique from SW: south loop junctions' },
  { name: 'oblique_se', p: [260, 120, 260], t: [0, 10, 0], fov: 45, purpose: 'Oblique from SE: hero side, east service road' },
  { name: 'street_east', p: [70, 1.7, 90], t: [60, 2, 0], fov: 55, purpose: 'Pedestrian eye level on the east side of the plot' },
  { name: 'street_south', p: [-60, 1.7, 110], t: [40, 3, 90], fov: 55, purpose: 'Pedestrian eye level on the south road' },
  { name: 'street_west', p: [-110, 1.7, -20], t: [-40, 4, 10], fov: 55, purpose: 'Pedestrian eye level west of the tower' },
  { name: 'horizon_edge', p: [0, 60, 600], t: [0, 30, -400], fov: 50, purpose: 'Environment edge and far horizon' },
  { name: 'junction_low', p: [120, 35, 160], t: [60, 0, 80], fov: 45, purpose: 'Junction detail and road seams' },
  { name: 'tower_base', p: [70, 12, 30], t: [0, 8, 0], fov: 50, purpose: 'Tower base, plaza, drop-off' },
];

const records = [];
const errors = [];

async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = window.__curv;
    return !!d && (d.contextReady || !!d.failed) && document.getElementById('veil')?.classList.contains('gone');
  }, null, { timeout: 240_000 });
  await frames(page, 30);
}
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const diag = (page) => page.evaluate(() => ({ ...window.__curv }));

async function scrollTo(page, s) {
  await page.evaluate((s) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * s), s);
  await page.waitForFunction((s) => Math.abs(window.__curv.prog - s) < 0.003, s, { timeout: 60_000 }).catch(() => {});
  await frames(page, 8);
}

async function shoot(page, vp, meta) {
  const file = `${vp.id}_${meta.tod}_${meta.station}.png`;
  await page.screenshot({ path: join(SHOTS, file) });
  const d = await diag(page);
  const rec = {
    file, label: LABEL, viewport: `${vp.w}x${vp.h}`, category: vp.category, tier: d.mobile ? 'mobile' : 'desktop',
    tod: meta.tod, station: meta.station, scroll: meta.scroll ?? null, purpose: meta.purpose ?? '',
    camera: d.camera.map((v) => Math.round(v * 10) / 10), prog: Math.round(d.prog * 1000) / 1000, todValue: d.tod,
    fps: d.fps, drawCalls: d.drawCalls, triangles: d.triangles, build: d.build, capturedAt: new Date().toISOString(),
    reducedMotion: meta.reducedMotion ?? true,
  };
  records.push(rec);
  console.log(`  ${file}  calls=${d.drawCalls} tris=${d.triangles} cam=${rec.camera.join(',')}`);
}

async function newPage(browser, vp, reduced = true) {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1, hasTouch: vp.touch, isMobile: vp.category === 'mobile',
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver Message|GPU stall/.test(m.text())) errors.push({ vp: vp.id, text: m.text() }); });
  page.on('pageerror', (e) => errors.push({ vp: vp.id, text: `pageerror: ${e.message}` }));
  page.on('requestfailed', (r) => errors.push({ vp: vp.id, text: `requestfailed: ${r.url()}` }));
  return { ctx, page };
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const vps = QUICK ? VIEWPORTS.slice(1, 2) : VIEWPORTS;

  // 1. Station matrix: every viewport x time of day x camera key (reduced motion = deterministic frame).
  for (const vp of vps) {
    for (const tod of TODS) {
      const { ctx, page } = await newPage(browser, vp);
      await page.goto(`${BASE}?tod=${tod.i}&capture=1&debug=1`);
      await waitReady(page);
      console.log(`${vp.id} ${tod.name}`);
      for (const st of STATIONS) {
        await scrollTo(page, st.s);
        await shoot(page, vp, { tod: tod.name, station: st.name, scroll: st.s, purpose: `Scroll key ${st.name}` });
      }
      if (vp.id === 'desk1920' && tod.i === 0 && !QUICK) {
        for (const s of INTERMEDIATE) {
          await scrollTo(page, s);
          await shoot(page, vp, { tod: tod.name, station: `scroll${Math.round(s * 100)}`, scroll: s, purpose: 'Intermediate camera transition' });
        }
      }
      // 2. Inspection cameras on the 1440 desktop, day and night.
      if (vp.id === 'desk1440' && (tod.i === 0 || tod.i === 3)) {
        for (const fc of FREECAMS) {
          if (tod.i === 3 && !['plan_site', 'oblique_se', 'street_east', 'tower_base', 'horizon_edge'].includes(fc.name)) continue;
          await page.evaluate((fc) => window.__curvDebug.setFreeCam(fc.p, fc.t, fc.fov), fc);
          await frames(page, 10);
          await shoot(page, vp, { tod: tod.name, station: `free_${fc.name}`, purpose: fc.purpose });
        }
        await page.evaluate(() => window.__curvDebug.clearFreeCam());
      }
      await ctx.close();
    }
  }

  // 3. Scenarios with motion enabled: loading, time-of-day transition, orbit, traffic over time.
  if (!QUICK) {
    const vp = VIEWPORTS[1];
    const { ctx, page } = await newPage(browser, vp, false);
    await page.goto(`${BASE}?capture=1&debug=1`);
    await page.waitForTimeout(400);
    await shoot(page, vp, { tod: 'day', station: 'loading_early', purpose: 'Loader shortly after navigation', reducedMotion: false });
    await page.waitForFunction(() => window.__curv?.ready, null, { timeout: 240_000 });
    await shoot(page, vp, { tod: 'day', station: 'loading_tower_ready', purpose: 'Tower loaded, city still building', reducedMotion: false });
    await waitReady(page);
    await shoot(page, vp, { tod: 'day', station: 'loaded', purpose: 'First settled frame', reducedMotion: false });
    await page.click('#tod button[data-t="2"]');
    await page.waitForFunction(() => window.__curv.tod > 0.9 && window.__curv.tod < 1.4, null, { timeout: 60_000 }).catch(() => {});
    await shoot(page, vp, { tod: 'transition', station: 'tod_mid_transition', purpose: 'Mid day-to-dusk transition', reducedMotion: false });
    await page.waitForFunction(() => Math.abs(window.__curv.tod - 2) < 0.01, null, { timeout: 60_000 }).catch(() => {});
    await page.click('#tod button[data-t="0"]');
    await page.waitForFunction(() => Math.abs(window.__curv.tod) < 0.01, null, { timeout: 60_000 }).catch(() => {});
    await scrollTo(page, 0.2);
    const c = { x: vp.w / 2, y: vp.h / 2 };
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 320, c.y - 100, { steps: 12 }); await page.mouse.up();
    await page.waitForTimeout(2500);
    await shoot(page, vp, { tod: 'day', station: 'orbit_drag', scroll: 0.2, purpose: 'User orbit drag from the approach key', reducedMotion: false });
    await page.click('#reset');
    await page.waitForTimeout(3000);
    // traffic time series from a low oblique over the busiest junctions
    await page.evaluate(() => window.__curvDebug.setFreeCam([150, 60, 150], [40, 0, 40], 45));
    for (let k = 0; k < 4; k++) {
      await page.waitForTimeout(1500);
      await shoot(page, vp, { tod: 'day', station: `traffic_t${k}`, purpose: 'Traffic motion sequence, 1.5 s apart', reducedMotion: false });
    }
    await page.evaluate(() => window.__curvDebug.setFreeCam([0, 420, 1], [0, 0, 0], 50));
    for (let k = 0; k < 3; k++) {
      await page.waitForTimeout(2000);
      await shoot(page, vp, { tod: 'day', station: `traffic_plan_t${k}`, purpose: 'Traffic from above, 2 s apart', reducedMotion: false });
    }
    await ctx.close();
  }

  await browser.close();
  await writeFile(join(OUT, 'capture_index.json'), JSON.stringify({ label: LABEL, base: BASE, count: records.length, errors, records }, null, 2));
  const md = ['| File | Viewport | Category | Tier | ToD | Station | Scroll | Camera (x,y,z) | Calls | Tris | Build | Purpose |', '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...records.map((r) => `| ${r.file} | ${r.viewport} | ${r.category} | ${r.tier} | ${r.tod} | ${r.station} | ${r.scroll ?? '-'} | ${r.camera.join(', ')} | ${r.drawCalls} | ${r.triangles} | ${r.build} | ${r.purpose} |`)];
  await writeFile(join(OUT, 'SCREENSHOT_INDEX.md'), `# Screenshot index (${LABEL})\n\n${records.length} screenshots. Console errors: ${errors.length}.\n\n${md.join('\n')}\n`);
  console.log(`\n${records.length} screenshots, ${errors.length} errors -> ${OUT}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
