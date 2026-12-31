import { test, expect, type Page } from '@playwright/test';
import { KEYS } from '../src/rig';

/** The time-of-day controls sit in the panel behind the "Light & tour" button. */
const openPanel = (page: import('@playwright/test').Page) =>
  page.evaluate(() => { if (document.getElementById('panel')!.hidden) document.getElementById('opts')!.click(); });

/**
 * Story layer e2e (captions, rail, deep links, presenter, scrubber, phone layout).
 * Needs `installStory` wired into main.ts (see web/src/story.INTEGRATION.md). Each check reads what the
 * page actually placed; camera positions come from `?debug=1` (`__curvDebug`).
 */
type Box = { x: number; y: number; w: number; h: number };
type Win = {
  __curv: { tod: number; ready: boolean; failed: string };
  __curvDebug: { camera: { position: { x: number; y: number; z: number; constructor: new (x: number, y: number, z: number) => { project(c: unknown): { x: number; y: number } } }; projectionMatrix: unknown; matrixWorldInverse: unknown }; rig: { prog: number } };
};

const TOWER = { cx: 0, cz: 0, height: 121.5, radius: 40 }; // config.ts TOWER (glTF metres)

async function open(page: Page, query = '') {
  await page.goto(`/walkthrough.html${query}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.getElementById('veil')?.classList.contains('gone') === true, null, { timeout: 170_000 });
  await page.waitForFunction(() => document.body.classList.contains('revealed'));
}

/** Boxes of everything the story layer shows right now, plus the controls it must not cover. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const box = (e: Element | null): Box | null => {
      if (!e) return null;
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.01) return null;
      const b = e.getBoundingClientRect();
      return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
    };
    const reset = document.getElementById('reset');
    return {
      caption: box(document.querySelector('.cap.on')),
      rail: box(document.querySelector('.story-rail')),
      scrub: box(document.querySelector('.scrub')),
      disclaimer: box(document.getElementById('disclaimer')),
      credit: box(document.getElementById('credit')),
      tod: box(document.getElementById('tod')),
      reset: reset?.classList.contains('show') ? box(reset) : null,
      mark: box(document.getElementById('mark')),
      vw: innerWidth, vh: innerHeight,
    };
  });
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

async function camera(page: Page) {
  return page.evaluate(() => {
    const d = (window as unknown as Win).__curvDebug;
    return { p: [d.camera.position.x, d.camera.position.y, d.camera.position.z], prog: d.rig.prog };
  });
}

/** Projected silhouette of the tower's bounding box in CSS pixels (conservative: the real outline is smaller). */
async function towerBox(page: Page) {
  return page.evaluate((T) => {
    const cam = (window as unknown as Win).__curvDebug.camera;
    const V = cam.position.constructor;
    const pts: [number, number, number][] = [];
    for (const dx of [-T.radius, T.radius]) for (const dz of [-T.radius, T.radius]) for (const y of [0, T.height]) pts.push([T.cx + dx, y, T.cz + dz]);
    const xs: number[] = [], ys: number[] = [];
    for (const [x, y, z] of pts) {
      const v = new V(x, y, z).project(cam);
      xs.push((v.x + 1) / 2 * innerWidth); ys.push((1 - v.y) / 2 * innerHeight);
    }
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }, TOWER);
}

const STOP_COUNT = 6;

test('with no query parameter and no user action the page stays at the hero view', async ({ page }) => {
  await open(page);
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  const s = await camera(page).catch(() => null);
  expect(s).toBeNull(); // __curvDebug is only exposed with ?debug=1, so the default page has no camera hook
  expect(await page.evaluate(() => document.body.classList.contains('presenting'))).toBe(false);
  expect(await page.locator('.cap.on').getAttribute('data-stop')).toBe('0');
  await expect(page.locator('.story-rail .dot[aria-current="step"]')).toHaveAttribute('data-stop', '0');
});

test('?stop= lands on that stop: scroll, camera position and caption agree', async ({ page }, info) => {
  for (const i of [2, 5]) {
    await open(page, `?debug=1&stop=${i}`);
    await page.waitForTimeout(3000); // rig damping toward the stop
    const sc = await page.evaluate(() => ({ y: scrollY, max: Math.max(1, document.documentElement.scrollHeight - innerHeight) }));
    expect(Math.abs(sc.y / sc.max - i / (STOP_COUNT - 1))).toBeLessThan(0.002);
    const c = await camera(page);
    const k = KEYS[i].p;
    const d = Math.hypot(c.p[0] - k[0], c.p[1] - k[1], c.p[2] - k[2]);
    info.annotations.push({ type: 'deep-link', description: `stop ${i}: camera ${d.toFixed(2)} m from key` });
    expect(d, `stop ${i} camera within 2 m of its key`).toBeLessThan(2);
    expect(await page.locator('.cap.on').getAttribute('data-stop')).toBe(String(i));
  }
});

test('the rail walks every stop, and each click moves the camera to that stop', async ({ page }) => {
  await open(page, '?debug=1');
  for (let i = 0; i < STOP_COUNT; i++) {
    await page.locator(`.story-rail .dot[data-stop="${i}"]`).click({ force: true });
    await page.waitForFunction((j) => document.querySelector('.story-rail .dot[aria-current="step"]')?.getAttribute('data-stop') === String(j), i, { timeout: 15000 });
    // the rig clamps each frame to 0.1 s of simulated time, so under software GL it takes wall-clock time to settle
    await page.waitForFunction((q) => Math.abs((window as unknown as Win).__curvDebug.rig.prog - q) < 0.01, i / (STOP_COUNT - 1), { timeout: 45_000 });
    const c = await camera(page);
    expect(Math.abs(c.prog - i / (STOP_COUNT - 1)), `rig progress at stop ${i}`).toBeLessThan(0.01);
    expect(await page.locator('.cap.on').getAttribute('data-stop')).toBe(String(i));
  }
});

test('captions, rail, scrubber and the phone top band never intersect the disclaimer, credit, TOD bar or a visible reset', async ({ page }, info) => {
  await open(page, '?debug=1');
  const vw = page.viewportSize()!.width;
  for (let i = 0; i < STOP_COUNT; i++) {
    await page.locator(`.story-rail .dot[data-stop="${i}"]`).click({ force: true });
    await page.waitForTimeout(2500);
    const L = await layout(page);
    const mine = [L.caption, L.rail, L.scrub].filter((b): b is Box => !!b);
    expect(mine.length, `stop ${i}: at least the rail is visible`).toBeGreaterThan(0);
    for (const [name, other] of [['disclaimer', L.disclaimer], ['credit', L.credit], ['tod', L.tod], ['reset', L.reset], ['mark', L.mark]] as const) {
      if (!other) continue;
      for (const [k, b] of [['caption', L.caption], ['rail', L.rail], ['scrubber', L.scrub]] as const) {
        if (!b) continue;
        expect(overlap(b, other), `stop ${i}: ${k} overlaps ${name}`).toBe(false);
      }
    }
    if (L.caption) {
      const t = await towerBox(page);
      info.annotations.push({ type: 'tower-overlap', description: `stop ${i}: caption ${overlap(L.caption, t) ? 'overlaps' : 'clear of'} the tower box (${Math.round(t.x)},${Math.round(t.y)} ${Math.round(t.w)}x${Math.round(t.h)}) in ${vw}px` });
    }
  }
});

test('presenter: ?present=1 starts the tour, input pauses it at once, P stops it', async ({ page }) => {
  await open(page, '?present=1');
  await page.waitForTimeout(2500);
  await expect(page.locator('.story')).toHaveAttribute('data-presenter', 'playing');
  expect(await page.evaluate(() => document.body.classList.contains('presenting'))).toBe(true);
  // a wheel is input: the presenter pauses and stops driving the scroll
  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 40);
  await expect(page.locator('.story')).toHaveAttribute('data-presenter', 'paused');
  expect(await page.evaluate(() => document.body.classList.contains('presenting'))).toBe(false);
  // the wheel's own native scroll animates for a few frames; let it finish before reading the position
  await page.waitForTimeout(1500);
  const y1 = await page.evaluate(() => scrollY);
  await page.waitForTimeout(1200);
  const y2 = await page.evaluate(() => scrollY);
  expect(y2).toBe(y1);
  // P toggles the presenter off (P itself is not counted as input)
  await page.keyboard.press('p');
  await expect(page.locator('.story')).toHaveAttribute('data-presenter', 'off');
});

test('the scrubber drives fractional TOD values and the nearest name (desktop only)', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1200, 'scrubber is shown from 1200 px');
  await open(page);
  await openPanel(page);
  const input = page.locator('.scrub input');
  await expect(input).toBeVisible();
  await input.evaluate((el: HTMLInputElement) => { el.value = '1.2'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await page.waitForTimeout(400);
  const tod = await page.evaluate(() => (window as unknown as Win).__curv.tod);
  expect(Math.abs(tod - 1.2)).toBeLessThan(0.02);
  await expect(page.locator('.scrub-v')).toHaveText('Golden hour');
});

test('phone portrait: one bottom bar carries the title and dots, above the disclaimer', async ({ page }) => {
  const vw = page.viewportSize()!.width;
  test.skip(vw > 640, 'phone layout only');
  await open(page, '?debug=1&stop=1');
  await page.waitForTimeout(2500);
  await expect(page.locator('.story-cap')).toBeHidden();
  await expect(page.locator('.nv-title')).toHaveText('Ground plus 31 floors');
  const bar = (await page.locator('.navbar').boundingBox())!;
  const note = (await page.locator('#disclaimer').boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.x + bar.width).toBeLessThanOrEqual(vw);
  expect(bar.y + bar.height).toBeLessThanOrEqual(note.y);
});
