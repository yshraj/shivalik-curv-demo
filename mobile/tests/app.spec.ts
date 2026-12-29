import { test, expect, type Page } from "@playwright/test";

const PAGES = ["/", "/overview", "/architecture", "/life"];

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("every content route renders without horizontal scroll", async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    await noOverflow(page);
  }
});

test("Home loads no three.js and no tour files before the tap", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await page.goto("/");
  await page.waitForTimeout(3500);
  await page.mouse.move(10, 10); // a hover is not a tap; nothing may prefetch on pointer activity
  expect(urls.filter((u) => /three|KTX2|basis|tour\/|entry\.mp4|walk/i.test(u))).toEqual([]);
});

test("entry tap leads to the walkthrough, then the lobby is shown", async ({ page }) => {
  await page.goto("/");
  await page.locator("a[data-enter]").first().click();
  await expect(page).toHaveURL(/\/walk\?stop=lobby/);
  // The overlay (clip or still) goes away once the viewer has a picture.
  await expect(page.locator(".entry")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".walk.is-ready")).toBeVisible();
});

type Tour = { stops: { id: string; name: string; initial: { yaw: number; pitch: number }; hotspots: { to: string; yaw: number; pitch: number; label: string }[] }[] };
async function tourData(page: Page): Promise<Tour> {
  const r = await page.request.get("/media/tour/stops.json");
  return (await r.json()) as Tour;
}

test("hotspot hop moves to the terrace and the URL follows", async ({ page }) => {
  const tour = await tourData(page);
  const lobby = tour.stops.find((s) => s.id === "lobby")!;
  const spot = lobby.hotspots.find((h) => h.to === "terrace")!;
  const terrace = tour.stops.find((s) => s.id === "terrace")!;
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  // Turn to the marker first so it is on screen, then tap it.
  await page.evaluate(([y, p]) => (window as any).__curv.setView(y, p, 75), [spot.yaw, spot.pitch]);
  const hotspot = page.locator('.hotspot[data-to="terrace"]');
  await expect(hotspot).toBeVisible({ timeout: 5000 });
  await hotspot.click();
  await expect(page).toHaveURL(/stop=terrace/, { timeout: 10_000 });
  await expect(page.locator(".walk-name")).toHaveText(terrace.name);
});

test("repeated and rapid hops keep the texture count flat", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  const hop = (id: string) => page.evaluate((i) => (window as any).__curv.hop(i), id);
  const ids = ["terrace", "office", "rooftop", "lobby", "terrace", "office"];
  const counts: number[] = [];
  const settle = async () => {
    // Full faces download and upload one per frame; sample only once the queue is empty.
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => (window as any).__curv.stats().pending === 0, null, { timeout: 15_000 });
    await page.waitForTimeout(400);
  };
  for (let round = 0; round < 2; round++) {
    for (const id of ids) { await hop(id); await settle(); }
    counts.push(await page.evaluate(() => (window as any).__curv.stats().textures));
  }
  for (const id of ids) { await hop(id); await page.waitForTimeout(120); }
  await page.waitForTimeout(3000);
  const after = await page.evaluate(() => (window as any).__curv.stats());
  expect(new Set(counts).size).toBe(1);
  expect(after.textures).toBe(counts[0]);
  expect(after.pending).toBe(0);
  expect(after.resident.length).toBeLessThanOrEqual(2);
});

test("idle viewer does not render", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  // Let the full faces finish downloading and uploading; only then is the viewer idle.
  await page.waitForTimeout(4000);
  await page.waitForFunction(() => (window as any).__curv.stats().pending === 0);
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => (window as any).__curv.stats().renders);
  await page.waitForTimeout(2000);
  const b = await page.evaluate(() => (window as any).__curv.stats().renders);
  expect(b - a).toBe(0);
});

test("back and exit return to the origin page at the same scroll", async ({ page }) => {
  await page.goto("/life");
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(300);
  await page.locator('a[href="/walk?stop=office"]').click();
  await expect(page).toHaveURL(/\/walk\?stop=office/);
  await page.locator("[data-exit]").click();
  await expect(page).toHaveURL(/\/life$/);
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(800);
  // Browser back from the walkthrough also leaves it.
  await page.locator('a[href="/walk?stop=terrace"]').click();
  await expect(page).toHaveURL(/\/walk/);
  await page.goBack();
  await expect(page).toHaveURL(/\/life$/);
});

test("deep link to a stop loads that stop", async ({ page }) => {
  const tour = await tourData(page);
  const office = tour.stops.find((s) => s.id === "office")!;
  await page.goto("/walk?stop=office");
  await expect(page.locator(".walk-name")).toHaveText(office.name, { timeout: 20_000 });
});

test("reduced motion shows the final hero frame", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator("#hero")).toHaveClass(/is-final/);
});

test("no WebGL shows the stills fallback with Reload view", async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-ignore
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (orig as any).call(this, type, ...rest);
    };
  });
  await page.goto("/walk?stop=lobby");
  await expect(page.locator(".walk.is-fallback")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-reload]')).toBeVisible();
  await expect(page.locator(".fallback-rail figure")).toHaveCount(5);
});

test("context loss shows the fallback", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  await page.evaluate(() => {
    const c = document.querySelector("canvas") as HTMLCanvasElement;
    const gl = c.getContext("webgl2") as WebGL2RenderingContext;
    (gl.getExtension("WEBGL_lose_context") as any).loseContext();
  });
  await expect(page.locator(".walk.is-fallback")).toBeVisible({ timeout: 10_000 });
});

test("blocked entry video falls back to the still and still enters the walkthrough", async ({ page }) => {
  await page.route("**/media/entry/entry.mp4", (route) => route.abort());
  await page.goto("/");
  await page.locator("a[data-enter]").first().click();
  await expect(page).toHaveURL(/\/walk/);
  await expect(page.locator(".entry")).toHaveCount(0, { timeout: 20_000 });
});

test("a stalled entry video does not trap the visitor", async ({ page }) => {
  // The request is never answered, which is what a dead connection looks like to the video element.
  await page.route("**/media/entry/entry.mp4", () => {});
  await page.goto("/");
  await page.locator("a[data-enter]").first().click();
  await expect(page.locator(".entry")).toHaveCount(0, { timeout: 12_000 });
  await expect(page.locator(".walk.is-ready")).toBeVisible();
});

test("double tap on the current stop keeps the scene", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  await page.evaluate(() => {
    const c = (window as any).__curv;
    c.hop("terrace");
    c.hop("terrace"); // second tap on the same target while it is still loading
    c.hop("lobby");   // tap back to the stop being left
  });
  await expect(page).toHaveURL(/stop=lobby/, { timeout: 10_000 });
  await page.waitForFunction(() => (window as any).__curv.stats().pending === 0, null, { timeout: 20_000 });
  expect(await page.evaluate(() => (window as any).__curv.stats().textures)).toBeGreaterThan(0);
  await expect(page.locator(".walk-name")).toHaveText((await tourData(page)).stops.find((s) => s.id === "lobby")!.name);
});

test("field of view is the same after three marker hops as before", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  const before = await page.evaluate(() => (window as any).__curv.viewer.getView().fov);
  for (const id of ["terrace", "office", "rooftop"]) {
    await page.evaluate((to) => (window as any).__curv.hop(to), id);
    await expect(page).toHaveURL(new RegExp(`stop=${id}`), { timeout: 10_000 });
    await page.waitForFunction(() => (window as any).__curv.viewer.isHopping() === false, null, { timeout: 10_000 });
  }
  const after = await page.evaluate(() => (window as any).__curv.viewer.getView().fov);
  expect(Math.abs(after - before)).toBeLessThan(0.5);
});

test("guided tour stops after the last stop", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/walk?stop=arrival");
  await page.waitForFunction(() => document.querySelector(".walk.is-ready"), null, { timeout: 20_000 });
  await page.locator("[data-toggle]").click();
  await page.locator("[data-guided]").click();
  await expect(page.locator("[data-guided]")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-guided]")).toHaveAttribute("aria-pressed", "false", { timeout: 120_000 });
  // The route ends on its last stop and does not wrap back to the first.
  const tour = await tourData(page);
  const lastId = (tour as unknown as { guided: string[] }).guided.slice(-1)[0];
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(new RegExp(`stop=${lastId}`));
});

test("Reload view recovers after context loss", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  await page.evaluate(() => {
    const c = document.querySelector("canvas") as HTMLCanvasElement;
    const gl = c.getContext("webgl2") as WebGL2RenderingContext;
    (gl.getExtension("WEBGL_lose_context") as any).loseContext();
  });
  await expect(page.locator(".walk.is-fallback")).toBeVisible({ timeout: 10_000 });
  await page.locator("[data-reload]").click();
  await expect(page.locator(".walk.is-fallback")).toHaveCount(0, { timeout: 15_000 });
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
});

test("exit throws no page error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/walk?stop=lobby&debug");
  await page.waitForFunction(() => (window as any).__curv?.stats().textures > 0, null, { timeout: 20_000 });
  await page.locator("[data-exit]").click();
  await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });
  await page.waitForTimeout(800);
  expect(errors).toEqual([]);
});

test("footnote link scrolls in place and does not re-render Home", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#hero")).toBeVisible();
  await page.waitForFunction(() => document.readyState === "complete");
  await page.evaluate(() => { document.querySelector("#hero")!.setAttribute("data-marker", "1"); });
  // The cloud intro moves the hero text; a click made while it moves can miss the small footnote mark.
  await expect(page.getByRole("button", { name: "Skip" })).toBeHidden({ timeout: 20_000 });
  await page.locator('a[href="#note-claim"]').first().click();
  await expect(page).toHaveURL(/#note-claim$/);
  expect(await page.evaluate(() => document.querySelector("#hero")?.getAttribute("data-marker"))).toBe("1");
});

test("walkthrough shows one collapsed panel; places open on request and close after use", async ({ page }) => {
  await page.goto("/walk?stop=lobby&debug");
  await expect(page.locator(".walk.is-ready")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".walk button:visible:not(.hotspot)")).toHaveCount(1);
  await page.locator("[data-toggle]").click();
  await expect(page.locator("[data-toggle]")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-toggle]")).toHaveAttribute("aria-expanded", "false");
  await expect(page).toHaveURL(/\/walk/);
  await page.locator("[data-toggle]").click();
  await page.locator('[data-stop="office"]').click();
  await expect(page).toHaveURL(/stop=office/, { timeout: 10_000 });
  await expect(page.locator("[data-more]")).toBeHidden();
});

test("3D model route shows the tower, one sheet and working places", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Explore in 3D" }).click();
  await expect(page).toHaveURL(/\/explore/);
  await expect(page.locator(".model-load")).toHaveClass(/gone/, { timeout: 60_000 });
  const toggle = page.locator(".sheet [data-toggle]");
  await toggle.click();
  await page.locator('[data-place="crown"]').click();
  await expect(page).toHaveURL(/view=crown/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await noOverflow(page);
});

// The map credit sits over the sky at every time of day, so it needs its own backing, not a text shadow.
test("3D model route keeps the map credit readable", async ({ page }) => {
  await page.goto("/explore");
  const c = await page.locator(".model-credit").evaluate((el) => {
    const rgba = (v: string) => v.match(/[\d.]+/g)!.map(Number);
    const s = getComputedStyle(el);
    return { fg: rgba(s.color), bg: rgba(s.backgroundColor) };
  });
  const lum = (v: number[]) => v.slice(0, 3).map((x) => { const u = x / 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
  const alpha = c.bg[3] ?? 1;
  // worst case behind the translucent backing is black
  const worst = c.bg.slice(0, 3).map((x) => x * alpha);
  expect((lum(worst) + 0.05) / (lum(c.fg) + 0.05)).toBeGreaterThanOrEqual(4.5);
});

test("3D model route without WebGL offers the photo walkthrough", async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-ignore
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (orig as any).call(this, type, ...rest);
    };
  });
  await page.goto("/explore");
  await expect(page.locator("[data-fail]")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "Use the photo walkthrough" })).toBeVisible();
});
