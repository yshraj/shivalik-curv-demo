/** Lists cars that did not move between t=T and t=T+30 s, with the reason each is held. Env: T, MOBILE. */
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext(process.env.MOBILE ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' } : { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })).newPage();
await page.goto(`http://127.0.0.1:4174/walkthrough.html?capture=1&debug=1`);
await page.waitForFunction(() => window.__curv?.contextReady, null, { timeout: 300000 });
await page.evaluate((t) => window.__curvDebug.stepTraffic(t), +(process.env.T ?? 150));
const a = await page.evaluate(() => window.__curvDebug.cars());
await page.evaluate(() => window.__curvDebug.stepTraffic(30));
const b = await page.evaluate(() => window.__curvDebug.cars());
const stuck = b.map((c, i) => ({ i, ...c, d: Math.hypot(c.x - a[i].x, c.z - a[i].z) })).filter((c) => c.d < 0.5);
for (const c of stuck) console.log(JSON.stringify(c, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v));
await browser.close();
