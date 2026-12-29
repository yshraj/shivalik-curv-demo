// Normal correspondence diagnostic for UV0 work.
// node modeling/scripts/uv0_normal_diag.mjs <reference.glb> <candidate.glb> [--json out.json]
//
// Matches each reference corner to a candidate corner by the same position (1 mm grid) and the same
// lightmap UV (TEXCOORD_1, 1e-5 grid), then reports the angle between the two normals. Matching by
// corner key, not by vertex index, because UV seams duplicate vertices. A reference corner with no
// candidate match counts as "unmatched". Read-only: neither input is written.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const args = process.argv.slice(2);
const tolerant = args.includes('--tolerant');
const jsonAt = args.indexOf('--json');
const jsonOut = jsonAt >= 0 ? args[jsonAt + 1] : null;
const files = args.filter((a, i) => a !== '--json' && a !== '--tolerant' && (jsonAt < 0 || i !== jsonAt + 1));
if (files.length < 2) {
  console.error('usage: uv0_normal_diag.mjs <reference.glb> <candidate.glb> [--json out.json]');
  process.exit(2);
}
const [refPath, candPath] = files;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
});

const q = (v, s) => Math.round(v * s);
const keyOf = (p, uv) => `${q(p[0], 1000)},${q(p[1], 1000)},${q(p[2], 1000)}|${q(uv[0], 100000)},${q(uv[1], 100000)}`;
const deg = (a, b) => {
  const d = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  return (Math.acos(d) * 180) / Math.PI;
};

/** Flatten every primitive into corner records: mesh, material, position, normal, uv1, triangle id. */
function corners(doc) {
  const out = [];
  let tri = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const nrm = prim.getAttribute('NORMAL');
      // the lightmap set is TEXCOORD_1 in shipped files; the uncompressed bake intermediate has it as TEXCOORD_0
      const uv1 = prim.getAttribute('TEXCOORD_1') ?? prim.getAttribute('TEXCOORD_0');
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const mat = prim.getMaterial()?.getName() ?? 'none';
      const p = [], nn = [], uv = [];
      for (let i = 0; i < n; i++) {
        const vi = idx ? idx.getScalar(i) : i;
        p.push(pos.getElement(vi, [0, 0, 0]));
        nn.push(nrm ? nrm.getElement(vi, [0, 0, 1]) : [0, 0, 1]);
        uv.push(uv1 ? uv1.getElement(vi, [0, 0]) : [0, 0]);
      }
      for (let i = 0; i < n; i++) {
        out.push({ mesh: mesh.getName(), mat, p: p[i], n: nn[i], uv: uv[i], tri: tri + Math.floor(i / 3) });
      }
      tri += Math.floor(n / 3);
    }
  }
  return out;
}

const ref = corners(await io.read(refPath));
const cand = corners(await io.read(candPath));


// ---- tolerant mode (--tolerant): for quantised outputs, e.g. after Draco. Triangles are matched by
// centroid (0.1 m hash) and corner position within 0.05 m and lightmap UV within 2e-3, so the 1 mm
// exact keys above do not apply. Draco may reorder faces, so the match is geometric, not by index.
function triangles(list) {
  const tris = [];
  for (let i = 0; i < list.length; i += 3) tris.push(list.slice(i, i + 3));
  return tris;
}
function tolerantDiag() {
  const POS_TOL = 0.05, UV_TOL = 2e-3, CELL = 0.1;
  const cellOf = (x) => Math.floor(x / CELL);
  const ck = (a, b, c) => `${a},${b},${c}`;
  const cTris = triangles(cand);
  const hash = new Map();
  for (const t of cTris) {
    const cen = [0, 1, 2].map((j) => (t[0].p[j] + t[1].p[j] + t[2].p[j]) / 3);
    const k = ck(cellOf(cen[0]), cellOf(cen[1]), cellOf(cen[2]));
    if (!hash.has(k)) hash.set(k, []);
    hash.get(k).push({ t, cen });
  }
  const near = (p, uv, cs) => {
    let best = null, bd = Infinity;
    for (const c of cs) {
      const dp = Math.hypot(p[0] - c.p[0], p[1] - c.p[1], p[2] - c.p[2]);
      if (dp > POS_TOL) continue;
      const du = Math.hypot(uv[0] - c.uv[0], uv[1] - c.uv[1]);
      if (du > UV_TOL) continue;
      if (dp + du < bd) { bd = dp + du; best = c; }
    }
    return best;
  };
  const per = {};
  const angles = [];
  let noTri = 0, badTri = 0, cornersOver1 = 0, cornersOver5 = 0, corners = 0, unmatchedCorners = 0;
  const rTris = triangles(ref);
  for (const t of rTris) {
    const cen = [0, 1, 2].map((j) => (t[0].p[j] + t[1].p[j] + t[2].p[j]) / 3);
    const cx = cellOf(cen[0]), cy = cellOf(cen[1]), cz = cellOf(cen[2]);
    const mesh = t[0].mesh;
    const s = (per[mesh] ??= { triangles: 0, noTriangleMatch: 0, badTriangles: 0, max: 0 });
    s.triangles++;
    let bestTri = null, bestScore = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const bucket = hash.get(ck(cx + dx, cy + dy, cz + dz));
      if (!bucket) continue;
      for (const cand_ of bucket) {
        if (cand_.t[0].mesh !== mesh) continue;
        const score = t.reduce((acc, rc) => {
          const cc = near(rc.p, rc.uv, cand_.t);
          return acc + (cc ? Math.hypot(rc.p[0] - cc.p[0], rc.p[1] - cc.p[1], rc.p[2] - cc.p[2]) : 1);
        }, 0);
        if (score < bestScore) { bestScore = score; bestTri = cand_.t; }
      }
    }
    if (!bestTri || bestScore >= 3) { noTri++; s.noTriangleMatch++; badTri++; continue; }
    let triBad = false;
    for (const rc of t) {
      corners++;
      const cc = near(rc.p, rc.uv, bestTri);
      if (!cc) { unmatchedCorners++; triBad = true; continue; }
      const d = deg(rc.n, cc.n);
      angles.push(d);
      s.max = Math.max(s.max, d);
      if (d > 1) { cornersOver1++; triBad = true; }
      if (d > 5) cornersOver5++;
    }
    if (triBad) { badTri++; s.badTriangles++; }
  }
  angles.sort((a, b) => a - b);
  const pct = (f) => (angles.length ? angles[Math.min(angles.length - 1, Math.floor(f * angles.length))] : NaN);
  return {
    mode: 'tolerant',
    referenceTriangles: rTris.length,
    candidateTriangles: cTris.length,
    trianglesWithoutMatch: noTri,
    trianglesWithCornerOver1degOrUnmatched: badTri,
    cornersCompared: corners,
    unmatchedCorners,
    angleDeg: { p50: pct(0.5), p99: pct(0.99), p999: pct(0.999), max: angles.at(-1) ?? NaN },
    cornersOver1deg: cornersOver1,
    cornersOver5deg: cornersOver5,
    perMesh: per,
  };
}

// Group by corner key on both sides, then pair normals one-to-one inside each group (greedy, nearest
// normal first). A corner counts as unmatched when its key has a different number of corners on each
// side, so a split or a missing duplicate cannot hide behind the other copy's normal.
const group = (list) => {
  const m = new Map();
  for (const c of list) {
    const k = keyOf(c.p, c.uv);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return m;
};
const refG = group(ref), candG = group(cand);
const stats = {};
const badTris = new Set();
const angles = [];
let unmatched = 0, sizeMismatchKeys = 0;
const mark = (mesh) => (stats[mesh] ??= { corners: 0, matched: 0, unmatched: 0, over1: 0, over5: 0, max: 0 });
for (const [k, R] of refG) {
  const C = candG.get(k) ?? [];
  if (C.length !== R.length) sizeMismatchKeys++;
  const used = new Array(C.length).fill(false);
  for (const r of R) {
    const s = mark(r.mesh);
    s.corners++;
    let bi = -1, bd = Infinity;
    for (let i = 0; i < C.length; i++) {
      if (used[i]) continue;
      const d = deg(r.n, C[i].n);
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi < 0) { unmatched++; s.unmatched++; badTris.add(`${r.mesh}#${r.tri}`); continue; }
    used[bi] = true;
    s.matched++;
    angles.push(bd);
    s.max = Math.max(s.max, bd);
    if (bd > 1) { s.over1++; badTris.add(`${r.mesh}#${r.tri}`); }
    if (bd > 5) s.over5++;
  }
}
// candidate corners with no reference partner (extra copies)
let extraCand = 0;
for (const [k, C] of candG) {
  const R = refG.get(k) ?? [];
  extraCand += Math.max(0, C.length - R.length);
}
angles.sort((a, b) => a - b);
const pct = (f) => (angles.length ? angles[Math.min(angles.length - 1, Math.floor(f * angles.length))] : NaN);
const summary = {
  reference: refPath,
  candidate: candPath,
  referenceCorners: ref.length,
  candidateCorners: cand.length,
  keysWithDifferentCornerCount: sizeMismatchKeys,
  unmatchedReferenceCorners: unmatched,
  extraCandidateCorners: extraCand,
  angleDeg: { p50: pct(0.5), p99: pct(0.99), p999: pct(0.999), max: angles.at(-1) ?? NaN },
  cornersOver1deg: angles.filter((a) => a > 1).length,
  cornersOver5deg: angles.filter((a) => a > 5).length,
  trianglesWithAnyCornerOver1degOrUnmatched: badTris.size,
  perMesh: stats,
};
if (tolerant) { const t = tolerantDiag(); console.log(JSON.stringify(t, null, 2)); if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(t, null, 2)); process.exit(0); }
console.log(JSON.stringify(summary, null, 2));
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(summary, null, 2));
