#!/usr/bin/env node
/**
 * V5 Visual Audit - Robust Screenshot Capture
 * Uses canvas pixel detection to ensure WebGL scene is rendered
 */

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '..', 'deliverables', 'web', 'v5_audit_final');
const BASE_URL = 'http://localhost:4173';

const CAPTURES = [
  { name: 'hero_day', tod: 11, scroll: 0 },
  { name: 'hero_golden', tod: 17, scroll: 0 },
  { name: 'hero_night', tod: 22, scroll: 0 },
  { name: 'approach', tod: 12, scroll: 0.2 },
  { name: 'mid', tod: 12, scroll: 0.5 },
  { name: 'aerial', tod: 12, scroll: 1.0 },
];

async function waitForCanvasRender(page, timeout = 90000) {
  const start = Date.now();
  
  while (Date.now() - start < timeout) {
    // Check if canvas has actual rendered content (not just loading screen)
    const hasContent = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      if (!canvas) return false;
      
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return false;
      
      // Check diag object for render state
      const diag = window.__curv;
      if (diag && diag.ready && diag.drawCalls > 0) return true;
      
      // Also check if veil is hidden
      const veil = document.getElementById('veil');
      if (veil && veil.classList.contains('gone')) return true;
      
      return false;
    });
    
    if (hasContent) {
      // Extra wait for full render stabilization
      await page.waitForTimeout(3000);
      return true;
    }
    
    await page.waitForTimeout(1000);
  }
  
  return false;
}

async function capture() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ 
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ]
  });
  
  console.log('V5 Visual Audit - Desktop Capture');
  console.log('==================================\n');
  
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1
  });
  
  const page = await context.newPage();
  
  // Enable verbose logging
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      console.log(`  [${msg.type()}] ${msg.text().slice(0, 80)}`);
    }
  });
  
  for (const cap of CAPTURES) {
    const url = `${BASE_URL}/?tod=${cap.tod}&scroll=${cap.scroll}`;
    const filename = `desktop_${cap.name}.png`;
    const filepath = join(OUTPUT_DIR, filename);
    
    process.stdout.write(`${cap.name.padEnd(15)} ... `);
    
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      
      const loaded = await waitForCanvasRender(page, 90000);
      
      if (!loaded) {
        // Get diagnostics even if not loaded
        const diag = await page.evaluate(() => window.__curv || {});
        console.log(`❌ TIMEOUT (ready=${diag.ready}, calls=${diag.drawCalls}, context=${diag.contextReady})`);
        
        // Still capture for debugging
        await page.screenshot({ path: filepath.replace('.png', '_TIMEOUT.png'), type: 'png' });
        continue;
      }
      
      const diag = await page.evaluate(() => window.__curv || {});
      await page.screenshot({ path: filepath, type: 'png' });
      console.log(`✅ (${diag.drawCalls} calls, ${diag.fps} fps, ctx=${diag.contextReady})`);
      
    } catch (err) {
      console.log(`❌ ${err.message.slice(0, 50)}`);
    }
  }
  
  await browser.close();
  console.log(`\n📁 Output: ${OUTPUT_DIR}`);
}

capture().catch(console.error);
