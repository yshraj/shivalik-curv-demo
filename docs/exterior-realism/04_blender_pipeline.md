# 04. Blender pipeline investigation (exterior realism)

Scope: investigation only. No tracked file, no `modeling/exports`, `modeling/params`, `web/public`, `mobile/public` file, no git state change, no commit. All scratch output is under `/private/tmp/claude-502/s/054840307927/scratchpad/blender-investigation/` (abbreviated `S` below). Tooling run on Apple M4 Pro, 14 CPU threads, 24 GiB RAM, Metal GPU (20 cores), Blender 5.2.2 LTS.

> Update 2026-12-31: the shipped model is now v4 (`shivalik_curv_v4_web.glb`, `curv_params.json`). Rebuild with
> `build_scene.py --iter 5`, then `make_web_glb.mjs`, copy to `web/public/models/curv.glb`, `npm run bake`.
> Hashes and counts below describe v3. `mobile/public/models/` was not updated to v4.

## 1. End-to-end pipeline (what actually produces what)

```
modeling/params/curv_params.json            (source of truth, read by gen_geometry.py)
  -> build_scene.py --iter 5 --glb X.glb     [headless, reproducible]
       gen_geometry.py + materials.py + lighting.py (not exported) + cameras.py
  -> modeling/exports/shivalik_curv_v3.glb    (raw, 146 nodes, 53,304 tris, no UVs)
  -> make_web_glb.mjs v3.glb web.glb          [reproducible; removes 137 basement/podium-pad nodes, joins by material, Draco]
  -> modeling/exports/shivalik_curv_v3_web.glb == web/public/models/curv.glb   (9 meshes, 51,152 tris, no UVs)
  -> bake.sh (npm run bake)                   [reads curv.glb only]
       bake_lightmaps.py: import curv.glb -> smart_project -> pack 2 atlases -> Cycles AO/SKY/GROUND bakes
         -> writes atlas_a_2048.rgb, atlas_b_1024.rgb, curv_lm_tmp.glb (uncompressed, UV layer 'Lightmap')
       make_lm_glb.mjs: rename UV to TEXCOORD_1, Draco, geometry check; sharp -> curv_lm_b.webp
  -> web/public/models/curv_lm.glb + curv_lm_b.webp   (copied to mobile/public/models by hand; gitignored there)
```

Reproducibility:
- **Headless and verified:** params -> `shivalik_curv_v3.glb` is byte-identical (md5 `deb9c684…`) to the tracked `modeling/exports/shivalik_curv_v3.glb`. v3 -> `curv.glb` via `make_web_glb.mjs` is byte-identical (md5 `a88bbc17…`) to `web/public/models/curv.glb`. The geometry chain is fully deterministic.
- **Headless, not reproducible bit-for-bit:** the lightmap chain (see section 2).
- **Manual:** copying `web/public/models/curv_lm*` into `mobile/public/models/` (not in any script); the build step writes `--glb` only when given that flag; `bake.sh` writes straight into `web/public/models` by default. `gen_geometry.py` creates no UVs (`grep` finds no `uv_layers` / UV code).
- `npm run bake -- <dir>` writes to `<dir>` for comparison (documented in `bake.sh`).

Scripts run in scratch:
- `S/build/curv_rebuild.blend`, `S/build/curv_rebuild.glb` (raw), `S/build/curv_web_rebuild.glb` (web).

## 2. Lightmap determinism and the atlas variation

### 2.1 Runs (all Cycles, all from the shipped `curv.glb`)

| Run | Device / settings | Result |
|---|---|---|
| default A | GPU (Metal), script defaults (seed 0, adaptive ON, threads AUTO) | 122 s total |
| default B | same | atlas A differs from A: 0.58% px, max 14 levels; atlas B: 1.88% px, max 48, mean 0.012 |
| GPU fixed 1, 2 | patched copy (`S/bake_det.py`): threads FIXED 14, seed 0, animated seed OFF, adaptive OFF | atlas B: 0.33% px differ, max 87; atlas A: 0.04% px, max 3; GLB not identical |
| CPU fixed 1, 2 | same patch, `--device CPU` | **bit-identical**: atlas A, atlas B, `curv_lm_b.webp` (md5 `bd9b1120…`), `curv_lm.glb` (md5 `d8d3f750…`); 175 s each |

Other observations: the vertex-bake lit-face count (`_BAKE` attribute on frame members) is 22,486 / 22,485 on the default GPU runs, and 22,501 on every CPU-fixed run (threshold `val[1]+val[2] < 0.08` makes it sensitive to tiny atlas changes).

### 2.2 Cause (what the data supports)

- **Metal GPU is non-deterministic even with the seed fixed.** Two identical GPU runs differ. This is not the seed: `use_animated_seed` is already False and `seed` is 0 by default. The likely source is GPU scheduling/float accumulation order in the Metal kernels. I did not isolate it further.
- **Adaptive sampling changes the image, not only the noise:** default (adaptive on) vs GPU-fixed (adaptive off) differ by mean 2.1 levels, max 202. Adaptive sampling is ON by default and the bake does not set it.
- **CPU + fixed threads + fixed seed + adaptive OFF is deterministic** (2/2 runs bit-identical, including the WebP and GLB). I did not test adaptive ON on CPU, nor different thread counts, so those are unproven.
- **The shipped `curv_lm_b.webp` is not reproduced by any setting tried.** Raw atlas B (CPU-fixed) vs the shipped WebP: mean 4.7 levels, 76% of pixels off by >2. Against my own WebP the raw atlas differs by only 2.0 mean (codec loss). At 16 px block scale, shipped-vs-raw is 2.9 levels vs 0.45 for my WebP, so the shipped atlas carries a real low-frequency content difference (not codec noise). The shipped WebP is 98,400 B vs 96,636 B for ours. The bake script and `make_lm_glb.mjs` are unchanged in content since `bda02c0` (the only later changes are comments and the `package.json` `bake` script). The most likely cause is a different Blender build or denoiser/sample setting when the atlas was made. I could not confirm which. **Do not assume the shipped atlas can be regenerated.**

### 2.3 Verdict and flags for a production pipeline

Deterministic enough only in CPU mode. Add these lines after `sc.cycles.use_denoising = True` in `bake_lightmaps.py` (tracked file, not edited by me) and pass `--device CPU`:

```python
sc.render.threads_mode = 'FIXED'
sc.render.threads = 14          # pin the count; the thread count was not tested for other values
sc.cycles.seed = 0
sc.cycles.use_animated_seed = False
sc.cycles.use_adaptive_sampling = False   # adaptive ON was not tested for determinism
```

Cost: CPU-fixed bake 175 s vs 122 s for GPU-default. Also re-bake the shipped atlas once with these flags and treat that output as the new reference; the current committed atlas cannot be reproduced.

### 2.4 Artefacts

- `S/bakeA/`, `S/bakeB/` (default runs), `S/det/gpu_fixed_{1,2}/`, `S/det/cpu_fixed_{1,2}/` (atlases, WebP, GLB, tmp GLB), `S/cmp_atlas.py`.

## 3. UV state and a UV0 prototype

### 3.1 Current UVs

- **Tracked `curv.glb` (9 meshes, one per material):** no TEXCOORD sets at all (confirmed with gltf-transform and the raw JSON).
- **`curv_lm.glb` (production lightmap model):** only **TEXCOORD_1**, from `bake_lightmaps.py` (`smart_project`, `angle_limit` 66°, `island_margin` 0; per-object UV area scaled to world area × weight; `pack_islands` with 12 px gap into 2048 px atlas A (frame members, refuge band, shaft, roof parapet) and 1024 px atlas B (slab, core, podium, sculpture)). Weights: shaft 0.01, refuge 0.02, slab interior 0.35, core 0.6, roof parapet 0.3, ramp 0.8; others 1.0. UV scale factors: floor 255.9, shaft 16.9, core 105.4, frame 409.0, refuge 21.2, ramp 27.0, roof parapet 47.9, portal 8.0, sculpture 5.9.
- **Validation defect:** `curv_lm.glb` **fails glTF-Validator with 9 errors**: `MESH_PRIMITIVE_INDEXED_SEMANTIC_CONTINUITY`, one per mesh ("TEXCOORD must start with 0 and be continuous"). The tracked `curv.glb` validates with 0 errors. The runtime reads `uv1` explicitly (`web/src/bake.ts`), so it works, but it is not spec-valid. Fix: add a valid TEXCOORD_0 (the UV0 prototype below validates with 0 errors).

### 3.2 Per-mesh proposal

Rule used: real textures need per-face, rectangular UVs. Vertex-shared planar UVs stretch on thin members and at corners. Geometry is never changed.

| Mesh (material) | Tris | Recommendation |
|---|---|---|
| CURV_Frame_Members_000 (`CURV_Frame_White`) | 25,332 | **(b)** Keep procedural world-space triplanar in Three.js for paint/concrete micro-variation. Thin members (narrow sections) do not suit a shared UV. Only add UV0 per-face rectangular if a normal map is needed. |
| CURV_Atrium_Floor (`CURV_Slab`) | 17,268 | **(a)** planar UV0 (plan projection, ~4 m tile) for slab/floor texture. Mostly hidden, low priority. |
| CURV_Atrium_Shaft (`CURV_Glass`) | 5,884 | **(b)** keep glazing shader (`glazing.ts`); tiled UV would reintroduce the striping problem. |
| CURV_Frame_RefugeBand_020 (`CURV_Frame_DarkMetal`) | 1,756 | **(a)** per-face box UV, ~1 m tile (louvre band is planar-stacked, box UV works). |
| CURV_Roof_Parapet (`CURV_Roof`) | 752 | **(a)** planar UV0, ~4 m. |
| CURV_Podium_Ramp (`CURV_Paving`) | 12 | **(a)** planar UV0, ~2 m (flat surface, paving texture). |
| CURV_Podium_Portal (`CURV_Accent_Warm`) | 36 | **(a)** trivial box UV. |
| CURV_Core_N (`CURV_Core`) | 16 | **(a)** trivial box UV, ~4 m. |
| CURV_Sculpture (`CURV_Sculpture`) | 96 | **(a)** box UV, ~2 m. |

### 3.3 Prototype (scratch, reproducible)

- Script: `S/uv0/add_uv0_blender.py` (`Blender -b --factory-startup --python add_uv0_blender.py -- <in.glb> <out.glb>`). It creates `UV0` first (per-face dominant-axis planar projection in world metres / tile size), then recreates the lightmap layer second, so Blender's exporter writes UV0 as TEXCOORD_0 and the lightmap as TEXCOORD_1.
- Input used: `S/bakeA/curv_lm_tmp.glb` (uncompressed bake intermediate, which still has the lightmap layer). Output: `S/uv0/curv_uv0_from_tmp.glb`.
- Results:
  - Triangle counts identical per mesh (17,268; 5,884; 16; 25,332; 1,756; 36; 12; 752; 96 = **51,152**).
  - **Positions identical** to the bake intermediate on every triangle (rounded to 1 mm).
  - TEXCOORD_1 values: 100% of values match the bake's lightmap atlas coordinates.
  - Both **TEXCOORD_0 and TEXCOORD_1 present** in the export; glTF-Validator **0 errors, 18 infos**.
  - Vertices 79,914 → 80,384 (+470, +0.6%) from UV seams splitting vertices. This is inherent to any per-face UV.
  - **Normals** differ on a small fraction of triangles (e.g. 92/17,268 floor, 753/25,332 frame) because Blender re-derives split normals at the new seams. Not fixed here. Needs custom normals or a smoothing-group check before production.
- Exporter options used: `export_format GLB`, `export_yup True`, `export_apply True`, `export_texcoords True`, `export_normals True`, `export_materials EXPORT`, `export_draco_mesh_compression_enable False`. These preserve both UV sets in the order the UV layers were created.
- Verification scripts: `S/uv0/diag.mjs`, `S/uv0/verify_uv0_tol.mjs`, `S/uv0/uvorder.mjs`.

### 3.4 Pitfalls observed (important for the next agent)

1. **Blender's glTF import drops a TEXCOORD_1 that has no TEXCOORD_0.** Importing `curv_lm.glb` gives zero UV layers. Use the uncompressed bake intermediate instead, or write UV0 first.
2. **gltf-transform decode → uncompressed write of `curv_lm.glb` breaks per-vertex association.** In my test the plain round trip keeps triangle positions, but normals and TEXCOORD_1 no longer match per triangle on 8 of 9 meshes, and the vertex count drops (e.g. floor 26,090 → 25,552). The raw Draco decode and gltf-transform's read agree exactly. The Draco-encoded write of the same prototype passed. So the fault is in the uncompressed write path, and I did not find the root cause. **Do not re-save `curv_lm.glb` uncompressed with gltf-transform.**
3. `make_lm_glb.mjs` checks triangle counts and bounds only (0.02 m), not attributes or per-vertex association. It would not catch pitfall 2.
4. The Draco bitstreams are internally consistent: decoded point count equals the accessor count (`S/uv0/draco_numpoints.mjs`).

## 4. Cycles benchmark feasibility

- Hardware: Apple M4 Pro, 14 threads, 24 GiB. Cycles devices: CPU and METAL (Apple M4 Pro GPU, 20 cores), both available (`npm run env:check`). Blender 5.2.2 LTS.
- Benchmark: `S/bench_render.py` imports the shipped `curv.glb`, uses the repo's `lighting.py` "daytime" preset (Nishita sky, sun), AgX, exposure -0.6, OIDN denoise, 960×540, 128 spp, cold and warm render. Each mode was run in its own Blender process.

| Device | Cold | Warm |
|---|---|---|
| Metal GPU | 2.28 s | **2.00 s** |
| CPU | 5.87 s | 5.63 s |

- Metal is 2.8× faster than CPU here. Note: my first attempt selected the wrong device type and gave two identical CPU-like timings. The corrected run enables `METAL` for "GPU". Verified by the `DEVICES` print.
- Budget (linear in pixels × samples, a scaling estimate, not measured): 4K (3840×2160, 16× pixels) at 128 spp ≈ 32 s, 512 spp ≈ 128 s, 1024 spp ≈ 256 s on Metal. 1080p at 256 spp ≈ 16 s. Scene build time and the first render's shader compile are excluded.
- Offline sky/HDRI options:
  - **Procedural:** `ShaderNodeTexSky` (Nishita) is available in 5.2 and is the one in use.
  - **Bundled Blender studio lights:** `/Applications/Blender.app/Contents/Resources/5.2/datafiles/studiolights/world/` has `city`, `courtyard`, `forest`, `interior`, `night`, `studio`, `sunrise`, `sunset` (.exr). These are studio/environment maps, not photographic outdoor skies. Check the bundled `license.txt` before any use.
  - **In the repo:** `modeling/renders/mobile/assets/hdri/` has `kloppenheim_06_puresky.hdr`, `belfast_sunset_puresky.hdr`, `autumn_field_puresky.hdr`. Their licence is not confirmed here; see `docs/exterior-realism/02_asset_licences.md` (not read by me).
- Not done: a 4K render, multi-preset timing, any output image used for acceptance.

## 5. glTF-Transform and KTX2 tooling

| Tool | Status |
|---|---|
| `gltf-transform` CLI | 4.5.1, `/opt/homebrew/bin/gltf-transform` (also root `node_modules`) |
| `@gltf-transform/core` / `extensions` / `functions` / `cli` | 4.5.1 |
| `gltf-validator` | 2.0.0-dev.3.10 (`npm run glb:validate`) |
| `draco3dgltf` | 1.5.9 |
| `sharp` | 0.35.6 (libvips 8.18.8, libwebp 1.6.0) |
| `ktx-parse` | 1.1.0 (**parse only, no encoder**) |
| `toktx`, `basisu`, `ktx` (KTX-Software) | **not installed** (`which` and Homebrew check). |
| Node | v26.15.1 |

KTX2 encoding cannot run offline here. Installing KTX-Software (Homebrew or binary) would be needed; I did not install anything. Without `toktx`, the texture-compression evaluation (KTX2/Basis vs WebP) cannot be run.

Project checks:
- `npm run env:check`: Blender 5.2.2 LTS, devices CPU + METAL OK.
- `npm run glb:validate -- web/public/models/curv.glb`: **0 errors**, 10 infos, 9 draw calls, 77,530 verts, 51,152 tris.
- `npm run glb:validate -- web/public/models/curv_lm.glb`: **9 errors** (see section 3.1).

## 6. Recommendations (for the next steps)

1. Fix `curv_lm.glb` validation by adding a valid TEXCOORD_0, using the UV0 prototype approach (add UV0 first in the Blender UV layer order, keep the lightmap second, re-export). The runtime keeps reading `uv1`.
2. Make the bake reproducible: add the determinism flags (section 2.3) and default `--device CPU`. Re-bake once and use the new output as the reference.
3. Investigate the normal changes at new UV seams before any UV0 goes into production. Consider custom split normals, or check the smoothing groups.
4. Do not use gltf-transform to re-save the lightmap GLB uncompressed (section 3.4, pitfall 2) until that is root-caused.
5. Textures: choose the tile-size table in section 3.2 per material before any texture is authored.
6. Budget: 4K renders at 512 spp ≈ 2 min each on Metal (estimate). KTX2 cannot be evaluated until KTX-Software is installed.

## 7. Commands (reproduce)

```sh
cd /Users/yash.d/code/shivalik-curv
B=/Applications/Blender.app/Contents/MacOS/Blender
S=/private/tmp/claude-502/s/054840307927/scratchpad/blender-investigation

# 1. Geometry chain (byte-identical to shipped)
$B --background --factory-startup --python-exit-code 1 --python modeling/scripts/build_scene.py -- \
   --iter 5 --light daytime --blend $S/build/curv_rebuild.blend --glb $S/build/curv_rebuild.glb --res 640
node modeling/scripts/make_web_glb.mjs $S/build/curv_rebuild.glb $S/build/curv_web_rebuild.glb
md5 -q $S/build/curv_web_rebuild.glb web/public/models/curv.glb   # both a88bbc17066552fff5d0f7037c242c8e

# 2. Lightmap bake to scratch (shipped curv.glb is read only)
npm run bake -- $S/bakeA

# 3. Deterministic CPU bake (patched scratch copy; flags in section 2.3)
$B --background --factory-startup --python $S/bake_det.py -- --glb web/public/models/curv.glb \
   --out-dir $S/det/cpu_1 --tmp-glb $S/det/cpu_1/tmp.glb --device CPU
node modeling/scripts/make_lm_glb.mjs $S/det/cpu_1/tmp.glb web/public/models/curv.glb $S/det/cpu_1/curv_lm.glb \
   $S/det/cpu_1/atlas_a_2048.rgb $S/det/cpu_1/atlas_b_1024.rgb $S/det/cpu_1 2048 1024

# 4. UV0 prototype (scratch)
$B --background --factory-startup --python $S/uv0/add_uv0_blender.py -- $S/bakeA/curv_lm_tmp.glb $S/uv0/curv_uv0_from_tmp.glb
node modeling/scripts/validate_glb.mjs $S/uv0/curv_uv0_from_tmp.glb

# 5. Benchmark (960x540, 128 spp)
$B --background --factory-startup --python $S/bench_render.py -- GPU 960 128
$B --background --factory-startup --python $S/bench_render.py -- CPU 960 128

# 6. Validation of shipped files (read only)
npm run glb:validate -- web/public/models/curv.glb       # 0 errors
npm run glb:validate -- web/public/models/curv_lm.glb    # 9 errors (TEXCOORD_0 missing)
```

## 8. Not done / limits

- No tracked file, export, or git state was changed, and nothing was committed.
- Physical devices: not applicable to this investigation.
- Texture-compression (KTX2) is not evaluated (tooling missing).
- The atlas cause (shipped vs regenerated) is not fully explained.
- UV0 normals are not yet matched to the source.
- Adaptive-sampling-on CPU determinism and thread-count sensitivity are untested.
