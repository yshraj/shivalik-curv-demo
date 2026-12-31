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
  for (const name of ['Not designed to fit in.', 'A 120-metre twist', 'Engineered down to every degree.', 'Business, Done Right', 'Designed for everyday life.', 'Connected Ecosystem', 'Ready to Take the Next Step?']) {
    await expect(page.getByRole('heading', { name: new RegExp(name.replace(/[.?]/g, '\\$&')) }).first()).toBeAttached();
  }
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\b190\s?(m\b|metre|meter)/i);
  expect(text).toContain('Not an official Shivalik Group portal');
  await expect(page.locator('nav, footer')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // every image and the hero films resolve
  for (const src of await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('img')].map((i) => i.currentSrc || i.src))) {
    expect((await page.request.get(src)).status(), src).toBe(200);
  }
  for (const file of ['hero-wide.mp4', 'hero-wide-4k.mp4', 'plate-wide-4k.jpg', 'hero-portrait.mp4', 'first-wide.jpg', 'first-portrait.jpg', 'plate-wide.jpg', 'plate-portrait.jpg']) {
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

type Diag = { camera: number[]; prog: number; tod: number };
const inApp = (page: Page) => page.frameLocator('iframe');
const diag = (page: Page) => inApp(page).locator('body').evaluate(() => {
  const d = (window as unknown as { __curv: Diag }).__curv;
  return { y: scrollY, prog: d.prog, tod: d.tod, distance: Math.hypot(...d.camera) };
});
const enter = async (page: Page) => { await page.locator('#enter').click(); await live(page); };
const lastStop = async (page: Page) => {
  await page.keyboard.press('End');
  await expect.poll(async () => (await diag(page)).prog, { timeout: 60_000 }).toBeGreaterThan(0.99);
};

test('enter, travel the six stops both ways, exit and return to a fresh first visit', async ({ page }) => {
  const errors = watch(page);
  await held(page);
  await enter(page);
  await expect(page.locator('#enter')).toBeHidden();
  await expect(page.locator('#exit')).toBeVisible();
  await expect(page.locator('#osm')).toBeVisible();
  expect(await page.evaluate(() => document.body.classList.contains('locked'))).toBe(true);
  const app = inApp(page);
  await app.locator('body').evaluate(() => { (window as unknown as { keep: number }).keep = 1; });

  for (const [key, stops] of [['PageDown', [1, 2, 3, 4, 5]], ['PageUp', [4, 3, 2, 1, 0]]] as const) {
    for (const stop of stops) {
      await page.keyboard.press(key);
      await expect.poll(async () => Math.abs((await diag(page)).prog - stop / 5), { timeout: 60_000 }).toBeLessThan(0.01);
      await expect(app.locator(`.cap[data-stop="${stop}"]`)).toHaveClass(/on/);
    }
  }
  await lastStop(page);
  await expect(app.locator('.dot[data-stop="5"]')).toHaveAttribute('aria-current', 'step');

  await app.locator('#opts').click();
  await app.getByRole('radio', { name: 'Night' }).click();
  await expect.poll(async () => (await diag(page)).tod).toBe(3);
  await page.keyboard.press('Escape'); // closes the panel first
  expect(await state(page)).toBe('live');
  await expect(app.locator('#panel')).toBeHidden();

  await page.locator('#exit').click();
  expect(await state(page)).toBe('held');
  await expect(page.locator('#enter')).toBeFocused();
  expect(await page.evaluate(() => document.body.classList.contains('locked'))).toBe(false);

  await enter(page);
  expect(await app.locator('body').evaluate(() => (window as unknown as { keep?: number }).keep)).toBe(1);
  await expect.poll(() => diag(page)).toMatchObject({ y: 0, tod: 0 });
  expect((await diag(page)).prog).toBeLessThan(0.01);
  await page.keyboard.press('Escape');
  expect(await state(page)).toBe('held');
  await expect(page.locator('iframe')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the wheel travels the path, zooms only with Ctrl, and does nothing during the reveal', async ({ page, isMobile }) => {
  test.skip(!!isMobile, 'no wheel on a phone');
  await held(page);
  await page.locator('#enter').click();
  await expect(page.locator('#hero')).toHaveAttribute('data-state', 'revealing', { timeout: 150_000 });
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 600);
  await live(page);
  expect((await diag(page)).y).toBe(0);
  const before = (await diag(page)).distance;
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await diag(page)).distance).toBeLessThan(before * 0.9);
  expect((await diag(page)).y).toBe(0);
  await page.mouse.wheel(0, 600);
  await expect.poll(async () => (await diag(page)).y).toBeGreaterThan(300);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('Start tour moves the camera through five viewpoints, finishes, and can be ended', async ({ page }) => {
  await held(page);
  await enter(page);
  const app = inApp(page);
  const tour = app.locator('#tour'), title = app.locator('.nv-title'), next = app.locator('.nv-next');
  const at = async (stop: number) => expect.poll(async () => Math.abs((await diag(page)).prog - stop / 5), { timeout: 60_000 }).toBeLessThan(0.01);
  await tour.click();
  // the camera leaves at once, it does not sit on the first view
  await expect.poll(async () => (await diag(page)).prog, { timeout: 3000 }).toBeGreaterThan(0.02);
  for (let i = 1; i <= 5; i++) {
    await at(i);
    await expect(title).toContainText(`${i} / 5`);
    if (i < 5) await next.click();
  }
  await app.locator('.nv-prev').click();
  await at(4);
  await next.click();
  await next.click(); // finish
  await at(0);
  await expect(title).toHaveText('Tour complete');
  // moving on by hand retires the message
  await app.locator('body').evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 5));
  await at(1);
  await expect(title).toHaveText('Ground plus 31 floors');
  await tour.click(); // replay
  await at(1);
  await tour.click(); // end
  await expect(tour).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#exit').click();
  await page.waitForTimeout(1500);
  await enter(page);
  await expect(tour).toHaveAttribute('aria-pressed', 'false');
  expect((await diag(page)).y).toBe(0);
});

test('an office floor can be entered, and Exit from inside resets it', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 1000, 'phones and tablets stay lightweight');
  const errors = watch(page);
  await held(page);
  await enter(page);
  const app = inApp(page);
  const inside = () => app.locator('body').evaluate(() => document.body.dataset.interior === '1');
  // open the floor panel by clicking the tower, which the first stop centres
  await page.mouse.click(720, 420);
  await expect(app.locator('#floorPanel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(app.locator('#floorPanel')).toBeHidden();
  expect(await state(page)).toBe('live');
  await page.mouse.click(720, 420);
  await app.getByRole('button', { name: 'Enter floor' }).click();
  await expect.poll(inside, { timeout: 90_000 }).toBe(true);
  await page.locator('#exit').click();
  await page.waitForTimeout(6000);
  await enter(page);
  expect(await inside()).toBe(false);
  await expect(app.locator('#floorPanel')).toBeHidden();
  expect((await diag(page)).prog).toBeLessThan(0.01);
  expect(errors).toEqual([]);
});

test('on a phone the light choices are Day, Dusk and Night, and nothing heavy is offered', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch layout');
  await held(page);
  await enter(page);
  const app = inApp(page);
  await app.locator('#opts').click();
  await expect(app.getByRole('radio')).toHaveCount(3);
  await expect(app.locator('#tour')).toBeVisible();
  await app.getByRole('radio', { name: 'Dusk' }).click();
  await expect.poll(async () => (await diag(page)).tod).toBe(2);
});

test('a swipe up travels the path; a sideways drag turns the view without travelling', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch gestures');
  await held(page);
  await enter(page);
  const cdp = await page.context().newCDPSession(page);
  const drag = async (dx: number, dy: number) => {
    const at = (k: number) => [{ x: 195 + dx * k, y: 480 + dy * k }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const camera = () => inApp(page).locator('body').evaluate(() => (window as unknown as { __curv: Diag }).__curv.camera);
  const before = await camera();
  await drag(160, 0);
  await expect.poll(async () => Math.abs((await camera())[0] - before[0])).toBeGreaterThan(20);
  expect((await diag(page)).y).toBe(0);
  await drag(0, -300);
  await expect.poll(async () => (await diag(page)).y).toBeGreaterThan(100);
  expect(await page.evaluate(() => scrollY)).toBe(0);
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

test('one navigation hint, on the first entry only', async ({ page }) => {
  await held(page);
  await enter(page);
  const hint = inApp(page).locator('#hint');
  await expect(hint).toContainText('drag to turn');
  await page.locator('#exit').click();
  await page.waitForTimeout(1500);
  await enter(page);
  await expect(hint).toBeHidden();
});

test('a failed load leaves the assistant and its conversation reachable', async ({ page }) => {
  await held(page);
  const orb = page.locator('.chat-orb');
  const chat = page.getByRole('dialog', { name: 'CURV Assistant' });
  await orb.click();
  await chat.getByRole('textbox').fill('Where is it located?');
  await chat.getByRole('textbox').press('Enter');
  await expect(chat.locator('.chat-msg.assistant')).toHaveCount(2);
  await page.route('**/*.glb', (r) => r.abort());
  await page.locator('#enter').dispatchEvent('click'); // on a phone the sheet covers the button
  await expect(page.locator('#problem')).toBeVisible({ timeout: 150_000 });
  await expect(orb).toBeVisible(); // already back while the message is up
  await page.locator('#dismiss').click();
  await expect(chat).toBeHidden();
  await orb.click();
  await expect(chat.locator('.chat-msg')).toHaveCount(3);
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
