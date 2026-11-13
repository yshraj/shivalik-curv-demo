// node make_web_glb.mjs in.glb out.glb  -- strips below-grade basements, joins by material, Draco. No ground plane (already separate).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, join, weld, draco, flatten } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
const [,, inp, outp] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.encoder': await draco3d.createEncoderModule(), 'draco3d.decoder': await draco3d.createDecoderModule() });
const doc = await io.read(inp);
let n = 0;
for (const node of doc.getRoot().listNodes()) if (/^CURV_(Basement|Podium_Pad)/.test(node.getName())) { node.dispose(); n++; }
await doc.transform(flatten(), dedup(), prune(), join({ keepNamed: false }), draco());
await io.write(outp, doc);
console.log('removed nodes', n);
