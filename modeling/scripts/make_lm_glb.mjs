// Finalise the V8 lightmap model.
// node make_lm_glb.mjs <blender_tmp.glb> <original curv.glb> <out curv_lm.glb> <atlas_a.rgb> <atlas_b.rgb> <outdir> <resA> <resB>
// - renames the single exported UV layer (TEXCOORD_0) to TEXCOORD_1, geometry untouched
// - Draco with >= 14-bit texcoords, checks triangle counts, per-material bounds and attribute set against the original
// - converts the low-detail RGB atlas (top row first) to curv_lm_b.webp; atlas A is only used for vertex_bake
// The original curv.glb is only read, never written. Run through modeling/scripts/bake.sh (`npm run bake`); packages come from the root package.json.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const [, , tmpGlb, origGlb, outGlb, rawA, rawB, outDir, resAs, resBs] = process.argv;
const resA = Number(resAs), resB = Number(resBs);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});

function summary(doc) {
  const out = {};
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = (prim.getMaterial()?.getName() ?? 'none').replace(/\.\d{3}$/, '');
      const idx = prim.getIndices();
      const tris = idx ? idx.getCount() / 3 : prim.getAttribute('POSITION').getCount() / 3;
      const pos = prim.getAttribute('POSITION');
      const mn = pos.getMin([]), mx = pos.getMax([]);
      const o = (out[mat] ??= { tris: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], attrs: new Set() });
      o.tris += tris;
      for (let i = 0; i < 3; i++) { o.min[i] = Math.min(o.min[i], mn[i]); o.max[i] = Math.max(o.max[i], mx[i]); }
      for (const s of prim.listSemantics()) o.attrs.add(s);
    }
  }
  return out;
}

const orig = await io.read(origGlb);
const origSum = summary(orig);

const doc = await io.read(tmpGlb);
// Blender appends .001 when a name is taken (the imported CURV_* materials are still in the file). Restore the name.
for (const mat of doc.getRoot().listMaterials()) {
  const n = mat.getName();
  if (/^CURV_.+\.\d{3}$/.test(n)) mat.setName(n.replace(/\.\d{3}$/, ''));
}
// rename the lightmap UV set, drop any leftover TEXCOORD_0 that is not used by a material
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const t0 = prim.getAttribute('TEXCOORD_0');
    if (t0) {
      prim.setAttribute('TEXCOORD_1', t0);
      prim.setAttribute('TEXCOORD_0', null);
    }
  }
}
// no dedup()/prune(): dedup merges the identical default materials, and prune() drops TEXCOORD_1 (no texture uses it)
await doc.transform(draco({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14, quantizeGeneric: 10 }));
await io.write(outGlb, doc);

// verify the written file against the original
const back = await io.read(outGlb);
const newSum = summary(back);
let ok = true;
const rows = [];
for (const k of Object.keys(origSum)) {
  const a = origSum[k], b = newSum[k];
  if (!b) { ok = false; rows.push(`MISSING ${k}`); continue; }
  const dtris = b.tris - a.tris;
  const dbounds = Math.max(...[0, 1, 2].map((i) => Math.max(Math.abs(a.min[i] - b.min[i]), Math.abs(a.max[i] - b.max[i]))));
  const hasLm = b.attrs.has('TEXCOORD_1');
  const vtx = k === 'CURV_Frame_White';
  if (dtris !== 0 || dbounds > 0.02 || !hasLm || (vtx && !b.attrs.has('_BAKE'))) ok = false;
  rows.push(`${k}: tris ${a.tris}->${b.tris} bounds dev ${dbounds.toFixed(4)} m TEXCOORD_1 ${hasLm}${b.attrs.has('_BAKE') ? ' _BAKE' : ''}`);
}
for (const k of Object.keys(newSum)) if (!origSum[k]) { ok = false; rows.push(`EXTRA ${k}`); }
console.log(rows.join('\n'));
console.log(ok ? 'GEOMETRY CHECK PASS' : 'GEOMETRY CHECK FAIL');
const size = fs.statSync(outGlb).size;
console.log(`curv_lm.glb ${size} bytes`);
if (!ok) process.exit(1);

// atlases: raw top-first RGB -> WebP
fs.mkdirSync(outDir, { recursive: true });
for (const [raw, res, name] of [[rawB, resB, 'curv_lm_b.webp']]) {
  const dst = path.join(outDir, name);
  await sharp(fs.readFileSync(raw), { raw: { width: res, height: res, channels: 3 } })
    .webp({ quality: 90, smartSubsample: false, effort: 6 })
    .toFile(dst);
  console.log(`${dst} ${fs.statSync(dst).size} bytes`);
}
