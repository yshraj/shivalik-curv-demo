import { chromium } from '@playwright/test';
const [,, url='http://127.0.0.1:5173/', out='shots/s', w='1440', h='900', ...rest] = process.argv;
const tods = (rest[0] ?? '0').split(',').map(Number);
const progs = (rest[1] ?? '0').split(',').map(Number);
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
p.on('console', m => { if (['error','warning'].includes(m.type())) logs.push(m.type()+': '+m.text()); });
p.on('pageerror', e => logs.push('pageerror: '+e.message));
p.on('requestfailed', r => logs.push('reqfail: '+r.url()));
await p.goto(url);
await p.waitForFunction(() => window.__curv && (window.__curv.contextReady || window.__curv.failed), null, { timeout: 120000 });
await p.waitForTimeout(2500);
for (const t of tods) {
  await p.click(`#tod button[data-t="${t}"]`);
  await p.waitForTimeout(5500);
  for (const pr of progs) {
    await p.evaluate(pr => { const m = document.documentElement.scrollHeight - innerHeight; scrollTo(0, m * pr); }, pr);
    await p.waitForTimeout(3500);
    await p.screenshot({ path: `${out}_t${t}_p${Math.round(pr*100)}.png` });
  }
}
console.log(JSON.stringify(await p.evaluate(() => window.__curv)), '\n', logs.join('\n'));
await b.close();
