#!/usr/bin/env node
/**
 * V5 Visual Audit - Comprehensive Screenshot Capture
 * Waits for WebGL scene to fully load before capturing
 */

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '..', 'deliverables', 'web', 'v5_visual_audit');
const BASE_URL = 'http://localhost:4173';

// Viewport configurations
const VIEWPORTS = {
  desktop: { width: 1440, height: 900, dpr: 2 },
  tablet: { width: 768, height: 1024, dpr: 2 },
  mobile: { width: 390, height: 844, dpr: 2 }
};

// Comprehensive capture matrix
const CAPTURES = [
  // Hero positions at different TOD
  { name: 'hero_day', tod: 11, scroll: 0 },
  { name: 'hero_golden', tod: 17, scroll: 0 },
  { name: 'hero_dusk', tod: 19, scroll: 0 },
  { name: 'hero_night', tod: 22, scroll: 0 },
  
  // Scroll positions (mid-day)
  { name: 'approach', tod: 12, scroll: 0.2 },
  { name: 'close', tod: 12, scroll: 0.4 },
  { name: 'elevated', tod: 12, scroll: 0.6 },
  { name: 'sweep', tod: 12, scroll: 0.8 },
  { name: 'aerial', tod: 12, scroll: 1.0 },
  
  // Night aerial
  { name: 'aerial_night', tod: 22, scroll: 1.0 },
];

/**
 * Wait for WebGL scene to fully load
 */
async function waitForSceneLoad(page, timeout = 60000) {
  const start = Date.now();
  
  // Wait for the loading screen to disappear
  while (Date.now() - start < timeout) {
    const loadingVisible = await page.evaluate(() => {
      const loader = document.querySelector('[data-loading]');
      const loadingText = document.body.innerText.includes('Still loading');
      const canvas = document.querySelector('canvas');
      return !canvas || loadingText || (loader && getComputedStyle(loader).opacity !== '0');
    });
    
    if (!loadingVisible) {
      // Additional wait for WebGL render to stabilize
      await page.waitForTimeout(2000);
      return true;
    }
    
    await page.waitForTimeout(500);
  }
  
  return false;
}

/**
 * Capture diagnostics from the page
 */
async function getDiagnostics(page) {
  return await page.evaluate(() => {
    const diag = window.diag || {};
    return {
      fps: diag.fps || 0,
      drawCalls: diag.drawCalls || 0,
      triangles: diag.triangles || 0,
      dpr: diag.dpr || window.devicePixelRatio,
      qualityLevel: diag.qualityLevel || 0,
      loaded: !!document.querySelector('canvas')
    };
  });
}

async function captureAuditScreenshots() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ headless: true });
  const results = { captures: [], diagnostics: {}, errors: [] };
  
  console.log('V5 Visual Audit - Screenshot Capture');
  console.log('=====================================\n');

  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    console.log(`\n📱 ${device.toUpperCase()} (${viewport.width}x${viewport.height} @ ${viewport.dpr}x)`);
    console.log('─'.repeat(50));
    
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.dpr
    });
    const page = await context.newPage();
    
    // Enable console logging
    page.on('console', msg => {
      if (msg.type() === 'error') {
        results.errors.push({ device, message: msg.text() });
      }
    });
    
    for (const capture of CAPTURES) {
      const query = `?tod=${capture.tod}&scroll=${capture.scroll}`;
      const url = `${BASE_URL}/${query}`;
      const filename = `${device}_${capture.name}.png`;
      const filepath = join(OUTPUT_DIR, filename);
      
      try {
        process.stdout.write(`  ${capture.name.padEnd(15)} ... `);
        
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        
        const loaded = await waitForSceneLoad(page, 45000);
        
        if (!loaded) {
          console.log('❌ TIMEOUT (scene did not load)');
          results.captures.push({ file: filename, status: 'timeout' });
          continue;
        }
        
        // Get diagnostics before screenshot
        const diag = await getDiagnostics(page);
        results.diagnostics[filename] = diag;
        
        await page.screenshot({ path: filepath, type: 'png' });
        
        console.log(`✅ (${diag.drawCalls} calls, ${diag.fps}fps)`);
        results.captures.push({ file: filename, status: 'success', diag });
        
      } catch (err) {
        console.log(`❌ ${err.message.slice(0, 40)}`);
        results.captures.push({ file: filename, status: 'error', error: err.message });
      }
    }
    
    await context.close();
  }

  await browser.close();

  // Write results summary
  const summary = {
    timestamp: new Date().toISOString(),
    ...results,
    stats: {
      total: results.captures.length,
      success: results.captures.filter(c => c.status === 'success').length,
      failed: results.captures.filter(c => c.status !== 'success').length
    }
  };
  
  await writeFile(
    join(OUTPUT_DIR, 'audit-results.json'),
    JSON.stringify(summary, null, 2)
  );

  console.log('\n=====================================');
  console.log(`📊 Summary: ${summary.stats.success}/${summary.stats.total} screenshots captured`);
  console.log(`📁 Output: ${OUTPUT_DIR}`);
  
  if (results.errors.length > 0) {
    console.log(`\n⚠️ Console errors detected (${results.errors.length}):`);
    results.errors.slice(0, 5).forEach(e => console.log(`   - ${e.message.slice(0, 60)}`));
  }
  
  return summary;
}

captureAuditScreenshots().catch(console.error);
