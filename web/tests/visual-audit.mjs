/**
 * V5 Visual Audit - Comprehensive Screenshot Capture
 * 
 * Captures every camera keyframe at all four TOD settings across
 * desktop, tablet, and mobile viewports.
 */

import { chromium } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const OUT_DIR = '../deliverables/web/v5_audit';
const VIEWPORTS = {
  desktop: { width: 1920, height: 1080 },
  tablet: { width: 768, height: 1024, isMobile: true, hasTouch: true },
  mobile: { width: 375, height: 812, isMobile: true, hasTouch: true },
};

const TOD = ['day', 'golden', 'dusk', 'night'];
const TOD_INDEX = { day: 0, golden: 1, dusk: 2, night: 2 }; // Note: golden doesn't exist, use dusk for evening

// Scroll positions for each camera keyframe (0-5)
const KEYFRAMES = [
  { name: 'hero', scroll: 0 },
  { name: 'approach', scroll: 0.2 },
  { name: 'worms_eye', scroll: 0.35 },
  { name: 'west_sweep', scroll: 0.55 },
  { name: 'crown', scroll: 0.75 },
  { name: 'aerial', scroll: 1.0 },
];

async function waitForReady(page, timeout = 120000) {
  await page.waitForFunction(() => {
    const d = window.__curv;
    return d && (d.contextReady || d.failed);
  }, null, { timeout });
  await page.waitForTimeout(2000);
}

async function setTod(page, index) {
  await page.click(`#tod button[data-t="${index}"]`);
  // Wait for TOD transition
  await page.waitForTimeout(2500);
  await page.waitForFunction(
    (target) => Math.abs(window.__curv.tod - target) < 0.1,
    index,
    { timeout: 30000 }
  );
  await page.waitForTimeout(500);
}

async function scrollTo(page, progress) {
  await page.evaluate((p) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, max * p);
  }, progress);
  await page.waitForTimeout(3000); // Wait for camera easing
}

async function getDiag(page) {
  return page.evaluate(() => window.__curv);
}

async function captureViewport(browser, viewport, outDir) {
  const ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.isMobile || false,
    hasTouch: viewport.hasTouch || false,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();

  console.log(`\n=== ${viewport.name} (${viewport.width}x${viewport.height}) ===`);

  await page.goto('http://localhost:4173/walkthrough.html?capture=1');
  await waitForReady(page);

  const diag = await getDiag(page);
  console.log(`  Ready: ${diag.ready}, Context: ${diag.contextReady}`);
  console.log(`  Draw calls: ${diag.drawCalls}, Triangles: ${diag.triangles}`);
  console.log(`  Mobile: ${diag.mobile}, DPR: ${diag.dpr}`);

  const results = {
    viewport: viewport.name,
    width: viewport.width,
    height: viewport.height,
    mobile: diag.mobile,
    drawCalls: diag.drawCalls,
    triangles: diag.triangles,
    dpr: diag.dpr,
    shots: [],
  };

  // Capture each keyframe at each TOD
  for (const kf of KEYFRAMES) {
    await scrollTo(page, kf.scroll);

    for (let todIdx = 0; todIdx <= 2; todIdx++) {
      const todName = ['day', 'evening', 'night'][todIdx];
      await setTod(page, todIdx);

      const d = await getDiag(page);
      const filename = `${viewport.name}_${kf.name}_${todName}.png`;
      await page.screenshot({ path: path.join(outDir, filename) });

      results.shots.push({
        keyframe: kf.name,
        tod: todName,
        file: filename,
        camera: d.camera,
        interiorMix: d.interiorMix,
        fps: d.fps,
      });

      console.log(`  Captured: ${filename} (cam: [${d.camera.map(c => c.toFixed(1)).join(', ')}])`);
    }
  }

  // Additional detail shots
  // Close facade view
  await scrollTo(page, 0.3);
  await setTod(page, 0);
  await page.screenshot({ path: path.join(outDir, `${viewport.name}_facade_close_day.png`) });

  // Night facade
  await setTod(page, 2);
  await page.screenshot({ path: path.join(outDir, `${viewport.name}_facade_close_night.png`) });

  await ctx.close();
  return results;
}

async function main() {
  // Create output directory
  const outDir = path.resolve(import.meta.dirname, OUT_DIR);
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const allResults = [];

  try {
    for (const [name, vp] of Object.entries(VIEWPORTS)) {
      const result = await captureViewport(browser, { ...vp, name }, outDir);
      allResults.push(result);
    }

    // Write summary
    fs.writeFileSync(
      path.join(outDir, 'audit_results.json'),
      JSON.stringify(allResults, null, 2)
    );

    console.log('\n=== SUMMARY ===');
    for (const r of allResults) {
      console.log(`${r.viewport}: ${r.shots.length} shots, ${r.drawCalls} calls, ${r.triangles} tris`);
    }
  } finally {
    await browser.close();
  }
}

main().catch(console.error);
