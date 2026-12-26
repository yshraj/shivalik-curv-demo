// usage: node tests/audit/pair.mjs <out.png> <label1:file1> <label2:file2> ... (2 per row, 900px wide each)
import { chromium } from '@playwright/test'; import { writeFileSync } from 'node:fs';
const [, , out, ...items] = process.argv;
const html = '<body style="margin:0;background:#111;color:#fff;font:13px sans-serif;display:flex;flex-wrap:wrap;width:1800px">' + items.map((i) => { const [l, f] = [i.slice(0, i.indexOf(':')), i.slice(i.indexOf(':') + 1)]; return `<div style="width:900px">${l}<img width=900 src="file://${f}"></div>`; }).join('');
writeFileSync('/tmp/pair.html', html);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1800, height: 40 + Math.ceil(items.length / 2) * 575 } });
await p.goto('file:///tmp/pair.html'); await p.waitForTimeout(600); await p.screenshot({ path: out, fullPage: true }); await b.close();
