import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Level rules, checked in the page against the source of truth (modeling/params/curv_params.json).
 * The browser is used because towerParams.ts imports the JSON, which Node's loader cannot read here.
 */
const P = JSON.parse(readFileSync(fileURLToPath(new URL('../../../modeling/params/curv_params.json', import.meta.url)), 'utf8'));
const GROUND = P.levels.ground_floor_height_m.value as number;
const FTF = P.levels.floor_to_floor_m.value as number;
const SLAB = P.plate.slab_thickness_m.value as number;
const BAND = P.feature_band.approx_floor.value as number;
const BASE = P.atrium.base_level.value as number;

test('level rules in the page match curv_params.json', async ({ page }) => {
  await page.goto('/walkthrough.html?debug=1');
  await page.waitForFunction(() => !!(window as unknown as { __curvInterior?: unknown }).__curvInterior, null, { timeout: 90000 });
  const r = await page.evaluate(() => (window as unknown as { __curvInterior: { rules(): unknown } }).__curvInterior.rules()) as {
    slab: number[]; enterable: number[]; clear: number; floorToFloor: number; outlineLen: number[];
  };
  const expectSlab = (l: number) => (l <= 0 ? 0 : GROUND + (l - 1) * FTF);
  r.slab.forEach((y, i) => expect(y).toBeCloseTo(expectSlab([0, 1, 2, 14, 31][i]), 6));
  expect(r.floorToFloor).toBeCloseTo(FTF, 6);
  // 1..31, except 3 (terrace) and the refuge band floor
  const want = Array.from({ length: 31 }, (_, i) => i + 1).filter((l) => l !== 3 && l !== BAND);
  expect(r.enterable).toEqual(want);
  expect(BASE).toBe(3); // the atrium starts at floor 3, the terrace floor that is not enterable
  // clear height: floor-to-floor, less the slab and the ESTIMATED 0.75 m services void
  expect(r.clear).toBeCloseTo(FTF - SLAB - 0.75, 6);
  for (const n of r.outlineLen) expect(n).toBeGreaterThan(80);
});

test('every enterable floor has a valid, clear spawn and a plan with desks and a room', async ({ page }) => {
  await page.goto('/walkthrough.html?debug=1');
  await page.waitForFunction(() => !!(window as unknown as { __curvInterior?: unknown }).__curvInterior, null, { timeout: 90000 });
  for (const level of [1, 2, 4, 5, 14, 16, 28, 31]) {
    const c = await page.evaluate((l) => (window as unknown as { __curvInterior: { planCheck(l: number): Promise<{ spawnFree: boolean; desks: number; rooms: number }> } }).__curvInterior.planCheck(l), level);
    expect(c.spawnFree, `spawn free on floor ${level}`).toBe(true);
    expect(c.desks, `desk clusters on floor ${level}`).toBeGreaterThanOrEqual(8);
    expect(c.rooms, `meeting rooms on floor ${level}`).toBeGreaterThanOrEqual(1);
  }
});
