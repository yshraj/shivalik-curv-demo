#!/usr/bin/env node
/**
 * V5 Final Visual Audit - Waits for veil animation to complete
 */

import { chromium } from 'playwright';
import { mkdir } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '..', 'deliverables', 'web', 'v5_correction');
const BASE_URL = 'http://localhost:4173';

const CAPTURES = [
  { name: 'hero_day', tod: 11, scroll: 0 },
  { name: 'hero_golden', tod: 17, scroll: 0 },
  { name: 'hero_night', tod: 22, scroll: 0 },
  { name: 'mid', tod: 12, scroll: 0.5 },
  { name: 'aerial', tod: 12, scroll: 1.0 },
  { name: 'aerial_night', tod: 22, scroll: 1.0 },
];

async function capture() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ 
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  
  console.log('V5 Final Visual Audit');
  console.log('=====================\n');
  
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1
  });
  
  const page = await context.newPage();
  
  for (const cap of CAPTURES) {
    const url = `${BASE_URL}/?tod=${cap.tod}&scroll=${cap.scroll}`;
    const filename = `desktop_${cap.name}.png`;
    const filepath = join(OUTPUT_DIR, filename);
    
    process.stdout.write(`${cap.name.padEnd(15)} ... `);
    
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      
      // Wait for __curv.ready AND __curv.contextReady
      await page.waitForFunction(() => {
        const d = window.__curv;
        return d && d.ready && d.contextReady;
      }, { timeout: 120000 });
      
      // Wait for veil to have 'gone' class
      await page.waitForSelector('#veil.gone', { timeout: 30000 });
      
      // CRITICAL: Wait for CSS transition to complete (1.6s per CSS)
      await page.waitForTimeout(2000);
      
      // Force veil to be invisible via JS to ensure screenshot shows 3D
      await page.evaluate(() => {
        const veil = document.getElementById('veil');
        if (veil) veil.style.display = 'none';
      });
      
      // Additional frame wait
      await page.waitForTimeout(500);
      
      const diag = await page.evaluate(() => window.__curv || {});
      await page.screenshot({ path: filepath, type: 'png' });
      console.log(`✅ (${diag.drawCalls} draw calls, ${diag.fps} fps)`);
      
    } catch (err) {
      console.log(`❌ ${err.message.slice(0, 60)}`);
      // Take debug screenshot
      await page.screenshot({ path: filepath.replace('.png', '_DEBUG.png'), type: 'png' });
    }
  }
  
  await browser.close();
  console.log(`\n📁 Output: ${OUTPUT_DIR}`);
}

capture().catch(console.error);
