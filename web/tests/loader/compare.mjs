// Median comparison table from measure.mjs outputs. Usage: node tests/loader/compare.mjs <dir> <suffix>   e.g. final gpu-desktop
import fs from 'node:fs';
const [dir, suf] = process.argv.slice(2);
const load = (n) => JSON.parse(fs.readFileSync(`${dir}/${n}-${suf}.json`, 'utf8')).runs;
const B = 'before';
const med = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const tbt = (r) => r.long.reduce((s, l) => s + Math.max(0, l.d - 50), 0);
const rows = {
  'first paint (ms)': (r) => r.paints['first-paint'],
  'first animation frame (ms)': (r) => r.firstRaf,
  'longest main-thread task (ms)': (r) => Math.max(0, ...r.long.map((l) => l.d)),
  'long tasks > 50 ms (count)': (r) => r.long.length,
  'total blocking time (ms)': tbt,
  'veil lifted (ms)': (r) => r.gone,
  'distinct counter values shown': (r) => new Set(r.samples.map((s) => s.num)).size,
};
const out = [];
for (const [name, fn] of Object.entries(rows)) out.push(`| ${name} | ${med(load(B).map(fn)).toFixed(0)} | ${med(load('after').map(fn)).toFixed(0)} |`);
console.log('| metric (median) | before | after |\n|---|---|---|\n' + out.join('\n'));
