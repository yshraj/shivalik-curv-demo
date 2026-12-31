import { test, expect, type Page } from '@playwright/test';

/**
 * Floor click and walkthrough. Runs on the desktop and phone projects. Uses ?debug=1 hooks
 * (window.__curv for the frame counters, window.__curvInterior for the walkthrough).
 */
const DISCLAIMER = 'Illustrative fit-out. Interior layout, finishes and furniture are not from Shivalik Group or INI Design Studio.';
const COMMERCIAL = /(₹|\bRs\.?\s?\d|\bINR\b|\bprice|\bper\s?sq|sq\.?\s?(ft|m)\b|\bsqft\b|\bBHK\b|\bavailab|\binventory|\bbook(ing)?\b|\bsold\b|\bunit(s)?\s+left)/i;

type Curv = { drawCalls: number; triangles: number; camera: number[]; prog: number; phase: string };
const curv = (p: Page) => p.evaluate(() => (window as unknown as { __curv: Curv }).__curv);
const hook = <T>(p: Page, fn: string, ...args: unknown[]) =>
  p.evaluate(([f, a]) => {
    const h = (window as unknown as { __curvInterior: Record<string, (...x: unknown[]) => unknown> }).__curvInterior;
    return h[f as string](...(a as unknown[]));
  }, [fn, args] as const) as Promise<T>;
const state = (p: Page) => p.evaluate(() => (window as unknown as { __curvInterior: { state: string } }).__curvInterior.state);

async function boot(page: Page) {
  const errors: string[] = [];
  const interiorReqs: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (/interior-.*\.js/.test(r.url())) interiorReqs.push(r.url()); });
  await page.goto('/walkthrough.html?debug=1');
  await page.waitForFunction(() => (window as unknown as { __curv?: { phase: string } }).__curv?.phase === 'ready', null, { timeout: 120_000 });
  await page.waitForTimeout(400);
  return { errors, interiorReqs };
}
const tower = (page: Page) => page.mouse.click(720, 450); // the hero view centres the tower
/** Wait until the camera and scroll progress stop moving (the rig damps toward its target over many frames). */
async function settle(page: Page) {
  // three identical samples 1.5 s apart: under software GL a single pair can land mid-damping
  const seen: string[] = [];
  await expect.poll(async () => {
    const c = await curv(page);
    seen.push([c.camera[0], c.camera[1], c.camera[2], c.prog].map((v) => v.toFixed(3)).join(','));
    const n = seen.length;
    return n >= 3 && seen[n - 1] === seen[n - 2] && seen[n - 2] === seen[n - 3];
  }, { timeout: 120_000, intervals: [1500] }).toBe(true);
}

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flow');

  test('no interior code is requested before the first Enter; a click opens the panel; Enter loads one chunk', async ({ page }) => {
    const { errors, interiorReqs } = await boot(page);
    expect(interiorReqs, 'no interior chunk before any click').toEqual([]);
    await tower(page);
    await page.waitForTimeout(450);
    const panel = page.locator('#floorPanel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('h2')).toHaveText(/Level \d+/);
    await expect(panel).toContainText(DISCLAIMER);
    expect(await panel.innerText()).not.toMatch(COMMERCIAL);
    expect(interiorReqs, 'opening the panel does not load the walkthrough').toEqual([]);
    await page.locator('#floorPanel .fpPrimary').click();
    await expect.poll(() => state(page), { timeout: 90_000 }).toBe('inside');
    expect(interiorReqs.length, 'exactly one interior chunk').toBe(1);
    expect(errors.filter((e) => !/glass probe/.test(e))).toEqual([]);
  });

  test('exit restores the tower view mid-scroll and after an orbit and zoom', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => scrollTo(0, Math.max(1, document.documentElement.scrollHeight - innerHeight) * 0.3));
    await settle(page);
    await page.mouse.move(600, 450); await page.mouse.down(); await page.mouse.move(680, 470, { steps: 8 }); await page.mouse.up();
    await page.keyboard.press('+');
    await settle(page);
    const before = await curv(page);
    const scrollBefore = await page.evaluate(() => scrollY);
    await tower(page); await page.waitForTimeout(450);
    await page.locator('#floorPanel .fpPrimary').click();
    await expect.poll(() => state(page), { timeout: 90_000 }).toBe('inside');
    await page.keyboard.press('+'); await page.keyboard.press('0'); // must not reach the rig
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await expect.poll(() => state(page), { timeout: 60_000 }).toBe('idle');
    await settle(page);
    const after = await curv(page);
    expect(Math.hypot(after.camera[0] - before.camera[0], after.camera[1] - before.camera[1], after.camera[2] - before.camera[2]), 'camera restored').toBeLessThan(0.5);
    expect(Math.abs(after.prog - before.prog)).toBeLessThan(0.01);
    expect(await page.evaluate(() => scrollY)).toBeCloseTo(scrollBefore, 0);
  });

  test('a drag never opens the panel; a double-click leaves no panel open', async ({ page }) => {
    await boot(page);
    await page.mouse.move(720, 450); await page.mouse.down(); await page.mouse.move(770, 450, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(500);
    await expect(page.locator('#floorPanel')).toBeHidden();
    await page.mouse.dblclick(720, 450);
    await page.waitForTimeout(500);
    await expect(page.locator('#floorPanel')).toBeHidden();
  });

  test('walk, wall blocking, exit restores the tower view, and the budget holds', async ({ page }) => {
    const { errors } = await boot(page);
    await tower(page); await page.waitForTimeout(450);
    const before = await curv(page);
    await page.locator('#floorPanel .fpPrimary').click();
    await expect.poll(() => state(page), { timeout: 90_000 }).toBe('inside');
    await page.waitForTimeout(400);
    const inside = await curv(page);
    expect(inside.drawCalls, 'draw calls inside').toBeLessThanOrEqual(200);
    expect(inside.triangles, 'triangles inside').toBeLessThanOrEqual(1_500_000);
    const d0 = await hook<{ x: number; z: number }>(page, 'debug');
    await page.keyboard.down('w');
    // poll for distance: frames are slow under software GL, so a fixed wait would measure nothing
    await expect.poll(async () => { const d = await hook<{ x: number; z: number }>(page, 'debug'); return Math.hypot(d.x - d0.x, d.z - d0.z); }, { timeout: 60_000 }).toBeGreaterThan(0.3);
    await page.keyboard.up('w');
    expect(await hook<boolean>(page, 'teleport', 1000, 1000), 'cannot teleport off the plate').toBe(false);
    // first Esc frees the mouse, second leaves
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await hook<{ armed: boolean }>(page, 'debug')).armed).toBe(true);
    expect(await state(page)).toBe('inside');
    await page.keyboard.press('Escape');
    await expect.poll(() => state(page), { timeout: 10_000 }).toBe('idle');
    await page.waitForTimeout(800);
    const after = await curv(page);
    const moved = Math.hypot(after.camera[0] - before.camera[0], after.camera[1] - before.camera[1], after.camera[2] - before.camera[2]);
    expect(moved, 'camera back within 0.5 m of the tower view').toBeLessThan(0.5);
    expect(Math.abs(after.prog - before.prog), 'scroll progress unchanged').toBeLessThan(0.01);
    expect(errors.filter((e) => !/glass probe/.test(e))).toEqual([]);
  });

  test('the door opens with E and closes again, and its collider follows', async ({ page }) => {
    await boot(page);
    await tower(page); await page.waitForTimeout(450);
    await page.locator('#floorPanel .fpPrimary').click();
    await expect.poll(() => state(page), { timeout: 90_000 }).toBe('inside');
    const dbg = await hook<{ doors: { mid: { x: number; z: number }; a: number }[] }>(page, 'debug');
    const m = dbg.doors[0].mid;
    // stand on the north side of the door (inside the room), press E, then walk onto the gap
    expect(await hook<boolean>(page, 'teleport', m.x, m.z + 1.0)).toBe(true);
    expect(await hook<boolean>(page, 'teleport', m.x, m.z), 'closed door blocks the gap').toBe(false);
    await page.keyboard.press('e');
    const angle = () => hook<{ doors: { a: number }[] }>(page, 'debug').then((d) => d.doors[0].a);
    await expect.poll(angle, { timeout: 90_000 }).toBeGreaterThan(1.2);
    expect(await hook<boolean>(page, 'teleport', m.x, m.z), 'open door lets the walker through').toBe(true);
    await hook<boolean>(page, 'teleport', m.x, m.z + 1.0);
    await page.keyboard.press('e');
    await expect.poll(angle, { timeout: 90_000 }).toBeLessThan(0.2);
    expect(await hook<boolean>(page, 'teleport', m.x, m.z), 'closed again').toBe(false);
  });

  test('ten enter and exit cycles keep the object counts flat and raise no errors', async ({ page }) => {
    test.setTimeout(900_000);
    const { errors } = await boot(page);
    type Stats = { geometries: number; textures: number; programs: number };
    const after: Stats[] = [];
    for (let i = 0; i < 10; i++) {
      await tower(page);
      await expect(page.locator('#floorPanel')).toBeVisible({ timeout: 120_000 });
      await page.locator('#floorPanel .fpPrimary').click();
      await expect.poll(() => state(page), { timeout: 120_000 }).toBe('inside');
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await expect.poll(() => state(page), { timeout: 120_000 }).toBe('idle');
      after.push(await hook<Stats>(page, 'rendererStats'));
    }
    // the first cycle may add the walkthrough's programs once; after that the renderer counts must not grow
    const first = after[1];
    for (const s of after.slice(1)) {
      expect(s.geometries, `geometries after cycle: ${JSON.stringify(after)}`).toBeLessThanOrEqual(first.geometries);
      expect(s.textures, `textures after cycle: ${JSON.stringify(after)}`).toBeLessThanOrEqual(first.textures);
      expect(s.programs, `programs after cycle: ${JSON.stringify(after)}`).toBeLessThanOrEqual(first.programs);
    }
    expect(errors.filter((e) => !/glass probe/.test(e))).toEqual([]);
  });

  test('a scripted 60 s walk on a real floor breaks no rule', async ({ page }) => {
    await boot(page);
    for (const level of [14, 28]) {
      const r = await page.evaluate((l) => (window as unknown as { __curvInterior: { walkCheck(l: number, s: number, seed: number): Promise<{ steps: number; bad: number; contacts: number }> } }).__curvInterior.walkCheck(l, 60, 7 + l), level);
      expect(r.steps).toBeGreaterThan(1000);
      expect(r.bad, `rule breaks on floor ${level}`).toBe(0);
      expect(r.contacts, `walls reached on floor ${level}`).toBeGreaterThan(0);
    }
  });
});

test.describe('reduced motion', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flow');
  test.use({ reducedMotion: 'reduce' });

  test('entering and leaving work without the flight or the fade', async ({ page }) => {
    const { errors } = await boot(page);
    await tower(page); await page.waitForTimeout(450);
    const before = await curv(page);
    await page.locator('#floorPanel .fpPrimary').click();
    await expect.poll(() => state(page), { timeout: 90_000 }).toBe('inside');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await expect.poll(() => state(page), { timeout: 90_000 }).toBe('idle');
    await settle(page);
    const after = await curv(page);
    expect(Math.hypot(after.camera[0] - before.camera[0], after.camera[1] - before.camera[1], after.camera[2] - before.camera[2]), 'camera restored').toBeLessThan(0.5);
    expect(errors.filter((e) => !/glass probe/.test(e))).toEqual([]);
  });
});

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone flow');

  test('tap opens the floor panel inside the viewport, offering entry only on open floors and clear of the disclaimer', async ({ page }) => {
    await boot(page);
    const vp = page.viewportSize()!;
    await page.touchscreen.tap(Math.round(vp.width / 2), Math.round(vp.height * 0.36)); // the tower sits in the upper middle of the portrait view
    await page.waitForTimeout(500);
    const panel = page.locator('#floorPanel');
    await expect(panel).toBeVisible();
    // entry is offered on touch screens too, but only for floors that can be walked
    const open = (await panel.innerText()).includes('Open floor');
    await expect(page.locator('#floorPanel .fpPrimary')).toBeVisible({ visible: open });
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
    const disc = await page.locator('#disclaimer').boundingBox();
    if (disc) expect(box!.y + box!.height <= disc.y || box!.y >= disc.y + disc.height, 'panel overlaps the disclaimer').toBe(true);
  });
});
