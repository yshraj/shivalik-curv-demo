#!/usr/bin/env node
/**
 * V5 Fast Comprehensive Audit Screenshot Capture
 * Optimized version that reuses page and does in-browser navigation
 */

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '..', 'deliverables', 'web', 'v5_audit_comprehensive', 'screenshots');
const BASE_URL = 'http://localhost:4173';

// Viewport configurations
const VIEWPORTS = {
  desktop: { width: 1920, height: 1080, dpr: 2 },
  tablet: { width: 768, height: 1024, dpr: 2 },
  mobile: { width: 390, height: 844, dpr: 2 }
};

// Comprehensive capture matrix - 50+ captures
const CAPTURES = [
  // === HERO POSITION (scroll=0) - all TOD ===
  { name: 'hero_day', tod: 11, scroll: 0, desc: 'Hero establishing shot, mid-day' },
  { name: 'hero_golden', tod: 17, scroll: 0, desc: 'Hero shot, golden hour' },
  { name: 'hero_dusk', tod: 19, scroll: 0, desc: 'Hero shot, dusk/blue hour' },
  { name: 'hero_night', tod: 22, scroll: 0, desc: 'Hero shot, night' },
  
  // === APPROACH (scroll=0.15-0.25) - key problem area for roads/traffic ===
  { name: 'approach_early_day', tod: 12, scroll: 0.15, desc: 'Early approach, boulevard visible' },
  { name: 'approach_mid_day', tod: 12, scroll: 0.2, desc: 'Approach position, traffic/roads check' },
  { name: 'approach_night', tod: 22, scroll: 0.2, desc: 'Approach at night, lights check' },
  
  // === WORMS EYE / CLOSE (scroll=0.3-0.4) - building/tower detail ===
  { name: 'close_entrance_day', tod: 11, scroll: 0.35, desc: 'Close to entrance, building detail' },
  { name: 'close_entrance_dusk', tod: 19, scroll: 0.35, desc: 'Close entrance at dusk' },
  
  // === WEST SWEEP (scroll=0.5-0.6) - tower facade and environment ===
  { name: 'west_sweep_day', tod: 11, scroll: 0.5, desc: 'West view of tower' },
  { name: 'west_sweep_golden', tod: 17, scroll: 0.5, desc: 'West view golden hour' },
  { name: 'west_sweep_night', tod: 22, scroll: 0.55, desc: 'West view at night' },
  
  // === CROWN VIEW (scroll=0.65-0.8) - elevated perspective ===
  { name: 'crown_day', tod: 12, scroll: 0.7, desc: 'Crown elevated view' },
  { name: 'crown_dusk', tod: 19, scroll: 0.7, desc: 'Crown view at dusk' },
  
  // === AERIAL (scroll=0.85-1.0) - full site overview ===
  { name: 'aerial_day', tod: 11, scroll: 0.9, desc: 'Aerial day view' },
  { name: 'aerial_golden', tod: 17, scroll: 0.95, desc: 'Aerial golden hour' },
  { name: 'aerial_night', tod: 22, scroll: 1.0, desc: 'Aerial night, full lights' },
  { name: 'aerial_full_day', tod: 12, scroll: 1.0, desc: 'Full aerial, site context' },
  
  // === ADDITIONAL POSITIONS ===
  { name: 'road_boulevard', tod: 12, scroll: 0.12, desc: 'Boulevard road check' },
  { name: 'road_intersection', tod: 12, scroll: 0.18, desc: 'Road intersection area' },
  { name: 'road_loop', tod: 11, scroll: 0.42, desc: 'Tower loop road' },
  { name: 'traffic_day', tod: 14, scroll: 0.22, desc: 'Traffic vehicles check' },
  { name: 'traffic_night', tod: 22, scroll: 0.22, desc: 'Traffic at night' },
  { name: 'buildings_near', tod: 12, scroll: 0.28, desc: 'Nearby buildings check' },
  { name: 'buildings_cluster', tod: 11, scroll: 0.45, desc: 'Building cluster area' },
  { name: 'trees_avenue', tod: 12, scroll: 0.15, desc: 'Avenue trees check' },
  { name: 'trees_plaza', tod: 11, scroll: 0.4, desc: 'Plaza landscaping' },
];

/**
 * Wait for scene to be ready and animation to settle
 */
async function waitForRender(page, ms = 1500) {
  // Wait for animation frame to complete
  await page.evaluate(async (waitMs) => {
    await new Promise(resolve => {
      let frames = 0;
      const targetFrames = Math.ceil(waitMs / 16.67);
      function tick() {
        frames++;
        if (frames >= targetFrames) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }, ms);
}

/**
 * Navigate via URL params change and wait for render
 */
async function navigateTo(page, tod, scroll) {
  await page.evaluate(({ tod, scroll }) => {
    // Update URL without reload
    const url = new URL(window.location);
    url.searchParams.set('tod', String(tod));
    url.searchParams.set('scroll', String(scroll));
    window.history.replaceState({}, '', url);
    
    // Trigger TOD change if there's a global function
    const buttons = document.querySelectorAll('#tod button');
    const todIndex = tod < 14 ? 0 : tod < 18 ? 1 : tod < 21 ? 2 : 3;
    if (buttons[todIndex]) buttons[todIndex].click();
    
    // Scroll to position
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo(0, scroll * maxScroll);
  }, { tod, scroll });
  
  // Wait for render to settle
  await waitForRender(page, 1000);
}

/**
 * Get diagnostics from the page
 */
async function getDiagnostics(page) {
  return await page.evaluate(() => {
    const curv = window.__curv || {};
    return {
      fps: curv.fps || 0,
      drawCalls: curv.drawCalls || 0,
      triangles: curv.triangles || 0,
      tod: curv.tod || 0,
      prog: curv.prog || 0
    };
  });
}

async function captureAudit() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ 
    headless: true,
    args: ['--use-gl=egl', '--enable-webgl']
  });
  
  const results = { captures: [], index: [] };
  let successCount = 0;
  let failCount = 0;

  console.log('╔═══════════════════════════════════════════════════════════════╗');
  console.log('║  V5 Fast Audit - Screenshot Capture                           ║');
  console.log('╚═══════════════════════════════════════════════════════════════╝\n');

  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    console.log(`\n📱 ${device.toUpperCase()} (${viewport.width}x${viewport.height})`);
    console.log('─'.repeat(50));
    
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.dpr
    });
    const page = await context.newPage();
    
    // Initial load - this takes the longest
    console.log('  Loading scene...');
    const initialUrl = `${BASE_URL}/?tod=12&scroll=0&capture=1`;
    await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    
    // Wait for full scene load
    let loaded = false;
    for (let i = 0; i < 120; i++) { // 2 minute max wait
      const state = await page.evaluate(() => {
        const curv = window.__curv;
        const veil = document.getElementById('veil');
        return {
          ready: curv?.ready || false,
          contextReady: curv?.contextReady || false,
          veilGone: veil?.classList.contains('gone') || false
        };
      });
      
      if (state.ready && state.contextReady && state.veilGone) {
        loaded = true;
        break;
      }
      await page.waitForTimeout(1000);
    }
    
    if (!loaded) {
      console.log('  ⚠️ Scene did not fully load, proceeding anyway');
    } else {
      console.log('  ✅ Scene loaded');
    }
    
    // Capture each position by navigating in-page
    for (const capture of CAPTURES) {
      const filename = `${device}_${capture.name}.png`;
      const filepath = join(OUTPUT_DIR, filename);
      
      try {
        process.stdout.write(`  ${capture.name.padEnd(20)} ... `);
        
        await navigateTo(page, capture.tod, capture.scroll);
        
        const diag = await getDiagnostics(page);
        
        await page.screenshot({ path: filepath, type: 'png' });
        
        console.log(`✅ (tod:${diag.tod.toFixed(1)}, prog:${diag.prog.toFixed(2)})`);
        results.captures.push({ file: filename, status: 'success', diag, capture });
        successCount++;
        
        results.index.push({
          filename,
          viewport: `${viewport.width}x${viewport.height}`,
          device,
          cameraPosition: capture.name,
          timeOfDay: capture.tod,
          scroll: capture.scroll,
          description: capture.desc,
          issues: []
        });
        
      } catch (err) {
        console.log(`❌ ${err.message.slice(0, 40)}`);
        results.captures.push({ file: filename, status: 'error', error: err.message });
        failCount++;
      }
    }
    
    await context.close();
  }

  await browser.close();

  // Write results
  await writeFile(
    join(OUTPUT_DIR, 'capture-results.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), stats: { total: results.captures.length, success: successCount, failed: failCount }, captures: results.captures }, null, 2)
  );
  
  await writeFile(
    join(OUTPUT_DIR, 'screenshot-index.json'),
    JSON.stringify(results.index, null, 2)
  );

  console.log('\n' + '═'.repeat(50));
  console.log(`📊 Total: ${successCount}/${results.captures.length} screenshots`);
  console.log(`📁 Output: ${OUTPUT_DIR}\n`);
  
  return results;
}

captureAudit().catch(err => {
  console.error('❌ Capture failed:', err);
  process.exit(1);
});
