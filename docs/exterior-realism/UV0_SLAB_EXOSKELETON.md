# UV0 for slab and exoskeleton, and lightmap reproducibility

Written for: engineers who will regenerate `curv_lm.glb` or touch the bake pipeline.

## Status

- UV0 added in the pipeline, validated: glTF-Validator 0 errors, 0 warnings.
- Normal correspondence: 0 unmatched corners, max deviation 0.042 degrees on 153,456 corners.
- Production files are NOT replaced. The candidate needs one decision: its lightmap atlas differs from the shipped `curv_lm_b.webp` (mean 4.1 levels, 12 % of pixels off by more than 8 levels). See "Decision needed".
- Concrete textures are not integrated (they need the validated UV0). See `CONCRETE_TEXTURE_INTEGRATION.md`.

## Root cause of the earlier "normal mismatch"

Report 04 said Blender re-derives normals at new UV seams (92 of 17,268 slab triangles, 753 of 25,332 frame triangles). That measurement compared vertex index by index, which breaks when a seam duplicates vertices.

`modeling/scripts/uv0_normal_diag.mjs` matches corners by content instead:

- Exact mode: corner key = position (1 mm grid) + lightmap UV (1e-5). Pairs normals one-to-one within each key.
- Tolerant mode (`--tolerant`): triangles matched by centroid, corners within 5 cm position and 2e-3 UV. Needed after Draco quantisation.

Results (scratch inputs, same bake):

| Stage | Compared | Result |
|---|---|---|
| Bake intermediate → Blender UV0 export (uncompressed) | exact | 0 unmatched, max 0.040° |
| UV0 export → Draco (14/10/14) | tolerant | 0 unmatched, max 0.050° |

So the surface normals did not change at any stage. The earlier 92/753 figure was an indexing artefact and is withdrawn. Pre-change Draco decode was also failing in this tool because the decoder was not registered; now fixed.

Also noted: `gltf-transform` read of Draco needs `registerDependencies({'draco3d.decoder': ...})`. Without it the read throws `DT_FLOAT32` undefined. This was the earlier "decoder module undefined" failure.

## Fix and export path (pipeline, no hand-patching)

1. `modeling/scripts/bake_lightmaps.py`
   - Exports the lightmap-only intermediate (reference) to `--tmp-glb`.
   - `add_uv0(objs)`: UV0 first, planar per face (dominant normal axis, world metres / tile). `UV0_TILE` per material: slab 4 m, core 4 m, frame 1.5 m, dark metal 1 m, glass 3 m, paving 2 m, accent 2 m, roof 4 m, sculpture 2 m. Lightmap copied unchanged as the second layer.
   - Exports `--uv0-glb`.
   - CPU, `threads` fixed to 14, seed 0, animated seed off, adaptive sampling off. CPU is now the default device.
2. `modeling/scripts/make_lm_glb.mjs`
   - No longer renames TEXCOORD_0 to TEXCOORD_1. Requires both sets on every primitive.
   - Draco texcoord quantisation 16 bits (was 14). UV0 spans tens of tiles, so 14 bits would step about 1 cm.
3. `modeling/scripts/bake.sh` runs the bake, the GLB writer, and the tolerant normal check.

Positions, triangle counts, and object/material names are unchanged. The geometry check still passes (`GEOMETRY CHECK PASS`).

## UV0/UV1 validation

- TEXCOORD_0 present on all primitives (UV0). TEXCOORD_1 present on all primitives (lightmap).
- Triangle count per mesh unchanged (51,152 total).
- Bounds within 0.02 m of the original.
- `_BAKE` on `CURV_Frame_White` unchanged.
- glTF-Validator (`node modeling/scripts/validate_glb.mjs`): 0 errors, 0 warnings, 28 infos, 9 draw calls, 80,142 verts, 51,152 tris.

Note: the shipped `curv_lm.glb` (399 KB) fails the validator with 9 errors. The candidate is 557 KB (UV0 added, 16-bit texcoords).

## Lightmap reproducibility

Two full bakes with the repo pipeline, same inputs, CPU, fixed threads, seed 0, adaptive off:

- `curv_lm.glb`: md5 `c4376ca1833f92dfb788c27e8a13c026` in both runs.
- `curv_lm_b.webp`: md5 `bd9b11204351c0b6fbc1841559e9ba18` in both runs.

Bit-identical. The WebP hash matches the CPU-fixed run in report 04, so the flags behave the same in the repo script.

Limits:

- Only tested 14 threads, seed 0, adaptive off. Other thread counts and adaptive on are untested.
- Metal GPU is not deterministic (report 04). Do not use it for the reference bake.
- The shipped `curv_lm_b.webp` is NOT reproduced by this pipeline. Mean difference 4.1 levels (candidate vs shipped). Cause of the shipped atlas is still unknown.

## Decision needed

Two options. I did not pick one for the user.

1. **Ship the candidate.** Gives valid UV0, reproducible lightmap, and documented source. Cost: a new atlas. The lighting change is indirect only (AO, sky visibility, ground bounce), so 4 mean levels is probably small, but I have not checked it visually on screen.
2. **Keep the shipped atlas.** Would need a transplant of the shipped TEXCOORD_1 values onto the UV0 mesh. Not done: the vertex splits differ between UV0 and UV1 seams, so a per-vertex transplant can't always be represented without splitting vertices.

Candidate files are in the scratchpad (`uv0_pipeline/run1/`), not in `web/public/models/`.

## Not done

- Visual before/after of the new atlas on screen (needs the candidate served from the dev server).
- Three.js load test of the candidate GLB.
- Stretch metric per face (only planar projection checked by eye, not measured).
- Mobile copy of `curv_lm.glb` (unchanged, still the shipped one).
