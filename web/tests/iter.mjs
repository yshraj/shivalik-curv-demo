// Iteration capture: shots across camera positions, lighting states and viewports.
// usage: node tests/iter.mjs <url> <outdir>
// env:   TM=aces|agx|neutral   tone-mapping curve (adds ?tm=)
//        PLAN=full|tm|glass    full = every viewport (default); tm = desktop dusk/night/day set for the A/B; glass = close-up glass checks
//        SWIFT=1               software GL instead of Metal
// Captures always run with ?capture=1 so adaptive resolution can never upscale a screenshot, and print
// the build hash they captured so a stale build cannot be mistaken for a fresh one.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [,, baseUrl='http://127.0.0.1:4173/', out='shots/iter'] = process.argv;
mkdirSync(out, { recursive: true });
const u = new URL(baseUrl);
u.searchParams.set('capture', '1');
if (process.env.TM) u.searchParams.set('tm', process.env.TM);
const url = u.toString();
const gpu = process.env.SWIFT ? ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] : ['--use-angle=metal'];
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: [...gpu, '--ignore-gpu-blocklist'] });
const logs = [];
// shot = [name, timeOfDay, scrollProgress, zoomPresses?]  (zoomPresses = '+' key presses on the canvas)
const full = [
  { vp: 'desk', w: 1440, h: 900, mobile: false, shots: [['day_hero',0,0],['day_mid',0,0.3],['day_close',0,0.42],['day_aerial',0,1],['golden_hero',1,0],['dusk_hero',2,0],['dusk_mid',2,0.3],['night_hero',3,0],['night_mid',3,0.3],
    ['glass_close',0,0.42,14],['glass_grazing',0,0.3,10],['night_glass_close',3,0.42,14]] },
  { vp: 'tab', w: 820, h: 1180, mobile: false, shots: [['day_hero',0,0],['dusk_hero',2,0],['night_hero',3,0]] },
  { vp: 'phone', w: 390, h: 844, mobile: true, shots: [['day_hero',0,0],['dusk_hero',2,0],['night_hero',3,0]] },
];
const tm = [
  { vp: 'desk', w: 1440, h: 900, mobile: false, shots: [['day_hero',0,0],['dusk_hero',2,0],['night_hero',3,0],['night_mid',3,0.3]] },
];
const glass = [
  { vp: 'desk', w: 1440, h: 900, mobile: false, shots: [['glass_close',0,0.42,14],['glass_grazing',0,0.3,10],['night_hero',3,0],['night_glass_close',3,0.42,14]] },
];
const plan = process.env.PLAN === 'tm' ? tm : process.env.PLAN === 'glass' ? glass : full;
for (const v of plan) {
  const ctx = await b.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.mobile ? 2 : 1, hasTouch: v.mobile, isMobile: v.mobile });
  const p = await ctx.newPage();
  p.on('console', m => { if (['error'].includes(m.type())) logs.push(v.vp+' '+m.text()); });
  p.on('pageerror', e => logs.push(v.vp+' pageerror: '+e.message));
  p.on('requestfailed', r => logs.push(v.vp+' reqfail: '+r.url()));
  await p.goto(url);
  await p.waitForFunction(() => window.__curv && (window.__curv.contextReady || window.__curv.failed), null, { timeout: 180000 });
  await p.waitForTimeout(3500);
  const hash = await p.evaluate(() => [...document.scripts].map(s => s.src.split('/').pop()).filter(Boolean).join(','));
  console.log(v.vp, 'build', hash, 'tm', await p.evaluate(() => __curv.tm), 'capture', await p.evaluate(() => __curv.capture));
  let curT = -1;
  for (const [name, t, pr, zoom = 0] of v.shots) {
    if (t !== curT) { await p.click(`#tod button[data-t="${t}"]`); await p.waitForTimeout(6500); curT = t; }
    // reset any earlier zoom so shots do not depend on order
    await p.evaluate(() => document.getElementById('reset')?.click());
    await p.waitForTimeout(1500);
    await p.evaluate(pr => { scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * pr); }, pr);
    await p.waitForTimeout(4500);
    if (zoom) {
      await p.locator('#gl').focus();
      for (let i = 0; i < zoom; i++) await p.keyboard.press('+');
      await p.waitForTimeout(3000);
    }
    await p.screenshot({ path: `${out}/${v.vp}_${name}.png` });
  }
  console.log(v.vp, JSON.stringify(await p.evaluate(() => ({ calls: __curv.drawCalls, tris: __curv.triangles, fps: __curv.fps, dpr: __curv.dpr, stats: __curv.contextStats }))));
  await ctx.close();
}
console.log(logs.length ? logs.join('\n') : 'no console errors / failed requests');
await b.close();
