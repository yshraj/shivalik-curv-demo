// Pixel difference between two capture folders (same file names), decoded in a headless page.
// usage: node tests/audit/v6_compare.mjs <dirA> <dirB> [maxMean=1.5] [maxP99=12]
// A pixel's difference is its largest channel difference, on the 0-255 scale.
import { chromium } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

const [, , a, b, maxMean = '1.5', maxP99 = '12'] = process.argv;
const names = readdirSync(a).filter((n) => n.endsWith('.png')).sort();
const browser = await chromium.launch();
const page = await browser.newPage();
let failed = 0, worstMean = 0, worstP99 = 0;
for (const n of names) {
  const urls = [a, b].map((d) => `data:image/png;base64,${readFileSync(`${d}/${n}`).toString('base64')}`);
  const r = await page.evaluate(async (urls) => {
    const [x, y] = await Promise.all(urls.map(async (u) => {
      const img = new Image();
      img.src = u;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
      c.drawImage(img, 0, 0);
      return c.getImageData(0, 0, img.width, img.height);
    }));
    if (x.width !== y.width || x.height !== y.height) return null;
    const hist = new Array(256).fill(0);
    let sum = 0;
    for (let i = 0; i < x.data.length; i += 4) {
      const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]));
      hist[d]++;
      sum += d;
    }
    const px = x.data.length / 4;
    let acc = 0, p99 = 0;
    for (; p99 < 255; p99++) { acc += hist[p99]; if (acc >= px * 0.99) break; }
    return { mean: sum / px, p99 };
  }, urls);
  const ok = !!r && r.mean <= +maxMean && r.p99 <= +maxP99;
  if (!ok) failed++;
  if (r) { worstMean = Math.max(worstMean, r.mean); worstP99 = Math.max(worstP99, r.p99); }
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${r ? `mean ${r.mean.toFixed(3)} p99 ${r.p99}` : 'size differs'}`);
}
await browser.close();
console.log(`${names.length - failed}/${names.length} within mean ${maxMean}, p99 ${maxP99}; worst mean ${worstMean.toFixed(3)}, worst p99 ${worstP99}`);
process.exit(failed ? 1 : 0);
