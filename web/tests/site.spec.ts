/** The content website: film hero, 3D hand-off, controls, exit, sections and accessibility. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  return errors;
}

const state = (page: Page) => page.locator('#hero').getAttribute('data-state');
const live = (page: Page) => expect(page.locator('#hero')).toHaveAttribute('data-state', 'live', { timeout: 150_000 });

async function held(page: Page) {
  await page.goto('/');
  if (await page.locator('#skip').isVisible()) await page.locator('#skip').click();
  await expect(page.locator('#enter')).toBeVisible();
}

test('page has every section, both legal notices and no disputed claim', async ({ page }) => {
  const errors = watch(page);
  await held(page);
  for (const name of ['Not designed to fit in.', 'A 120-metre twist', 'Engineered down to every degree.', 'A walk through CURV.', 'Business, Done Right', 'Designed for everyday life.', 'Connected Ecosystem', 'Ready to Take the Next Step?']) {
    await expect(page.getByRole('heading', { name: new RegExp(name.replace(/[.?]/g, '\\$&')) }).first()).toBeAttached();
  }
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\b190\s?(m\b|metre|meter)/i);
  expect(text).toContain('Not an official Shivalik Group portal');
  await expect(page.locator('nav, footer')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // every image and both films resolve
  for (const src of await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('img')].map((i) => i.currentSrc || i.src))) {
    expect((await page.request.get(src)).status(), src).toBe(200);
  }
  for (const file of ['walk.mp4', 'walk-poster.jpg', 'hero-wide.mp4', 'hero-portrait.mp4', 'first-wide.jpg', 'first-portrait.jpg', 'plate-wide.jpg', 'plate-portrait.jpg']) {
    expect((await page.request.head(`/media/${file}`)).status(), file).toBe(200);
  }
  expect(errors).toEqual([]);
});

test('the walkthrough app is not downloaded until it is asked for', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await held(page);
  expect(requests.filter((u) => /three-|\.glb|walkthrough/.test(u))).toEqual([]);
});

test('enter, look around, exit and return without reloading the 3D view', async ({ page }) => {
  const errors = watch(page);
  await held(page);
  await page.locator('#enter').click();
  await live(page);
  await expect(page.locator('#controls')).toBeVisible();
  await expect(page.locator('#enter')).toBeHidden();
  await expect(page.locator('#osm')).toBeVisible();
  expect(await page.evaluate(() => document.body.classList.contains('locked'))).toBe(true);

  const app = page.frameLocator('iframe');
  const distance = () => app.locator('body').evaluate(() => Math.hypot(...(window as unknown as { __curv: { camera: number[] } }).__curv.camera));
  const before = await distance();
  await page.locator('#zin').click();
  await expect.poll(distance).toBeLessThan(before * 0.9);
  await page.locator('#reset').click();
  await expect.poll(distance).toBeGreaterThan(before * 0.99);
  await app.locator('body').evaluate(() => { (window as unknown as { keep: number }).keep = 1; });

  await page.locator('#exit').click();
  expect(await state(page)).toBe('held');
  await expect(page.locator('#enter')).toBeFocused();
  await expect(page.locator('#controls')).toBeHidden();
  expect(await page.evaluate(() => document.body.classList.contains('locked'))).toBe(false);

  await page.locator('#enter').click();
  await live(page);
  expect(await app.locator('body').evaluate(() => (window as unknown as { keep?: number }).keep)).toBe(1);
  await page.keyboard.press('Escape');
  expect(await state(page)).toBe('held');
  await expect(page.locator('iframe')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('map attribution is always on the page', async ({ page }) => {
  await held(page);
  await expect(page.locator('.cta').getByRole('link', { name: 'OpenStreetMap contributors' })).toBeVisible();
});

test('a hidden 3D view takes no focus and a lost context is dropped quietly', async ({ page }) => {
  await held(page);
  await page.locator('#enter').click();
  await live(page);
  await expect(page.locator('iframe')).not.toHaveAttribute('inert');
  await page.locator('#exit').click();
  await expect(page.locator('iframe')).toHaveAttribute('inert');
  await page.frameLocator('iframe').locator('#gl').evaluate((c: HTMLCanvasElement) => c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('#problem')).toBeHidden();
  await page.locator('#enter').click();
  await live(page);
});

test('cancelling a load returns to the page', async ({ page }) => {
  await held(page);
  await page.route('**/*.glb', async (r) => { await new Promise((s) => setTimeout(s, 3000)); await r.continue().catch(() => {}); });
  await page.locator('#enter').click();
  await page.locator('#cancel').click();
  expect(await state(page)).toBe('held');
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('a failed load says so and can be retried', async ({ page }) => {
  await held(page);
  await page.route('**/*.glb', (r) => r.abort());
  await page.locator('#enter').click();
  await expect(page.locator('#problem')).toBeVisible({ timeout: 150_000 });
  await page.unroute('**/*.glb');
  await page.locator('#retry').click();
  await live(page);
});

test('reduced motion shows the final frame and never plays the film', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await expect(page.locator('#enter')).toBeVisible();
  await expect(page.locator('#skip')).toBeHidden();
  expect(requests.filter((u) => u.endsWith('.mp4'))).toEqual([]);
});

test('no detectable WCAG A or AA violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await held(page);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});

test('card images keep their shape and the hero fits a short landscape screen', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await held(page);
  const svh = await page.evaluate(() => { const d = document.body.appendChild(document.createElement('div')); d.style.height = '100svh'; const h = d.offsetHeight; d.remove(); return h; });
  expect(Math.abs((await page.locator('#hero').boundingBox())!.height - svh)).toBeLessThanOrEqual(1);
  for (const [selector, ratio] of [['.cards-anatomy img', 3 / 4], ['.cards-business img', 1280 / 896]] as const) {
    const box = (await page.locator(selector).first().boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(ratio, 1);
  }
});

test('leaving in the middle of the paint reveal leaves the page whole, and entry still works', async ({ page }) => {
  await held(page);
  await page.locator('#enter').click();
  await expect(page.locator('#hero')).toHaveAttribute('data-state', 'revealing', { timeout: 150_000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(4000); // longer than the dissolve and reveal would have taken
  expect(await state(page)).toBe('held');
  await expect(page.locator('#stage')).not.toHaveClass(/gone/);
  await expect(page.locator('#enter')).toBeVisible();
  await page.locator('#enter').click();
  await live(page);
});
