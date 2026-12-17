// Prints a timeline for each run of a measure.mjs output file.
import fs from 'node:fs';
const f = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
f.runs.forEach((r, i) => {
  console.log(`--- run ${i} (${f.label}/${f.profile})`);
  const rows = Object.entries(r.marks).sort((a, b) => a[1] - b[1]);
  let prev = 0;
  for (const [k, v] of rows) { console.log(`  ${String(v.toFixed(0)).padStart(6)}  +${String((v - prev).toFixed(0)).padStart(5)}  ${k}`); prev = v; }
  console.log('  measures', JSON.stringify(r.measures));
  console.log('  glb/draco', r.res.filter((e) => /glb|draco|context/.test(e.n)).map((e) => `${e.n} ${e.start.toFixed(0)}-${e.end.toFixed(0)}`).join(' | '));
  console.log('  longtasks', r.long.map((l) => `${l.s.toFixed(0)}+${l.d.toFixed(0)}`).join(' '));
  console.log('  samples', r.samples.length, 'first', JSON.stringify(r.samples[0]), 'last', JSON.stringify(r.samples.at(-1)));
});
