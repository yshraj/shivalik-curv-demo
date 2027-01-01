/** The walkthrough's controls: the first-visit guide and the always-present time-of-day switch. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const inApp = (page: Page) => page.frameLocator('iframe');
const diag = (page: Page) => inApp(page).locator('body').evaluate(() => {
  const d = (window as unknown as { __curv: { tod: number; prog: number } }).__curv;
  return { tod: d.tod, prog: d.prog, y: scrollY };
});
const live = (page: Page) => expect(page.locator('#hero')).toHaveAttribute('data-state', 'live', { timeout: 150_000 });
const state = (page: Page) => page.locator('#hero').getAttribute('data-state');

async function enter(page: Page) {
  if (await page.locator('#skip').isVisible()) await page.locator('#skip').click();
  await page.locator('#enter').click();
  await live(page);
}

/** The card is on screen and does not sit on the control it is explaining. */
async function placed(page: Page) {
  const app = inApp(page);
  await expect.poll(async () => {
    const card = (await app.locator('.guide-card').boundingBox())!;
    const spot = (await app.locator('.guide-spot').boundingBox())!;
    const v = page.viewportSize()!;
    const inside = card.x >= 0 && card.y >= 0 && card.x + card.width <= v.width && card.y + card.height <= v.height;
    const covers = spot.width > 1 && card.x < spot.x + spot.width && spot.x < card.x + card.width && card.y < spot.y + spot.height && spot.y < card.y + card.height;
    return inside && !covers;
  }).toBe(true);
}

test('the guide opens once, explains every button and can be opened again', async ({ page }) => {
  await page.goto('/');
  await enter(page);
  const app = inApp(page);
  const title = app.locator('.guide-title'), next = app.locator('.guide-next'), back = app.locator('.guide-back');
  await expect(title).toHaveText('Move around the tower');
  await expect(back).toBeHidden();
  const seen: string[] = [];
  for (;;) {
    seen.push(await title.innerText());
    await placed(page);
    if ((await next.innerText()) === 'Done') break;
    await next.click();
  }
  expect(seen).toEqual(['Move around the tower', 'Previous viewpoint', 'Viewpoints', 'Next viewpoint', 'Light', 'Start tour', 'Time of day', 'Guide', 'Exit']);
  await back.click();
  await expect(title).toHaveText('Guide');
  await next.click();
  await next.click();
  await expect(app.locator('.guide')).toBeHidden();
  expect((await diag(page)).y).toBe(0);

  await page.locator('#exit').click();
  await page.waitForTimeout(1500);
  await enter(page);
  await expect(app.locator('.guide')).toBeHidden();
  await app.getByRole('button', { name: 'Guide to the controls' }).click();
  await expect(title).toHaveText('Move around the tower');
  await page.reload();
  await enter(page);
  await expect(app.locator('.guide')).toBeHidden();
});

test('Skip and Escape close only the guide, and the walkthrough ignores keys under it', async ({ page }) => {
  await page.goto('/');
  await enter(page);
  const app = inApp(page);
  const guide = app.locator('.guide');
  await expect(guide).toBeVisible();
  await page.keyboard.press('End'); // must not travel
  await page.keyboard.press('ArrowRight'); // steps the guide instead
  await expect(app.locator('.guide-title')).toHaveText('Previous viewpoint');
  await page.waitForTimeout(1500);
  expect((await diag(page)).prog).toBeLessThan(0.01);
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  expect(await state(page)).toBe('live');
  await app.getByRole('button', { name: 'Guide to the controls' }).click();
  await app.getByRole('button', { name: 'Skip' }).click();
  await expect(guide).toBeHidden();
  await page.keyboard.press('Escape'); // nothing left to close: leaves
  expect(await state(page)).toBe('held');
});

test('the time switch offers every mode of the panel and changes the scene, from the keyboard too, and from inside an office', async ({ page, viewport }) => {
  await page.addInitScript(() => localStorage.setItem('curv:guide-done', '1'));
  await page.goto('/');
  await enter(page);
  const app = inApp(page);
  const day = app.getByRole('button', { name: 'Day', exact: true }), night = app.getByRole('button', { name: 'Night', exact: true });
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  const phone = await app.locator('html.lite').count();
  await expect(app.locator('#daynight button')).toHaveCount(phone ? 3 : 4);
  for (const [name, tod] of phone ? [['Dusk', 2]] as const : [['Golden', 1], ['Dusk', 2]] as const) {
    await app.getByRole('button', { name, exact: true }).click();
    await expect.poll(async () => (await diag(page)).tod).toBe(tod);
  }
  await day.click();
  await night.focus();
  await page.keyboard.press(' '); // presses the button, does not travel
  await expect.poll(async () => (await diag(page)).tod).toBe(3);
  await expect(night).toHaveAttribute('aria-pressed', 'true');
  expect((await diag(page)).prog).toBeLessThan(0.01);
  await day.click();
  await expect.poll(async () => (await diag(page)).tod).toBe(0);

  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).include('iframe').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

  if ((viewport?.width ?? 0) < 1000) return; // phones and tablets have no office walk
  await page.mouse.click(720, 420);
  await app.getByRole('button', { name: 'Enter floor' }).click();
  await expect.poll(() => app.locator('body').evaluate(() => document.body.dataset.interior === '1'), { timeout: 90_000 }).toBe(true);
  await expect(night).toBeVisible();
  await night.click();
  await expect.poll(async () => (await diag(page)).tod).toBe(3);
  await app.getByRole('button', { name: 'Back to tower' }).click();
  await expect.poll(() => app.locator('body').evaluate(() => document.body.dataset.interior === '1'), { timeout: 90_000 }).toBe(false);
  await expect(night).toHaveAttribute('aria-pressed', 'true');
  expect((await diag(page)).tod).toBe(3);
});

test('turning the view brings up Reset view beside the bar, and it puts the view back', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('curv:guide-done', '1'));
  await page.goto('/');
  await enter(page);
  const app = inApp(page);
  const camera = () => app.locator('body').evaluate(() => (window as unknown as { __curv: { camera: number[] } }).__curv.camera);
  const reset = app.locator('#reset');
  await expect(reset).toBeHidden();
  const before = await camera();
  await app.locator('#gl').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(reset).toBeVisible();
  const r = (await reset.boundingBox())!, bar = (await app.locator('.navbar').boundingBox())!;
  expect(r.y + r.height).toBeLessThanOrEqual(bar.y); // floats above the bar
  expect(Math.abs(r.x + r.width - (await app.locator('#ui').boundingBox())!.x - (await app.locator('#ui').boundingBox())!.width)).toBeLessThanOrEqual(2); // at the right
  await page.screenshot({ path: `test-results/reset-${test.info().project.name}.png` });
  await reset.click();
  await expect.poll(async () => Math.hypot(...(await camera()).map((v, i) => v - before[i]))).toBeLessThan(1);
});
