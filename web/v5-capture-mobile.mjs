#!/usr/bin/env node
/**
 * V5 Screenshot Capture - Mobile and Tablet only
 * Faster capture for remaining viewports
 */

import { chromium } from 'playwright';
import { mkdir } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '..', 'deliverables', 'web', 'v5_audit');
const BASE_URL = 'http://localhost:4173';

const VIEWPORTS = {
  tablet: { width: 768, height: 1024, dpr: 1 },
  mobile: { width: 390, height: 844, dpr: 1 }
};

// Reduced captures for speed
const CAPTURES = [
  { name: 'hero_day', query: '?tod=11&scroll=0' },
  { name: 'hero_night', query: '?tod=22&scroll=0' },
  { name: 'scroll_50', query: '?tod=14&scroll=0.50' },
  { name: 'aerial', query: '?tod=12&scroll=1.0' },
];

async function capture() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ headless: true });
  let count = 0;

  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    console.log(`\n📱 ${device} (${viewport.width}x${viewport.height})...`);
    
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.dpr
    });
    const page = await context.newPage();
    
    for (const capture of CAPTURES) {
      const url = `${BASE_URL}/${capture.query}`;
      const filename = `${device}_${capture.name}.png`;
      const filepath = join(OUTPUT_DIR, filename);
      
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForTimeout(1500);
        await page.screenshot({ path: filepath, type: 'png' });
        console.log(`  ✅ ${filename}`);
        count++;
      } catch (err) {
        console.log(`  ❌ ${filename}: ${err.message.slice(0, 50)}`);
      }
    }
    
    await context.close();
  }

  await browser.close();
  console.log(`\n✅ Captured ${count} screenshots to ${OUTPUT_DIR}`);
}

capture().catch(console.error);
