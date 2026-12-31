import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Reduced motion: no film and a still orb, so these run quickly without a GPU.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const orbButton = (page: Page) => page.locator('.chat-orb');
const panel = (page: Page) => page.getByRole('dialog', { name: 'CURV Assistant' });
const input = (page: Page) => panel(page).getByRole('textbox');
const sendButton = (page: Page) => panel(page).getByRole('button', { name: 'Send' });
const answers = (page: Page) => panel(page).locator('.chat-msg.assistant');
const chips = (page: Page) => panel(page).locator('.chat-chip');
const ask = async (page: Page, text: string) => {
  const before = await answers(page).count();
  await input(page).fill(text);
  await input(page).press('Enter');
  await expect(answers(page)).toHaveCount(before + 1);
};

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await orbButton(page).click();
  await expect(panel(page)).toBeVisible();
});

test('greets, is labelled as a preview, and answers a chip with related follow-ups', async ({ page }) => {
  await expect(answers(page).first()).toContainText('Hello! Welcome to CURV.');
  await expect(panel(page)).toContainText('not live AI');
  await expect(chips(page)).toHaveCount(4);
  await chips(page).filter({ hasText: 'design and materials' }).click();
  await expect(panel(page).getByRole('status', { name: 'Writing a reply' })).toBeVisible();
  await expect(answers(page)).toHaveCount(2);
  await expect(answers(page).last()).toContainText('exoskeleton');
  await expect(chips(page)).toHaveText(['What makes this project unique?', 'Tell me about the atrium.', 'What about sustainability?']);
});

test('sends by keyboard, ignores empty and repeated sends, and admits what it does not know', async ({ page }) => {
  await expect(sendButton(page)).toBeDisabled();
  await input(page).fill('   ');
  await expect(sendButton(page)).toBeDisabled();
  await input(page).fill('line one');
  await input(page).press('Shift+Enter');
  await expect(input(page)).toHaveValue('line one\n');
  await input(page).fill('How tall is it?');
  await input(page).press('Enter');
  await input(page).fill('again');
  await input(page).press('Enter'); // still answering: stays in the field
  await expect(input(page)).toHaveValue('again');
  await expect(answers(page)).toHaveCount(2);
  await expect(answers(page).last()).toContainText('117 to 120 m');
  await ask(page, 'What is the weather on Mars?');
  await expect(answers(page).last()).toContainText("I don't have information");
  await expect(panel(page).locator('.chat-msg.user')).toHaveCount(2);
});

test('keeps the conversation when closed, closes on Escape, and can start again', async ({ page }) => {
  await ask(page, 'Where is it located?');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(orbButton(page)).toBeFocused();
  await orbButton(page).click({ force: true });
  await expect(answers(page)).toHaveCount(2);
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(panel(page)).toBeHidden();
  await orbButton(page).click({ force: true });
  await panel(page).getByRole('button', { name: 'Clear' }).click();
  await expect(answers(page)).toHaveCount(1);
  await expect(chips(page)).toHaveCount(4);
});

test('a long conversation scrolls, the composer stays in view and nothing overflows', async ({ page }) => {
  for (const q of ['Tell me about CURV.', 'What amenities are planned?', 'How much does it cost?', 'What is the construction status?']) await ask(page, q);
  const fits = await panel(page).evaluate((p) => {
    const box = p.getBoundingClientRect(), form = p.querySelector('form')!.getBoundingClientRect(), log = p.querySelector('.chat-scroll')!;
    return {
      onScreen: box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight + 1,
      composer: form.bottom <= box.bottom + 1,
      atEnd: log.scrollHeight - log.scrollTop - log.clientHeight < 2,
      sideways: document.documentElement.scrollWidth - innerWidth,
    };
  });
  expect(fits).toEqual({ onScreen: true, composer: true, atEnd: true, sideways: 0 });
});

test('on a short screen the greeting is read from its first line', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  expect(await panel(page).locator('.chat-scroll').evaluate((s) => s.scrollTop)).toBe(0);
});

test('has no accessibility violations and no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await ask(page, 'Who designed it?');
  await page.waitForTimeout(400); // entry animations
  const result = await new AxeBuilder({ page }).include('.chat').analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
  expect(errors).toEqual([]);
});

/** Holds the walkthrough on its loading screen, so these run without a GPU. */
const stallWalkthrough = (page: Page) => page.route('**/walkthrough.html*', () => new Promise<void>(() => {}));

test('leaves completely while the walkthrough is up and returns with the conversation', async ({ page }) => {
  await stallWalkthrough(page);
  await ask(page, 'Where is it located?');
  await input(page).fill('What amenities are planned?');
  await input(page).press('Enter'); // the answer arrives while the visitor is away
  await page.locator('#enter').dispatchEvent('click'); // on a phone the sheet covers the button
  await expect(page.locator('.chat')).toBeHidden();
  await expect(page.locator('#cancel')).toBeFocused();
  expect(await page.evaluate(() => [document.querySelector('main')!.inert, document.documentElement.classList.contains('chat-sheet')])).toEqual([false, false]);
  await page.waitForTimeout(1600);
  await expect(panel(page)).toBeHidden();
  await page.locator('#cancel').click();
  await expect(orbButton(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('#enter')).toBeFocused();
  await orbButton(page).click();
  await expect(answers(page)).toHaveCount(3);
  expect(await page.locator('.chat').count()).toBe(1);
});

test('Escape on the walkthrough leaves it, not the hidden chat, and listeners are not doubled', async ({ page }) => {
  await stallWalkthrough(page);
  for (let visit = 0; visit < 3; visit++) {
    await page.locator('#enter').dispatchEvent('click');
    await expect(page.locator('.chat')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#hero')).toHaveAttribute('data-state', 'held');
    await expect(orbButton(page)).toBeVisible();
    await orbButton(page).click();
    await expect(panel(page)).toBeVisible(); // one click opens: one handler
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  }
});

test.describe('the invitation', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
  });
  const teaser = (page: Page) => page.locator('.chat-teaser');

  test('is not shown on phones or tablets, where it would cover the hero', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await page.waitForTimeout(1500);
    await expect(teaser(page)).toBeHidden();
  });

  test('appears once, stays clear of the button and the notice, and leaves by itself', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'no invitation on a phone');
    await expect(teaser(page)).toBeVisible();
    await expect(teaser(page)).not.toContainText('AI assistant'); // nothing but the mock is behind it here
    const covered = await page.evaluate(() => {
      const boxes = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return ['.chat-teaser', '.chat-orb'].flatMap((a) => ['#enter', '#legal span'].filter((b) => hit(boxes(a), boxes(b))).map((b) => `${a} over ${b}`));
    });
    expect(covered).toEqual([]);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await expect(teaser(page)).toBeHidden({ timeout: 9000 });
    await page.reload();
    await page.waitForTimeout(1500);
    await expect(teaser(page)).toHaveCount(0);
  });

  test('opens the chat when accepted', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'no invitation on a phone');
    await teaser(page).getByRole('button', { name: /Curious about CURV/ }).click();
    await expect(panel(page)).toBeVisible();
    await expect(teaser(page)).toHaveCount(0);
  });
});

test('message sounds can be turned off and stay off', async ({ page }) => {
  await panel(page).getByRole('button', { name: 'Sound on, message sounds' }).click();
  await page.reload();
  await orbButton(page).click();
  await expect(panel(page).getByRole('button', { name: 'Sound off, message sounds' })).toBeVisible();
});
