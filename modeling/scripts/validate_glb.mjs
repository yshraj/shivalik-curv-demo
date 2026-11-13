// Usage: node modeling/scripts/validate_glb.mjs <file.glb>
// Runs Khronos glTF-Validator and prints size/triangle/material stats. Exit 1 on validation errors.
import fs from 'node:fs';
import validator from 'gltf-validator';
const f = process.argv[2];
if (!f) { console.error('usage: validate_glb.mjs <file.glb>'); process.exit(2); }
const data = new Uint8Array(fs.readFileSync(f));
const r = await validator.validateBytes(data, { uri: f, maxIssues: 200 });
const i = r.issues;
console.log(`file: ${f}  size: ${(data.length/1048576).toFixed(2)} MB`);
console.log(`errors:${i.numErrors} warnings:${i.numWarnings} infos:${i.numInfos} hints:${i.numHints}`);
const info = r.info || {};
console.log(`drawCalls:${info.drawCallCount} verts:${info.totalVertexCount} tris:${info.totalTriangleCount} materials:${info.materialCount} animations:${info.animationCount}`);
for (const m of i.messages.filter(m => m.severity <= 1).slice(0, 25)) console.log(` [${['ERR','WARN'][m.severity]}] ${m.code} ${m.pointer} - ${m.message}`);
process.exit(i.numErrors ? 1 : 0);
