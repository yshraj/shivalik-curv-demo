import { test, expect, type Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PAGES = ["/", "/overview", "/architecture", "/life"];
const VIEWPORTS = [
  { name: "small-phone", width: 320, height: 568 },
  { name: "iphone-375", width: 375, height: 812 },
  { name: "modern-390", width: 390, height: 844 },
  { name: "large-430", width: 430, height: 932 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1440", width: 1440, height: 900 },
];

const SCREENSHOTS_DIR = path.join(__dirname, "..", "docs", "reports");

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return overflow;
}

// Run for every viewport across all content pages
for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.name} (${vp.width}×${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("content pages render without horizontal overflow", async ({ page }) => {
      for (const p of PAGES) {
        await page.goto(p);
        await expect(page.locator("main")).toBeVisible();
        const overflow = await noOverflow(page);
        expect(overflow, `${p} at ${vp.name}`).toBeLessThanOrEqual(0);
      }
    });

    test("home hero is visible and correctly sized", async ({ page }) => {
      await page.goto("/");
      const hero = page.locator("#hero");
      await expect(hero).toBeVisible();
      const box = await hero.boundingBox();
      expect(box).not.toBeNull();
      // Hero should be at least min-height of 560px or viewport height
      const expectedMinHeight = Math.max(560, Math.min(vp.height, 1000));
      expect(box!.height).toBeGreaterThanOrEqual(expectedMinHeight * 0.9);
    });

    test("navigation menu opens and closes", async ({ page }) => {
      await page.goto("/");
      await page.locator("[data-menu-open]").click();
      await expect(page.locator("#menu")).toBeVisible();
      await page.locator("[data-menu-close]").click();
      await expect(page.locator("#menu")).toBeHidden();
    });

    test("footer is visible on all content pages", async ({ page }) => {
      for (const p of PAGES) {
        await page.goto(p);
        const footer = page.locator(".site-footer");
        await expect(footer).toBeVisible();
      }
    });

    test("CTA buttons have minimum touch target size", async ({ page }) => {
      await page.goto("/");
      const btn = page.locator(".btn-primary").first();
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    });

    test("walkthrough loads at this viewport", async ({ page }) => {
      await page.goto("/walk?stop=lobby");
      await expect(page.locator(".walk")).toBeVisible();
      // Either ready state or fallback state
      const ready = page.locator(".walk.is-ready");
      const fallback = page.locator(".walk.is-fallback");
      await expect(ready.or(fallback)).toBeVisible({ timeout: 25_000 });
    });

    test("3D model route loads at this viewport", async ({ page }) => {
      await page.goto("/explore");
      const model = page.locator(".model");
      await expect(model).toBeVisible();
      // Loading or failure should appear
      const loaded = page.locator(".model-load.gone");
      const failed = page.locator("[data-fail]:not([hidden])");
      await expect(loaded.or(failed)).toBeVisible({ timeout: 60_000 });
    });
  });
}

// Screenshot capture test - run separately to get visual documentation
test.describe("screenshot capture", () => {
  test.beforeAll(() => {
    if (!fs.existsSync(SCREENSHOTS_DIR)) {
      fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    }
  });

  for (const vp of VIEWPORTS.filter(v => [375, 390, 430, 768, 1440].includes(v.width))) {
    test.describe(`${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test(`capture home page at ${vp.width}px`, async ({ page }) => {
        await page.goto("/");
        await page.waitForTimeout(3000); // Wait for animations
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `home-${vp.width}.png`), fullPage: false });
      });

      test(`capture overview page at ${vp.width}px`, async ({ page }) => {
        await page.goto("/overview");
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `overview-${vp.width}.png`), fullPage: true });
      });

      test(`capture walkthrough at ${vp.width}px`, async ({ page }) => {
        await page.goto("/walk?stop=lobby");
        const ready = page.locator(".walk.is-ready");
        const fallback = page.locator(".walk.is-fallback");
        await expect(ready.or(fallback)).toBeVisible({ timeout: 25_000 });
        await page.waitForTimeout(1000);
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `walk-${vp.width}.png`) });
      });

      test(`capture 3D model at ${vp.width}px`, async ({ page }) => {
        await page.goto("/explore");
        const loaded = page.locator(".model-load.gone");
        const failed = page.locator("[data-fail]:not([hidden])");
        await expect(loaded.or(failed)).toBeVisible({ timeout: 60_000 });
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `explore-${vp.width}.png`) });
      });
    });
  }
});
