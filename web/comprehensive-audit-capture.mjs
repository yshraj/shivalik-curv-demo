#!/usr/bin/env node
/**
 * V5 Comprehensive Audit Screenshot Capture
 * Captures 50+ distinct screenshots for full visual audit
 * 
 * Coverage:
 * - 3 viewports (desktop, tablet, mobile)
 * - 4 time-of-day states (day, golden, dusk, night)
 * - Multiple camera positions (hero, approach, mid-range, close, elevated, aerial)
 * - Scene areas (roads, buildings, traffic, landscaping, tower)
 * - Edge cases and potential problem areas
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
  { name: 'approach_late_day', tod: 14, scroll: 0.25, desc: 'Late approach, intersection check' },
  { name: 'approach_night', tod: 22, scroll: 0.2, desc: 'Approach at night, lights check' },
  
  // === WORMS EYE / CLOSE (scroll=0.3-0.4) - building/tower detail ===
  { name: 'close_entrance_day', tod: 11, scroll: 0.35, desc: 'Close to entrance, building detail' },
  { name: 'close_entrance_dusk', tod: 19, scroll: 0.35, desc: 'Close entrance at dusk' },
  { name: 'close_low_angle', tod: 12, scroll: 0.38, desc: 'Low angle close to tower' },
  
  // === WEST SWEEP (scroll=0.5-0.6) - tower facade and environment ===
  { name: 'west_sweep_day', tod: 11, scroll: 0.5, desc: 'West view of tower' },
  { name: 'west_sweep_golden', tod: 17, scroll: 0.5, desc: 'West view golden hour' },
  { name: 'west_sweep_mid', tod: 12, scroll: 0.55, desc: 'Mid-west sweep position' },
  { name: 'west_sweep_late', tod: 14, scroll: 0.6, desc: 'Late west sweep' },
  { name: 'west_sweep_night', tod: 22, scroll: 0.55, desc: 'West view at night' },
  
  // === CROWN VIEW (scroll=0.65-0.8) - elevated perspective ===
  { name: 'crown_day', tod: 12, scroll: 0.7, desc: 'Crown elevated view' },
  { name: 'crown_dusk', tod: 19, scroll: 0.7, desc: 'Crown view at dusk' },
  { name: 'crown_early', tod: 11, scroll: 0.65, desc: 'Early crown position' },
  { name: 'crown_late', tod: 14, scroll: 0.78, desc: 'Late crown position' },
  
  // === AERIAL (scroll=0.85-1.0) - full site overview ===
  { name: 'aerial_day', tod: 11, scroll: 0.9, desc: 'Aerial day view' },
  { name: 'aerial_golden', tod: 17, scroll: 0.95, desc: 'Aerial golden hour' },
  { name: 'aerial_dusk', tod: 19, scroll: 0.95, desc: 'Aerial dusk' },
  { name: 'aerial_night', tod: 22, scroll: 1.0, desc: 'Aerial night, full lights' },
  { name: 'aerial_full_day', tod: 12, scroll: 1.0, desc: 'Full aerial, site context' },
  
  // === SPECIFIC PROBLEM AREAS - Roads and Traffic ===
  { name: 'road_boulevard_day', tod: 12, scroll: 0.12, desc: 'Boulevard road check' },
  { name: 'road_intersection_day', tod: 12, scroll: 0.18, desc: 'Road intersection area' },
  { name: 'road_loop_day', tod: 11, scroll: 0.42, desc: 'Tower loop road' },
  { name: 'traffic_check_day', tod: 14, scroll: 0.22, desc: 'Traffic vehicles check' },
  { name: 'traffic_night', tod: 22, scroll: 0.22, desc: 'Traffic at night, headlights' },
  
  // === SPECIFIC PROBLEM AREAS - Buildings ===
  { name: 'buildings_near_day', tod: 12, scroll: 0.28, desc: 'Nearby buildings check' },
  { name: 'buildings_cluster_day', tod: 11, scroll: 0.45, desc: 'Building cluster area' },
  { name: 'buildings_skyline_day', tod: 12, scroll: 0.85, desc: 'Skyline buildings' },
  { name: 'buildings_night', tod: 22, scroll: 0.45, desc: 'Buildings at night, windows' },
  
  // === SPECIFIC PROBLEM AREAS - Trees and Landscaping ===
  { name: 'trees_avenue_day', tod: 12, scroll: 0.15, desc: 'Avenue trees check' },
  { name: 'trees_plaza_day', tod: 11, scroll: 0.4, desc: 'Plaza landscaping' },
  { name: 'landscaping_aerial', tod: 12, scroll: 0.88, desc: 'Landscaping from aerial' },
  
  // === LOADING AND TRANSITIONS ===
  { name: 'loading_state', tod: 12, scroll: 0, desc: 'Initial loading state', wait: 500 },
  { name: 'loaded_state', tod: 12, scroll: 0, desc: 'Fully loaded state', wait: 5000 },
  
  // === EDGE CAMERA POSITIONS ===
  { name: 'edge_far_day', tod: 12, scroll: 0.02, desc: 'Far camera edge position' },
  { name: 'edge_close_day', tod: 12, scroll: 0.98, desc: 'Close to aerial limit' },
  
  // === ADDITIONAL TIME VARIATIONS ===
  { name: 'morning_hero', tod: 9, scroll: 0, desc: 'Early morning hero' },
  { name: 'noon_aerial', tod: 12, scroll: 1.0, desc: 'Noon aerial' },
  { name: 'afternoon_approach', tod: 15, scroll: 0.2, desc: 'Afternoon approach' },
  { name: 'late_afternoon_west', tod: 16, scroll: 0.55, desc: 'Late afternoon west' },
  { name: 'evening_crown', tod: 18, scroll: 0.7, desc: 'Evening crown view' },
  { name: 'twilight_aerial', tod: 20, scroll: 0.95, desc: 'Twilight aerial' },
  { name: 'late_night_hero', tod: 23, scroll: 0, desc: 'Late night hero' },
];

/**
 * Wait for WebGL scene to fully load
 * The scene exposes window.__curv with ready/contextReady flags
 */
async function waitForSceneLoad(page, timeout = 90000) {
  const start = Date.now();
  
  while (Date.now() - start < timeout) {
    const state = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      // The scene exposes diagnostics on window.__curv
      const curv = window.__curv;
      const veil = document.getElementById('veil');
      const veilGone = veil && veil.classList.contains('gone');
      
      return {
        hasCanvas: !!canvas,
        hasCurv: !!curv,
        ready: curv?.ready || false,
        contextReady: curv?.contextReady || false,
        veilGone: veilGone,
        failed: curv?.failed || ''
      };
    });
    
    // Scene is fully ready when tower and context are loaded and veil is gone
    if (state.hasCanvas && state.ready && state.contextReady && state.veilGone) {
      // Extra wait for render stabilization
      await page.waitForTimeout(2000);
      return true;
    }
    
    // If tower is ready but context isn't after 30s, proceed anyway
    if (state.ready && state.veilGone && Date.now() - start > 30000) {
      await page.waitForTimeout(2000);
      return true;
    }
    
    // Check for fatal errors
    if (state.failed) {
      console.log(`   Scene error: ${state.failed}`);
      return false;
    }
    
    await page.waitForTimeout(500);
  }
  
  // Last check - if tower at least loaded, capture anyway
  const finalState = await page.evaluate(() => {
    const curv = window.__curv;
    return {
      ready: curv?.ready || false,
      contextReady: curv?.contextReady || false
    };
  });
  
  if (finalState.ready) {
    console.log('   (partial load - tower only)');
    await page.waitForTimeout(1500);
    return true;
  }
  
  return false;
}

/**
 * Capture diagnostics from the page
 */
async function getDiagnostics(page) {
  return await page.evaluate(() => {
    const curv = window.__curv || {};
    return {
      fps: curv.fps || 0,
      drawCalls: curv.drawCalls || 0,
      triangles: curv.triangles || 0,
      dpr: curv.dpr || window.devicePixelRatio,
      qualityLevel: curv.qualityLevel || 0,
      loaded: curv.ready || false,
      contextLoaded: curv.contextReady || false,
      tod: curv.tod || 0,
      prog: curv.prog || 0,
      camera: curv.camera || [0, 0, 0]
    };
  });
}

/**
 * Get console errors
 */
function setupConsoleCapture(page) {
  const errors = [];
  const warnings = [];
  
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    } else if (msg.type() === 'warning') {
      warnings.push(msg.text());
    }
  });
  
  page.on('pageerror', err => {
    errors.push(err.message);
  });
  
  return { errors, warnings };
}

async function captureComprehensiveAudit() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ 
    headless: true,
    args: ['--use-gl=egl', '--enable-webgl']
  });
  
  const results = { 
    captures: [], 
    diagnostics: {}, 
    errors: [],
    warnings: [],
    index: []
  };
  
  console.log('╔═══════════════════════════════════════════════════════════════╗');
  console.log('║  V5 Comprehensive Visual Audit - Screenshot Capture          ║');
  console.log('╠═══════════════════════════════════════════════════════════════╣');
  console.log(`║  Total captures planned: ${Object.keys(VIEWPORTS).length * CAPTURES.length} screenshots       ║`);
  console.log('╚═══════════════════════════════════════════════════════════════╝\n');

  let successCount = 0;
  let failCount = 0;

  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    console.log(`\n📱 ${device.toUpperCase()} (${viewport.width}x${viewport.height} @ ${viewport.dpr}x)`);
    console.log('─'.repeat(60));
    
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.dpr
    });
    const page = await context.newPage();
    
    // Setup console capture
    const { errors, warnings } = setupConsoleCapture(page);
    
    for (const capture of CAPTURES) {
      const query = `?tod=${capture.tod}&scroll=${capture.scroll}&capture=1`;
      const url = `${BASE_URL}/${query}`;
      const filename = `${device}_${capture.name}.png`;
      const filepath = join(OUTPUT_DIR, filename);
      
      try {
        process.stdout.write(`  ${capture.name.padEnd(25)} ... `);
        
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        
        // Custom wait time if specified
        if (capture.wait) {
          await page.waitForTimeout(capture.wait);
        } else {
          const loaded = await waitForSceneLoad(page, 45000);
          if (!loaded) {
            console.log('⏳ TIMEOUT (scene may not have loaded)');
            results.captures.push({ file: filename, status: 'timeout', capture });
            failCount++;
            continue;
          }
        }
        
        // Get diagnostics before screenshot
        const diag = await getDiagnostics(page);
        results.diagnostics[filename] = diag;
        
        await page.screenshot({ path: filepath, type: 'png' });
        
        console.log(`✅ (fps:${diag.fps}, calls:${diag.drawCalls})`);
        results.captures.push({ file: filename, status: 'success', diag, capture });
        successCount++;
        
        // Add to index
        results.index.push({
          filename,
          viewport: `${viewport.width}x${viewport.height}`,
          device,
          cameraPosition: capture.name.split('_')[0],
          timeOfDay: capture.tod,
          scroll: capture.scroll,
          description: capture.desc,
          diagnostics: diag,
          issues: [] // To be filled during inspection
        });
        
      } catch (err) {
        console.log(`❌ ${err.message.slice(0, 50)}`);
        results.captures.push({ file: filename, status: 'error', error: err.message, capture });
        failCount++;
      }
    }
    
    // Collect errors for this device
    if (errors.length > 0) {
      results.errors.push({ device, errors: [...errors] });
    }
    if (warnings.length > 0) {
      results.warnings.push({ device, warnings: [...warnings] });
    }
    
    await context.close();
  }

  await browser.close();

  // Write results summary
  const summary = {
    timestamp: new Date().toISOString(),
    outputDir: OUTPUT_DIR,
    stats: {
      total: results.captures.length,
      success: successCount,
      failed: failCount,
      viewports: Object.keys(VIEWPORTS).length,
      capturesPerViewport: CAPTURES.length
    },
    captures: results.captures,
    diagnostics: results.diagnostics,
    errors: results.errors,
    warnings: results.warnings
  };
  
  await writeFile(
    join(OUTPUT_DIR, 'capture-results.json'),
    JSON.stringify(summary, null, 2)
  );
  
  // Write screenshot index
  await writeFile(
    join(OUTPUT_DIR, 'screenshot-index.json'),
    JSON.stringify(results.index, null, 2)
  );

  console.log('\n' + '═'.repeat(60));
  console.log(`📊 CAPTURE SUMMARY`);
  console.log('═'.repeat(60));
  console.log(`   Total Screenshots: ${successCount}/${results.captures.length}`);
  console.log(`   Success: ${successCount}`);
  console.log(`   Failed: ${failCount}`);
  console.log(`   Output Directory: ${OUTPUT_DIR}`);
  
  if (results.errors.length > 0) {
    console.log(`\n⚠️  Console Errors Detected:`);
    results.errors.forEach(e => {
      console.log(`   [${e.device}] ${e.errors.length} error(s)`);
      e.errors.slice(0, 3).forEach(err => console.log(`      - ${err.slice(0, 70)}`));
    });
  }
  
  console.log('\n✅ Capture complete. Run visual inspection next.\n');
  
  return summary;
}

captureComprehensiveAudit().catch(err => {
  console.error('❌ Capture failed:', err);
  process.exit(1);
});
