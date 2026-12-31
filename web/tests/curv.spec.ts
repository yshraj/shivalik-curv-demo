import { test, expect, type Page, type TestInfo } from '@playwright/test';

/** The time-of-day controls sit in the panel behind the "Light & tour" button. */
const openPanel = (page: import('@playwright/test').Page) =>
  page.evaluate(() => { if (document.getElementById('panel')!.hidden) document.getElementById('opts')!.click(); });

type Diag = {
  ready: boolean; contextReady: boolean; failed: string; tod: number; todTarget: number; prog: number; fps: number;
  dpr: number; drawCalls: number; triangles: number; mobile: boolean; camera: number[]; interiorMix: number; tm: string; capture: boolean;
  qualityLevel: number; // M3: Quality controller level (0 = full quality)
  contextStats: Record<string, number>;
};
const BUDGET = {
  desktop: { calls: 200, tris: 1_500_000 },
  mobile: { calls: 90, tris: 400_000 },
};
const diag = (p: Page) => p.evaluate(() => (window as unknown as { __curv: Diag }).__curv);

function watch(page: Page) {
  const errors: string[] = [];
  const failed: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/GL Driver Message|GPU stall/.test(t)) return;
    errors.push(t);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => failed.push(r.url()));
  return { errors, failed };
}

async function boot(page: Page) {
  await page.goto('/walkthrough.html');
  await page.waitForFunction(() => {
    const d = (window as unknown as { __curv?: Diag }).__curv;
    return !!d && (d.contextReady || !!d.failed);
  }, null, { timeout: 150_000 });
  await page.waitForTimeout(1500);
}

const shot = (page: Page, info: TestInfo, name: string) =>
  page.screenshot({ path: `shots/${info.project.name}_${name}.png` });

test('loads tower and city with no console errors or failed requests, WebGL active, inside tier budget', async ({ page }, info) => {
  const w = watch(page);
  await boot(page);
  const d = await diag(page);
  expect(d.failed).toBe('');
  expect(d.ready).toBe(true);
  expect(d.contextReady).toBe(true);
  expect(d.drawCalls).toBeGreaterThan(5);
  // Per-tier budgets from deliverables/web/ROADMAP_v5.md section 3 (counted over every composer pass).
  // v4 raised the ceiling 80 -> 200 after a measured 148 failed it and had no triangle check.
  // The numbers below are budgets, not fitted to the current build: if a feature does not fit,
  // reduce the feature. Tablet uses the mobile tier (coarse pointer).
  const budget = d.mobile ? { calls: BUDGET.mobile.calls, tris: BUDGET.mobile.tris } : { calls: BUDGET.desktop.calls, tris: BUDGET.desktop.tris };
  info.annotations.push({ type: 'budget', description: `${d.mobile ? 'mobile' : 'desktop'} calls ${d.drawCalls}/${budget.calls}, triangles ${d.triangles}/${budget.tris}` });
  expect(d.drawCalls, `draw calls over the ${d.mobile ? 'mobile' : 'desktop'} budget`).toBeLessThanOrEqual(budget.calls);
  expect(d.triangles, `triangles over the ${d.mobile ? 'mobile' : 'desktop'} budget`).toBeLessThanOrEqual(budget.tris);
  expect(d.contextStats.trees).toBeGreaterThan(100);
  const gl = await page.evaluate(() => {
    const c = document.getElementById('gl') as HTMLCanvasElement;
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  });
  expect(gl).toBe(true);
  await shot(page, info, 'hero');
  expect(w.errors, w.errors.join('\n')).toEqual([]);
  expect(w.failed).toEqual([]);
});

test('no layout shift and no horizontal overflow', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await boot(page);
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls).toBeLessThan(0.1);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test('controls stay inside the viewport and are keyboard reachable', async ({ page }) => {
  await boot(page);
  for (const sel of ['#opts', '#mark']) {
    const b = await page.locator(sel).boundingBox();
    const vp = page.viewportSize()!;
    expect(b!.x).toBeGreaterThanOrEqual(0);
    expect(b!.x + b!.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(b!.y + b!.height).toBeLessThanOrEqual(vp.height + 0.5);
  }
  await openPanel(page);
  await page.locator('#tod button[data-t="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tod button[data-t="1"]')).toHaveAttribute('aria-checked', 'true');
});

test('day, evening and night change lighting continuously and the UI theme', async ({ page }, info) => {
  await boot(page);
  await openPanel(page);
  await page.click('#tod button[data-t="1"]');
  // poll rather than sleep: a software-rendered frame can take over a second
  await expect.poll(async () => (await diag(page)).tod, { timeout: 30_000 }).toBeGreaterThan(0);
  const mid = await diag(page);
  // a software frame can take over a second, so one frame may complete the whole blend
  expect(mid.tod).toBeLessThanOrEqual(1);
  await expect.poll(async () => (await diag(page)).tod, { timeout: 60_000 }).toBeCloseTo(1, 1);
  await shot(page, info, 'evening');
  await openPanel(page);
  await page.click('#tod button[data-t="2"]');
  await expect.poll(async () => (await diag(page)).tod, { timeout: 60_000 }).toBeCloseTo(2, 1);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  await shot(page, info, 'night');
  await openPanel(page);
  await page.click('#tod button[data-t="0"]');
  await expect.poll(async () => (await diag(page)).tod, { timeout: 60_000 }).toBeCloseTo(0, 1);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'night');
});

test('scroll drives the camera along the path and the interior brightens behind opaque glass', async ({ page }, info) => {
  await boot(page);
  // at rest the rooms are dim: the glass is opaque, so there is nothing to fade
  expect((await diag(page)).interiorMix).toBeCloseTo(0.15, 1);
  const a = (await diag(page)).camera;
  await page.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.35));
  await expect.poll(async () => {
    const c = (await diag(page)).camera;
    return Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  }, { timeout: 30_000 }).toBeGreaterThan(50);
  await shot(page, info, 'scroll35');
  await page.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.6));
  await expect.poll(async () => (await diag(page)).interiorMix, { timeout: 30_000 }).toBeGreaterThan(0.3);
  // iteration 1: v4 asserted glass opacity < 0.7 here, i.e. that the glass becomes see-through.
  // The reveal is now a brighter interior (uInteriorMix 0.15 -> 0.45); the glass stays opaque.
  expect((await diag(page)).interiorMix).toBeGreaterThan(0.3);
  await shot(page, info, 'scroll60_reveal');
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(4000);
  await shot(page, info, 'scroll100');
});

test('orbit, zoom constraints and reset', async ({ page, isMobile }, info) => {
  await boot(page);
  await page.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.2));
  await page.waitForTimeout(3500);
  const c0 = (await diag(page)).camera;
  const vp = page.viewportSize()!;
  const cx = vp.width / 2, cy = vp.height / 2;
  if (isMobile) {
    // horizontal swipe on the canvas orbits; vertical stays with the page
    await page.evaluate(([x, y]) => {
      const el = document.getElementById('gl')!;
      const fire = (t: string, px: number) => el.dispatchEvent(new PointerEvent(t, { pointerId: 7, clientX: px, clientY: y, bubbles: true, pointerType: 'touch' }));
      void x; fire('pointerdown', 120);
      for (let i = 1; i <= 12; i++) fire('pointermove', 120 + i * 18);
      fire('pointerup', 340);
    }, [cx, cy]);
  } else {
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 300, cy - 120, { steps: 12 });
    await page.mouse.up();
  }
  await page.waitForTimeout(2500);
  const c1 = (await diag(page)).camera;
  expect(Math.hypot(c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2])).toBeGreaterThan(8);
  await shot(page, info, 'orbited');
  // hard zoom-in: camera must never enter the tower envelope
  for (let i = 0; i < 20; i++) await page.keyboard.press('+');
  await page.locator('#gl').focus();
  for (let i = 0; i < 25; i++) await page.keyboard.press('+');
  await page.waitForTimeout(2500);
  const z = (await diag(page)).camera;
  expect(Math.hypot(z[0], z[2])).toBeGreaterThan(55);
  expect(z[1]).toBeGreaterThanOrEqual(2.2);
  await expect(page.locator('#reset')).toHaveClass(/show/);
  await page.click('#reset');
  await expect.poll(async () => (await diag(page)).prog, { timeout: 20_000 }).toBeLessThan(0.02);
  await page.waitForTimeout(3500);
  const c2 = (await diag(page)).camera;
  // M1: hero keyframe of the scroll path (rig.ts KEYS[0] - re-keyed for real OSM site in Iteration 6)
  expect(Math.hypot(c2[0] - 252, c2[1] - 18, c2[2] - 112)).toBeLessThan(8);
});

test('failed model request shows recovery UI and retry succeeds', async ({ page }) => {
  let block = true;
  await page.route('**/models/curv{,_lm}.glb', (r) => (block ? r.abort() : r.continue()));
  const w = watch(page);
  await page.goto('/walkthrough.html');
  await expect(page.locator('#fail')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#retry')).toBeVisible();
  block = false;
  await page.click('#retry');
  await page.waitForFunction(() => (window as unknown as { __curv: Diag }).__curv.contextReady, null, { timeout: 150_000 });
  await expect(page.locator('#fail')).toBeHidden();
  void w;
});

test('city context failure degrades to tower-only', async ({ page }) => {
  await page.route('**/assets/context-*.js', (r) => r.abort());
  await page.goto('/walkthrough.html');
  await page.waitForFunction(() => (window as unknown as { __curv?: Diag }).__curv?.ready, null, { timeout: 150_000 });
  await page.waitForTimeout(9000);
  await expect(page.locator('#veil')).toHaveClass(/gone/);
  expect((await diag(page)).contextReady).toBe(false);
  expect((await diag(page)).failed).toBe('');
});

test('background tab pauses rendering and resumes cleanly', async ({ page }) => {
  await boot(page);
  const before = (await diag(page)).prog;
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(2500);
  const d = await diag(page);
  expect(Number.isFinite(d.prog)).toBe(true);
  expect(d.prog).toBeCloseTo(before, 1);
  expect(d.fps).toBeGreaterThan(0);
});

test('fresh context under CPU and network throttling still loads', async ({ browser, isMobile }, info) => {
  test.skip(isMobile === true && info.project.name === 'tablet', 'covered by desktop and mobile');
  const ctx = await browser.newContext({ storageState: undefined });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const t0 = Date.now();
  await page.goto('/walkthrough.html');
  await page.waitForFunction(() => (window as unknown as { __curv?: Diag }).__curv?.ready === true, null, { timeout: 170_000 });
  const tTower = Date.now() - t0;
  await page.waitForFunction(() => (window as unknown as { __curv: Diag }).__curv.contextReady, null, { timeout: 170_000 });
  const tAll = Date.now() - t0;
  info.annotations.push({ type: 'throttled-load', description: `tower ${tTower} ms, city ${tAll} ms (4x CPU, 1.6 Mbps)` });
  const cookies = await ctx.cookies();
  expect(cookies.length).toBe(0);
  await page.screenshot({ path: `shots/${info.project.name}_throttled.png` });
  await ctx.close();
});
