#!/usr/bin/env node
/**
 * V5 Final Screenshot Capture
 * Captures comprehensive screenshots for v5_audit folder
 */

import { chromium } from 'playwright';
import { mkdir } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '..', 'deliverables', 'web', 'v5_audit');
const BASE_URL = 'http://localhost:4173';

const VIEWPORTS = {
  desktop: { width: 1920, height: 1080 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 }
};

const CAPTURES = [
  // Hero / TOD variations
  { name: 'hero_day', query: '?tod=11&scroll=0', scroll: 0 },
  { name: 'hero_golden', query: '?tod=17&scroll=0', scroll: 0 },
  { name: 'hero_dusk', query: '?tod=19&scroll=0', scroll: 0 },
  { name: 'hero_night', query: '?tod=22&scroll=0', scroll: 0 },
  
  // Scroll positions
  { name: 'scroll_25', query: '?tod=14&scroll=0.25', scroll: 0.25 },
  { name: 'scroll_50', query: '?tod=14&scroll=0.50', scroll: 0.50 },
  { name: 'scroll_75', query: '?tod=14&scroll=0.75', scroll: 0.75 },
  { name: 'scroll_100', query: '?tod=14&scroll=1.0', scroll: 1.0 },
  
  // Aerial at different TOD
  { name: 'aerial_day', query: '?tod=12&scroll=1.0', scroll: 1.0 },
  { name: 'aerial_night', query: '?tod=22&scroll=1.0', scroll: 1.0 },
  
  // Tone mapping comparison
  { name: 'tm_aces', query: '?tod=17&scroll=0.5&tm=aces', scroll: 0.5 },
  { name: 'tm_agx', query: '?tod=17&scroll=0.5&tm=agx', scroll: 0.5 },
  { name: 'tm_neutral', query: '?tod=17&scroll=0.5&tm=neutral', scroll: 0.5 },
];

async function captureScreenshots() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ headless: true });
  const results = [];

  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    console.log(`\n📱 Capturing ${device} (${viewport.width}x${viewport.height})...`);
    
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: device === 'desktop' ? 2 : 1
    });
    const page = await context.newPage();
    
    for (const capture of CAPTURES) {
      const url = `${BASE_URL}/${capture.query}`;
      const filename = `${device}_${capture.name}.png`;
      const filepath = join(OUTPUT_DIR, filename);
      
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        
        // Wait for WebGL to stabilize
        await page.waitForTimeout(2000);
        
        // Dismiss any loading states
        await page.evaluate(() => {
          const loader = document.querySelector('.loading-indicator');
          if (loader) loader.style.display = 'none';
        });
        
        await page.screenshot({ path: filepath, type: 'png' });
        console.log(`  ✅ ${filename}`);
        results.push({ file: filename, status: 'success' });
        
      } catch (err) {
        console.log(`  ❌ ${filename}: ${err.message}`);
        results.push({ file: filename, status: 'failed', error: err.message });
      }
    }
    
    await context.close();
  }

  await browser.close();

  // Summary
  const succeeded = results.filter(r => r.status === 'success').length;
  const failed = results.filter(r => r.status === 'failed').length;
  
  console.log(`\n📊 Capture Summary: ${succeeded} succeeded, ${failed} failed`);
  console.log(`📁 Output: ${OUTPUT_DIR}`);
  
  return results;
}

captureScreenshots().catch(console.error);
