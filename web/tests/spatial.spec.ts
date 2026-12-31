import { test, expect, type Page } from '@playwright/test';
/**
 * Spatial integrity of the scene built from src/site/site_data.json (OSM snapshot).
 * Every check runs on what the app actually placed, read back through ?debug=1.
 * Thresholds are absolute: nothing on a carriageway, no overlapping vehicles.
 * Reduced motion keeps the render loop from advancing traffic, so only stepTraffic() moves it
 * and two loads with the same seed must agree.
 */
type Report = {
  ok: boolean;
  count: Record<string, number>;
  metrics: Record<string, number>;
  issues: { check: string; detail: string }[];
  totals: Record<string, number>;
  recycledStuck: number;
};
type Car = { x: number; z: number; h: number; len: number; lane: number; onConnector: boolean; respawns: number };
type Dbg = { validate(): Report; cars(): Car[]; stepTraffic(s: number): void };
type Win = { __curvDebug: Dbg; __curv?: { contextReady: boolean; failed: string; mobile: boolean } };

test.use({ reducedMotion: 'reduce' });

async function boot(page: Page) {
  await page.goto('/walkthrough.html?capture=1&debug=1');
  await page.waitForFunction(() => {
    const d = (window as unknown as Win).__curv;
    return !!d && (d.contextReady || !!d.failed);
  }, null, { timeout: 150_000 });
}
const validate = (page: Page) => page.evaluate(() => (window as unknown as Win).__curvDebug.validate());
const cars = (page: Page) => page.evaluate(() => (window as unknown as Win).__curvDebug.cars());
const step = (page: Page, s: number) => page.evaluate((t) => (window as unknown as Win).__curvDebug.stepTraffic(t), s);
const isMobileTier = (page: Page) => page.evaluate(() => !!(window as unknown as Win).__curv?.mobile);
const detail = (r: Report) => r.issues.slice(0, 12).map((i) => `${i.check}: ${i.detail}`).join('\n');

test.describe('spatial integrity', () => {
  test('static placement: buildings, trees, lamps and parked cars are off carriageways and out of the plot', async ({ page }, info) => {
    await boot(page);
    const r = await validate(page);
    info.annotations.push({ type: 'totals', description: JSON.stringify(r.totals) });
    // osm_* findings are conflicts inside the source data itself; they must still be zero here
    expect(r.count, detail(r)).toEqual({});
    expect(r.ok).toBe(true);
    expect(r.totals.buildings).toBeGreaterThan(30);
    expect(r.totals.cars).toBeGreaterThan(30);
    // the mobile tier builds no street lamps (quality profile in config.ts)
    if (!(await isMobileTier(page))) expect(r.totals.lamps).toBeGreaterThan(40);
  });

  test('traffic stays on lanes, never overlaps and keeps moving over 5 simulated minutes', async ({ page }, info) => {
    test.setTimeout(400_000);
    await boot(page);
    let prev = await cars(page);
    let stillBefore = new Set<number>();
    for (let t = 30; t <= 300; t += 30) {
      await step(page, 30);
      const r = await validate(page);
      const traffic = Object.entries(r.count).filter(([k]) => /car|vehicle|lane/.test(k));
      expect(traffic, `t=${t}s\n${detail(r)}`).toEqual([]);
      const cur = await cars(page);
      expect(cur.length).toBe(prev.length);
      const same = cur.map((c, i) => ({ c, p: prev[i] })).filter(({ c, p }) => c.respawns === p.respawns);
      const moved = same.map(({ c, p }) => Math.hypot(c.x - p.x, c.z - p.z));
      // a wait of up to a minute at a junction is ordinary; standing still for two whole 30 s
      // intervals in a row is gridlock. Nobody may move faster than 80 km/h on average (a teleport).
      const stillNow = new Set(same.filter((_, k) => moved[k] < 0.5).map(({ c }) => cur.indexOf(c)));
      const gridlocked = [...stillNow].filter((k) => stillBefore.has(k));
      expect(gridlocked.length, `cars stationary for 60 s at t=${t}s: ${gridlocked.map((k) => `${cur[k].x.toFixed(0)},${cur[k].z.toFixed(0)}`).join(' ')}`).toBe(0);
      stillBefore = stillNow;
      expect(moved.filter((m) => m > 30 * 22).length, `teleported cars at t=${t}s`).toBe(0);
      prev = cur;
      if (t === 300) info.annotations.push({ type: 'traffic', description: `recycled out of gridlock in 300 s: ${r.recycledStuck}` });
    }
  });

  test('seeded people stand off carriageways and outside buildings', async ({ page }) => {
    await page.goto('/walkthrough.html?debug=1&capture=1');
    await page.waitForFunction(() => (window as unknown as { __curv?: { phase: string } }).__curv?.phase === 'ready', null, { timeout: 120_000 });
    const r = (await validate(page)) as unknown as { people: { count: number; violations: number } | null };
    expect(r.people?.count, 'figures placed').toBeGreaterThan(0);
    expect(r.people!.violations).toBe(0);
  });

  test('lane graph: every lane has an exit and dead ends near the site are rare', async ({ page }) => {
    await boot(page);
    const r = await validate(page);
    expect(r.metrics.lanes).toBeGreaterThan(100);
    expect(r.metrics.deadEndsWithin600m).toBeLessThanOrEqual(2);
    expect(r.count.lane_without_exit ?? 0).toBe(0);
  });

  test('traffic is deterministic for a fixed seed', async ({ page }) => {
    test.setTimeout(400_000);
    await boot(page);
    await step(page, 20);
    const a = await cars(page);
    // a second page in the same context: same device profile and quality tier, fresh JS realm.
    // The first closes first so the two software-GL scenes do not compete for the CPU.
    const p2 = await page.context().newPage();
    await page.close();
    await boot(p2);
    await step(p2, 20);
    const b = await cars(p2);
    expect(b.length).toBe(a.length);
    const maxDiff = Math.max(...a.map((c, i) => Math.hypot(c.x - b[i].x, c.z - b[i].z)));
    expect(maxDiff).toBeLessThan(0.01);
    await p2.close();
  });
});
