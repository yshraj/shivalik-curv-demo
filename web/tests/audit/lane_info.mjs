/** Prints lane geometry and links for the given lane ids: node tests/audit/lane_info.mjs 12 13 */
import { chromium } from 'playwright';
const ids = process.argv.slice(2).map(Number);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: 'reduce' })).newPage();
await page.goto(`http://127.0.0.1:4174/walkthrough.html?capture=1&debug=1`);
await page.waitForFunction(() => window.__curv?.contextReady, null, { timeout: 300000 });
for (const id of ids) console.log(JSON.stringify(await page.evaluate((i) => window.__curvDebug.context.laneInfo(i), id)));
await browser.close();
