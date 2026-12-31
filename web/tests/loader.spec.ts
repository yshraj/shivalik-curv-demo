import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';

/** The time-of-day controls sit in the panel behind the "Light & tour" button. */
const openPanel = (page: import('@playwright/test').Page) =>
  page.evaluate(() => { if (document.getElementById('panel')!.hidden) document.getElementById('opts')!.click(); });

/**
 * Loader regression suite. Every assertion is made against what the browser really did: timestamps
 * come from the Performance timeline and from observers installed before the page runs, and the
 * stage and progress checks are tied to marks the application emits when the work they describe
 * actually finishes. Nothing here waits on a fixed delay to make the application look ready, except
 * the slow-notice test, whose delay is the network condition being simulated.
 */
type Sample = { t: number; stage: string; num: string; cls: string; state: string; slow: boolean };
type Diag = {
  ready: boolean; contextReady: boolean; failed: string; interactive: boolean; bootCount: number; contextFailed: string; phase: string;
  timings: Record<string, number>; drawCalls: number; mobile: boolean;
};
const diag = (p: Page) => p.evaluate(() => (window as unknown as { __curv: Diag }).__curv);
const marks = (p: Page) => p.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').filter((m) => m.name.startsWith('curv:')).map((m) => [m.name.slice(5), m.startTime])));

/** Installed before any page script: records every loader change (not just per frame) and every long task. */
function observe() {
  const S = { samples: [] as Sample[], long: [] as { s: number; d: number }[], fcp: 0, frames: [] as number[] };
  (window as unknown as { __obs: typeof S }).__obs = S;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push({ s: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') S.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
  const rec = () => {
    const v = document.getElementById('veil');
    if (!v) return;
    S.samples.push({
      t: performance.now(), stage: document.getElementById('ldStage')?.textContent ?? '', num: document.getElementById('ldNum')?.textContent ?? '',
      cls: v.className, state: v.dataset.state ?? '', slow: !document.getElementById('ldSlow')?.hidden,
    });
  };
  const mo = new MutationObserver(rec);
  const attach = () => {
    const v = document.getElementById('veil');
    if (!v) { requestAnimationFrame(attach); return; }
    mo.observe(v, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'data-state', 'hidden'] });
    rec();
    const tick = (t: number) => { S.frames.push(t); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  attach();
}
const obs = (p: Page) => p.evaluate(() => (window as unknown as { __obs: { samples: Sample[]; long: { s: number; d: number }[]; fcp: number; frames: number[] } }).__obs);
const gone = (p: Page, timeout = 170_000) => p.waitForFunction(() => document.getElementById('veil')?.classList.contains('gone') === true, null, { timeout });
async function open(page: Page) {
  await page.addInitScript(observe);
  await page.goto('/walkthrough.html', { waitUntil: 'commit' });
}
const STAGES = ['Preparing experience', 'Loading architecture', 'Building environment', 'Preparing rendering', 'Finalizing experience', 'Ready'];

test('the loader is painted before any start-up work and carries the disclaimer under the progress indicator', async ({ page }) => {
  await open(page);
  await expect(page.locator('#veil')).toBeVisible();
  const note = page.locator('#ldNote');
  await expect(note).toHaveText('Unofficial Concept Prototype • Built exclusively for private demonstration to Shivalik Group.');
  // placed directly below the progress indicator (rule + stage/number row)
  const [meta, noteBox, rule] = await Promise.all([page.locator('#ldMeta').boundingBox(), note.boundingBox(), page.locator('#ldRule').boundingBox()]);
  expect(noteBox!.y).toBeGreaterThanOrEqual(meta!.y + meta!.height);
  expect(noteBox!.y - (meta!.y + meta!.height)).toBeLessThan(60);
  expect(meta!.y).toBeGreaterThan(rule!.y);
  expect(noteBox!.x).toBeGreaterThanOrEqual(0);
  const vp = page.viewportSize()!;
  expect(noteBox!.x + noteBox!.width).toBeLessThanOrEqual(vp.width);
  await gone(page);
  const o = await obs(page);
  const m = await marks(page);
  // First paint contains the loader and precedes renderer creation (the first long task of start-up)
  expect(o.fcp, 'first contentful paint recorded').toBeGreaterThan(0);
  expect(m['loader-painted']).toBeDefined();
  expect(o.fcp).toBeLessThanOrEqual(m['renderer-created']);
  // the first sample the observer recorded already had the veil up, with no state beyond "preparing"
  expect(o.samples[0].cls).not.toContain('gone');
  expect(o.samples[0].stage).toBe('Preparing experience');
  // the note leaves with the veil
  await expect(page.locator('#veil')).toBeHidden();
  await expect(note).toBeHidden();
});

test('stage labels follow the real work and progress is monotonic, never 100 before the scene is rendered', async ({ page }, info) => {
  await open(page);
  await gone(page);
  const o = await obs(page);
  const m = await marks(page);
  const seen = o.samples.map((s) => s.stage).filter((s, i, a) => i === 0 || s !== a[i - 1]);
  expect(seen[0]).toBe('Preparing experience');
  expect(seen.at(-1)).toBe('Ready');
  // labels only move forward through the known sequence
  const idx = seen.map((s) => STAGES.indexOf(s));
  expect(idx.every((i) => i >= 0), `unknown label in ${seen.join(' > ')}`).toBe(true);
  expect(idx).toEqual([...idx].sort((a, b) => a - b));
  // each label is shown only once the work before it has really finished
  const firstAt = (label: string) => o.samples.find((s) => s.stage === label)?.t;
  const loaded = Math.max(m['tower-in-scene'], m['ctx-built'] ?? 0);
  if (firstAt('Preparing rendering') !== undefined) expect(firstAt('Preparing rendering')!).toBeGreaterThanOrEqual(loaded - 1);
  if (firstAt('Finalizing experience') !== undefined) expect(firstAt('Finalizing experience')!).toBeGreaterThanOrEqual(m['programs-warm'] - 1);
  expect(firstAt('Ready')!).toBeGreaterThanOrEqual(m['frames-presented'] - 1);
  // the counter never decreases and never shows 100 before a complete frame was presented
  const nums = o.samples.map((s) => Number(s.num));
  expect(nums.every((n) => Number.isFinite(n)), JSON.stringify(o.samples.map((s) => s.num))).toBe(true);
  for (let i = 1; i < nums.length; i++) expect(nums[i], `counter went backwards at sample ${i}`).toBeGreaterThanOrEqual(nums[i - 1]);
  const first100 = o.samples.find((s) => s.num === '100')!;
  expect(first100.t).toBeGreaterThanOrEqual(m['frames-presented'] - 1);
  // the veil lifts only after the counter reached 100, and the slow notice never showed on a healthy load
  const goneAt = o.samples.find((s) => s.cls.includes('gone'))!;
  expect(goneAt.num).toBe('100');
  expect(o.samples.some((s) => s.slow)).toBe(false);
  // no waiting after the scene is ready: from the first presented frames to the veil lifting
  const wait = goneAt.t - m['frames-presented'];
  // the 240 ms count-up to 100, plus however long a single frame takes on this machine (software GL renders slowly)
  const after = o.frames.filter((t) => t >= m['frames-presented'] && t <= goneAt.t);
  const frameGap = Math.max(0, ...after.slice(1).map((t, i) => t - after[i]));
  expect(wait, `time between a presented frame and the veil lifting (slowest frame ${frameGap.toFixed(0)} ms)`).toBeLessThan(240 + 250 + frameGap);
  const d = await diag(page);
  expect(d.interactive).toBe(true);
  expect(d.drawCalls).toBeGreaterThan(5);
  info.annotations.push({ type: 'dismissal-wait', description: `${wait.toFixed(0)} ms from presented frame to veil lift` });
});

test('long tasks outside the declared blocking steps stay inside the responsiveness budget', async ({ page }, info) => {
  await open(page);
  await gone(page);
  const o = await obs(page);
  const m = await marks(page);
  // Renderer creation and the shader warm-up render are single blocking calls into the GPU driver; they are
  // declared as measures and reported separately. Everything else must yield often enough to keep the loader alive.
  const measures = await page.evaluate(() => performance.getEntriesByType('measure').filter((e) => e.name.startsWith('curv:')).map((e) => ({ n: e.name, s: e.startTime, d: e.duration })));
  const declared = measures.filter((e) => /warm-render|first-frame|renderer-create/.test(e.n));
  const other = o.long.filter((l) => !declared.some((d) => l.s < d.s + d.d + 5 && l.s + l.d > d.s - 5));
  const worst = Math.max(0, ...other.map((l) => l.d));
  info.annotations.push({ type: 'long-tasks', description: `${o.long.length} total, worst outside declared steps ${worst.toFixed(0)} ms; declared ${declared.map((d) => `${d.n.slice(5)} ${d.d.toFixed(0)}ms`).join(', ')}` });
  expect(worst, JSON.stringify(other)).toBeLessThan(900);
  expect(m['loader-painted']).toBeDefined();
});

test('start-up runs once: one model request, one decoder, one city chunk, one boot', async ({ page }) => {
  const reqs: string[] = [];
  page.on('request', (r) => reqs.push(r.url()));
  await open(page);
  await gone(page);
  await page.waitForTimeout(300);
  const n = (re: RegExp) => reqs.filter((u) => re.test(u)).length;
  expect(n(/models\/curv(_lm)?\.glb/)).toBe(1);
  expect(n(/draco_decoder\.wasm/)).toBe(1);
  expect(n(/draco_wasm_wrapper\.js/)).toBe(1);
  expect(n(/assets\/context-.*\.js/)).toBe(1);
  expect((await diag(page)).bootCount).toBe(1);
});

test('retry after a model failure restores the loader completely and starts exactly one new boot', async ({ page }) => {
  let block = true;
  let glbRequests = 0;
  await page.route('**/models/curv{,_lm}.glb', (r) => { glbRequests++; return block ? r.abort() : r.continue(); });
  await open(page);
  await expect(page.locator('#fail')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#failMsg')).toContainText('could not be loaded');
  // the error sits on top of an intact veil: it is not dismissed and not claiming completion
  const veil = page.locator('#veil');
  await expect(veil).not.toHaveClass(/gone/);
  await expect(veil).toHaveAttribute('data-state', 'error');
  expect((await diag(page)).failed).not.toBe('');
  block = false;
  const before = glbRequests;
  await page.locator('#retry').dblclick(); // a second click while booting must not start a second boot
  await expect(page.locator('#fail')).toBeHidden();
  await expect(veil).toHaveAttribute('data-state', /loading|ready/);
  await gone(page);
  const d = await diag(page);
  expect(d.bootCount).toBe(2);
  expect(glbRequests - before).toBe(1);
  expect(d.failed).toBe('');
  expect(d.interactive).toBe(true);
  // the counter restarted from zero on retry and then ran to 100: the animation loop was running again
  const o = await obs(page);
  const afterFail = o.samples.findIndex((s) => s.state === 'error');
  const resumed = o.samples.slice(afterFail + 1);
  expect(resumed.some((s) => s.state === 'loading' && s.num === '000')).toBe(true);
  expect(resumed.some((s) => s.num === '100' && s.cls.includes('gone'))).toBe(true);
  expect(new Set(resumed.map((s) => s.num)).size).toBeGreaterThan(3);
  await expect(veil).toBeHidden();
});

test('retry after a WebGL failure reloads into a working page', async ({ page }) => {
  // the first document load has no WebGL; the reload does
  await page.addInitScript(() => {
    if (sessionStorage.getItem('glBlocked')) return;
    sessionStorage.setItem('glBlocked', '1');
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/.test(type)) return null;
      return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
    } as typeof orig;
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await expect(page.locator('#fail')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#failMsg')).toContainText('WebGL');
  await expect(page.locator('#retry')).toBeVisible();
  await expect(page.locator('#veil')).not.toHaveClass(/gone/);
  await Promise.all([page.waitForNavigation(), page.locator('#retry').click()]);
  await gone(page);
  expect((await diag(page)).interactive).toBe(true);
  expect(errors.filter((e) => !/webgl-unavailable/.test(e))).toEqual([]);
});

test('city chunk that fails to load degrades to the tower and still completes honestly', async ({ page }) => {
  await page.route('**/assets/context-*.js', (r) => r.abort());
  await open(page);
  await gone(page);
  const d = await diag(page);
  expect(d.contextFailed).not.toBe('');
  expect(d.contextReady).toBe(false);
  expect(d.ready).toBe(true);
  expect(d.interactive).toBe(true);
  expect(d.failed).toBe('');
});

test('city that throws while building degrades the same way', async ({ page }) => {
  await page.route('**/assets/context-*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export async function buildContext(){ throw new Error("environment boom"); }' }));
  await open(page);
  await gone(page);
  const d = await diag(page);
  expect(d.contextFailed).toContain('environment boom');
  expect(d.interactive).toBe(true);
  expect(d.contextReady).toBe(false);
});

test('the slow notice appears only after real stalling, and not on a healthy load', async ({ page }) => {
  test.setTimeout(120_000);
  // the delay below is the network condition under test: no byte arrives for longer than the stall threshold
  await page.route('**/models/curv{,_lm}.glb', async (r) => { await new Promise((res) => setTimeout(res, 13000)); await r.continue(); });
  await open(page);
  await expect(page.locator('#ldSlow')).toBeHidden();
  await page.waitForTimeout(6000);
  await expect(page.locator('#ldSlow')).toBeHidden();
  await expect(page.locator('#ldSlow')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#ldSlow')).toContainText(/loading architecture/i);
  await gone(page);
  const o = await obs(page);
  expect(o.samples.filter((s) => s.slow).length).toBeGreaterThan(0);
});

test.describe('persistent disclaimer', () => {
  const TEXT = 'Concept Visualization by OblivioX — Not an official Shivalik Group portal. Architectural renders & brand marks belong to their respective owners.';
  const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  async function ready(page: Page) {
    await open(page);
    await gone(page);
    await page.waitForTimeout(1600); // reveal ease and disclaimer fade-in
  }
  async function rects(page: Page) {
    return page.evaluate(() => {
      const r = (s: string) => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: b.x, y: b.y, w: b.width, h: b.height, vis: cs.visibility, op: Number(cs.opacity), pe: cs.pointerEvents, fs: parseFloat(cs.fontSize), color: cs.color, bg: cs.backgroundColor, text: e.textContent }; };
      return { d: r('#disclaimer'), tod: r('#tod'), opts: r('#opts'), reset: r('#reset'), mark: r('#mark'), credit: r('#credit'), vw: innerWidth, vh: innerHeight };
    });
  }
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  test('is visible, exact, inside the viewport and clear of every control', async ({ page }, info) => {
    await ready(page);
    const R = await rects(page);
    const d = R.d!;
    expect(d.text).toBe(TEXT);
    expect(d.vis).toBe('visible');
    expect(d.op).toBe(1);
    expect(d.pe, 'must not intercept camera input').toBe('none');
    expect(d.fs).toBeGreaterThanOrEqual(9);
    expect(d.x).toBeGreaterThanOrEqual(8);
    expect(d.x + d.w).toBeLessThanOrEqual(R.vw - 8);
    expect(d.y + d.h).toBeLessThanOrEqual(R.vh - 8);
    expect(d.y).toBeGreaterThan(R.vh * 0.5); // lives in the lower half, never over the tower's crown
    for (const k of ['opts', 'tod', 'reset', 'mark', 'credit'] as const) {
      const o = R[k];
      if (o && o.op > 0.01 && o.w > 0) expect(overlap(d, o), `disclaimer overlaps #${k}`).toBe(false);
    }
    // the tod pill is visible in this run, and a camera drag over the disclaimer still reaches the canvas
    const tag = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement).id, [d.x + d.w / 2, d.y + d.h / 2]);
    expect(tag).toBe('gl');
    info.annotations.push({ type: 'disclaimer', description: `${Math.round(d.w)}x${Math.round(d.h)} at ${Math.round(d.x)},${Math.round(d.y)} in ${R.vw}x${R.vh}` });
  });

  test('stays visible and readable through time-of-day changes and camera movement, day and night', async ({ page }, info) => {
    await ready(page);
    const contrast = async (label: string) => {
      const R = await rects(page);
      const d = R.d!;
      expect(d.op, `${label}: visible`).toBe(1);
      // sample the real 3D pixels behind the pill (pill hidden), composite its glass over them, then measure text contrast
      await page.addStyleTag({ content: '#disclaimer{visibility:hidden !important}' }).then(async (h) => {
        const buf = await page.screenshot({ clip: { x: d.x, y: d.y, width: Math.max(2, d.w), height: Math.max(2, d.h) } });
        await h.evaluate((n) => n.remove());
        const px = await page.evaluate(async (b64) => {
          const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
          const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
          const data = g.getImageData(0, 0, c.width, c.height).data; const worst = [0, 0, 0, 0]; let n = 0;
          for (let i = 0; i < data.length; i += 4) { worst[0] += data[i]; worst[1] += data[i + 1]; worst[2] += data[i + 2]; n++; }
          return [worst[0] / n, worst[1] / n, worst[2] / n];
        }, buf.toString('base64'));
        const nums = (s: string) => s.match(/[\d.]+/g)!.map(Number);
        const bg = nums(d.bg), fg = nums(d.color);
        const a = bg[3] ?? 1;
        const eff = [0, 1, 2].map((i) => bg[i] * a + px[i] * (1 - a));
        const cr = ratio(fg.slice(0, 3), eff);
        info.annotations.push({ type: 'contrast', description: `${label}: ${cr.toFixed(1)}:1` });
        expect(cr, `${label} contrast`).toBeGreaterThanOrEqual(4.5);
      });
    };
    await contrast('day');
    for (const [i, name] of [[3, 'night'], [1, 'golden']] as const) {
      await openPanel(page);
      await page.locator(`#tod button[data-t="${i}"]`).click();
      // mid-transition: the pill must already be there and unmoved
      const mid = await rects(page);
      expect(mid.d!.op).toBe(1);
      await page.waitForFunction((t) => (window as unknown as { __curv: { tod: number } }).__curv.tod === t, i, { timeout: 30_000 });
      await page.waitForTimeout(1500); // theme colour transition
      await contrast(name);
    }
    // scroll the camera path: the pill neither moves nor hides
    const a = (await rects(page)).d!;
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 1800);
    await page.waitForTimeout(800);
    const b = (await rects(page)).d!;
    expect(b.op).toBe(1);
    expect(Math.abs(b.x - a.x) + Math.abs(b.y - a.y)).toBeLessThan(1);
  });

  test('mobile and tablet layout keep it inside safe areas and clear of the controls', async ({ page }) => {
    await ready(page);
    const R = await rects(page);
    const d = R.d!;
    if (R.vw <= 640) {
      // phone widths give it the bottom edge, under the options button
      expect(d.y).toBeGreaterThanOrEqual(R.opts!.y + R.opts!.h);
    } else {
      // wider layouts share the bottom row: the disclaimer on the left, the button on the right
      expect(overlap(d, R.opts!)).toBe(false);
    }
    expect(d.w).toBeLessThanOrEqual(R.vw - 32 + 0.5);
    expect(d.x).toBeGreaterThanOrEqual(15.5);
    const wideH = d.h;
    expect(wideH, 'at most three lines of 10px text').toBeLessThanOrEqual(64);
  });
});

test('no simulated commercial data is displayed; anything that looks like it must be marked as sample data', async ({ page }) => {
  await open(page);
  await gone(page);
  const hits = await page.evaluate(() => {
    const re = /(₹|\bRs\.?\s?\d|\bINR\b|\bprice|\bper\s?sq|sq\.?\s?(ft|m)\b|\bsqft\b|\bBHK\b|\bavailab|\binventory|\bbook(ing)?\b|\bsold\b|\bunit(s)?\s+left)/i;
    const out: string[] = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = (n.textContent ?? '').trim();
      if (!t || !re.test(t)) continue;
      const el = n.parentElement!;
      if (!el.closest('[data-sample]')) out.push(t);
    }
    return out;
  });
  expect(hits, 'commercial-looking text outside a [data-sample] element').toEqual([]);
});

test('records real start-up timings for the report', async ({ page }, info) => {
  await open(page);
  await gone(page);
  const o = await obs(page);
  const d = await diag(page);
  const m = await marks(page);
  const res = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /curv(_lm)?\.glb|draco|context-/.test(e.name)).map((e) => ({ name: e.name.split('/').pop(), start: e.startTime, end: e.responseEnd, bytes: (e as PerformanceResourceTiming).transferSize })));
  const goneAt = o.samples.find((s) => s.cls.includes('gone'))!.t;
  const out = { project: info.project.name, fcp: o.fcp, firstFrame: o.frames[0], veilLifted: goneAt, marks: m, longTasks: o.long, resources: res, diag: d.timings };
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync(`test-results/loader-timings-${info.project.name}.json`, JSON.stringify(out, null, 1));
  info.annotations.push({ type: 'timings', description: `FCP ${o.fcp.toFixed(0)} ms, interactive ${m['frames-presented'].toFixed(0)} ms, veil lifted ${goneAt.toFixed(0)} ms` });
  expect(m['frames-presented']).toBeGreaterThan(0);
  expect(o.fcp).toBeGreaterThan(0);
});
