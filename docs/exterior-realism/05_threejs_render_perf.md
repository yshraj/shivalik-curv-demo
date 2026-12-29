# 05. Three.js renderer, performance and loader investigation (exterior realism baseline)

Scope: read-only investigation of tracked source. No commits, no changes to `reports/`, `research_notes/`, `research/`. Scratch and raw JSON: `/private/tmp/claude-502/s/054840307927/scratchpad/three-investigation/` (`scripts/`, `results/`). Builds were made into scratch outDirs, not `web/dist` or `mobile/dist`.

## 1. Renderer stack (what is real today)

| Item | Finding | Where |
|---|---|---|
| Renderer | `WebGLRenderer` (WebGL2) on both sites. No WebGPU path. `antialias: false` on desktop, `msaa: 4` via composer; `powerPreference: high-performance`. | `web/src/main.ts:87`, `mobile/src/model/scene.ts:63` (mobile uses `antialias: true`) |
| Pixel ratio | Desktop `min(dpr, 2)`; phone tier `min(dpr, 1.5)`; mobile `/explore` uses its own dpr, lowered by 0.25 steps after 90 slow frames. | `web/src/config.ts:19-35`, `mobile/src/model/scene.ts:270` |
| Colour | `outputColorSpace = 'srgb'`. Tone mapping per time of day (`TM_GAIN`, `toneMappingExposure`), ACES by default. Walkthrough viewer uses `NoToneMapping`. | `web/src/main.ts:96-97`, `lighting.ts:88`, `mobile/src/walk/viewer.ts:130` |
| Shadows | One directional sun, `PCFShadowMap`, `autoUpdate = false`, map redrawn only when `needsUpdate` is set (TOD change). 4096 on desktop (`fx('shadow')`), 2048 desktop base, 1024 phone. Fitted to the tower by `towershadow.ts` (`fitshadow`). | `lighting.ts:19-35`, `towershadow.ts` |
| Environment | `PMREMGenerator.fromScene` of the live sky (`sky.envMesh`) plus a 400 m grey floor plane at y=-6; size 256 desktop, 128 phone; `scene.environment` + `environmentIntensity` set per TOD. Rebuilt on release of a slider or TOD change (`envDirty`). | `lighting.ts:52-75`, `main.ts:245` |
| City reflection probe | `CityProbe`: a `WebGLCubeRenderTarget` (`HalfFloatType`) captured from mid-height with the tower hidden, then PMREM'd. The glass shader cross-fades `uProbe` and the sky map with `uProbeMix`. **Desktop only** (`fx('probe') && !q.mobile`). Captured on TOD change, not per frame. | `probe.ts`, `main.ts:123-135` |
| Sky | Procedural `Sky` (shader dome, cumulus layers, `Sky.envMesh` for PMREM), `skyline.ts` far silhouettes. | `sky.ts`, `skyline.ts` |
| Fog | `FogExp2`, density per TOD. | `lighting.ts:24`, `tod.ts` |
| TOD | 4 presets: 0 day, 1 golden, 2 dusk, 3 night (`sampleTod`, `setTodInstant` in `?debug=1`). Scrub interpolates and rebuilds env once on release. | `tod.ts`, `main.ts:245` |
| Post | `EffectComposer`, GTAO pass (`gtao` token), no bloom (`bloom` default off). Probe capture is excluded from frame counters. | `main.ts:363,614-628` |
| Baked light | `bake.ts`: `curv_lm_b.webp` (1024², R=AO, G=sky visibility, B=ground irradiance) applied to **indirect** light only through `onBeforeCompile`. Frame `_BAKE` vertex attribute for narrow frame members. Glass, dark metal and roof are not baked. | `bake.ts`, GLB attrs |

**How the glass reflection is produced (tower.ts ~L187-340):** `MeshPhysicalMaterial` (roughness 0.05, ior 1.8, `envMapIntensity` 2.3) whose `envMap` is the sky PMREM; `onBeforeCompile` replaces the `envmap_physical_pars` sample with a mix of the sky map and the city probe (`uProbe`, desktop only). The room behind the glass is faked in the shader (interior mapping, Fresnel-weighted), and a "sky wash" term (`facade` token) adds the crown/street gradient. The glass is opaque (`transparent: false`).

**Real environment reflection of neighbours:** only via the city probe on desktop, and it is a single static cubemap captured from one point at ~45 m height, refreshed on TOD change. It does not update as the camera moves, there is no SSR, and the phone tier has none (sky-only reflections). Neighbouring buildings are geometry (`buildings.ts`, `skyline.ts`) that is visible in the probe but not reflected as a true parallax-correct environment.

**Physically limited in real time here:** (1) one parallax-free cube per TOD for all glass; (2) one directional sun, no area lights, no sun-disc bounce; (3) the lightmap is baked with Cycles but only for occlusion/sky/ground, not for glass or direct light; (4) no reflections of the moving traffic, people or trees in the glass; (5) bloom off; (6) no shadow from neighbouring buildings onto the tower beyond the fitted sun map (neighbours are included in the shadow map, but the 4096 map covers ±230 m at ~0.11 m/texel).

## 2. Baseline measurements

**Environment**: macOS, Apple M4 Pro. Chromium 158 (Playwright 1.65). Playwright WebKit 27.2 also available. Safari.app is installed but Playwright cannot drive it (no `safari` channel), so "Safari" here means Playwright WebKit, not the Safari app.

**GPU availability (important):**
- Default headless Chromium: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))`. Software. Any SwiftShader number is meaningless for frame time (the V8 report's 6–8 s long tasks are SwiftShader artefacts).
- `--use-angle=metal --enable-gpu --ignore-gpu-blocklist`: `ANGLE Metal Renderer: Apple M4 Pro`. **Real GPU, works.** Used for everything below.
- `--enable-unsafe-swiftshader`: no change. `--disable-gpu-vsync --disable-frame-rate-limit`: no effect on rAF (still ~60 fps in headless). rAF is vsync-capped, so a GPU-timer query is the only uncapped frame metric.
- WebKit (Playwright): `Apple GPU`, same counts as Chromium (154 dc / 1,458,988 tri desktop).
- GPU frame time: `EXT_disjoint_timer_query_webgl2` is exposed (`timerQ: true`). The harness wraps `requestAnimationFrame` and measures one query per rAF window (render work of one frame). Caveat: this is approximate and noisy across runs (the same baseline gave medians 4.6–4.9 ms, but p90 varied 6–70 ms, probably background load on the machine). Treat differences under ~1 ms as noise.

**Desktop, `http://127.0.0.1:4222/?debug=1`, 1440×900, dpr 1 (raw: `results/web_desk.json`, `fx_*.json`):**

| TOD | Draw calls | Triangles | GPU median / p90 / max (ms) |
|---|---|---|---|
| day | 154 | 1,458,988 | 4.7 / 6.5 / 12.5 |
| golden | 157 | 1,453,581 | 7.7 / 10.3 / 19.7 |
| dusk | 157 | 1,417,709 | 8.3 / 12.7 / 189 (spike at TOD change) |
| night | 156 | 1,406,156 | 4.6 / 7.9 / 13.2 |

`?fx=none` (V5 look): 65 draw calls, 536,896 tris, GPU median 1.8 ms. So the V8 layer costs ~+90 draw calls, ~+0.9 M triangles, ~+3 ms median GPU on this machine. Note: the single-run per-effect sweep below was **not repeated** and is inconclusive for anything under ~1 ms.

**Phone web tier, 390×844 dpr 2 (`?debug=1`):** 74–76 draw calls, 375–384 k tris, GPU median 1.1–1.7 ms (p90 4.8–37 ms). Phone draw-call and triangle budgets in `V8_REPORT.md` (90 / 400 k) are met but leave little headroom.

**Mobile `/explore?debug=1`, 390×844 dpr 2:** steady 69 draw calls, 384,239 tris, GPU median 0–1.1 ms, p90 4.6–17 ms. A cold snapshot read 104 calls / 606 k tris (includes the mobile `reflect()` pass in `scene.ts`). `modelFrameMs` (dt EMA) reads ~33 ms while rAF shows 60 fps: unresolved, probably the model's dt clamp or on-demand loop; do not use it for frame time.

**Renderer memory counters (`renderer.info.memory`) are not exposed by the web build.** The mobile build exposes `geometries` and `textures` (`__model`): last measured 73 geometries / 16 textures (mobile). Texture bytes from a WebGL2 call counter (`texImage2D`/`texStorage2D`/`compressedTexImage2D` interception, approximate, includes render targets) were: desktop ~413 MB, phone web ~73 MB, mobile ~56 MB. Treat as an upper-order estimate, not measured VRAM.

**Cold / warm load (contextReady; single runs, ±1 s variance observed):**
- Desktop: cold 1.1–2.6 s, warm 0.9–1.8 s.
- Phone web: cold 1.7 s, warm 0.9 s.
- Mobile `/explore`: cold 2.8 s, warm 1.0 s.
- Desktop `__curv.timings`: renderer created 369 ms, GLB downloaded 650 ms, GLB parsed 1,432 ms, ctx built 1,386 ms, programs warm 2,206 ms, veil gone 2,547 ms (one run).

**Long tasks during cold start (PerformanceObserver, real GPU):**

| Page | Tasks | Max | Sum |
|---|---|---|---|
| Desktop `/` | 7 | 406 ms | 932 ms |
| Phone web `/` | 5 | 366 ms | 703 ms |
| Mobile `/explore` | 7 | 546 ms | 1,249 ms |

The V8 report's "6.3 s long task" failure was a SwiftShader artefact. On Metal the budget (900 ms) is met on desktop and phone web but the mobile `/explore` single task of 546 ms and sum 1.25 s is close to the limit (shader compilation and `ctx-*` build). Recommend the test budget is re-measured on this harness, not on SwiftShader.

**Transfer sizes (cold, wire / decoded):**

Desktop web (10 requests, **1,181,515 B wire**, 2,197,190 B decoded):

| Resource | Wire | Decoded |
|---|---|---|
| `three-*.js` (three core, 0.187) | 216,654 | 775,448 |
| `context-*.js` (city/context) | 168,878 | 504,013 |
| `index-*.js` (app) | 37,822 | 102,644 |
| `models/curv_lm.glb` (Draco) | 399,616 | 399,316 |
| `draco/draco_decoder.wasm` | 192,720 | 192,420 |
| `draco/draco_wasm_wrapper.js` | 11,988 | 58,456 |
| `models/curv_lm_b.webp` (lightmap atlas B, 1024²) | 98,700 | 98,400 |
| Inter woff2 | 48,556 | 48,256 |
| `index-*.css`, `rig-*.js` | 6,581 | 18,237 |

Warm reload: 3,000 B wire (cache revalidation).

Phone web: 1,181,515 B wire (same set). Mobile `/explore` (13 requests): **1,264,213 B wire**, adds `silhouette.webp` 111,234 B and `page-*.js` 25 KB, `three-*.js` 188 KB wire (708 KB decoded), `context-*.js` 172 KB wire.

Observations: the GLB and the Draco decoder are served uncompressed (transfer = encoded size; `vite preview` does no gzip/brotli; production host unknown). Draco-compressed geometry gains nothing from gzip, so the realistic saving is in the Draco wasm (192 KB) and the three core (217 KB wire).

**Geometry:** 9 materials, 9 primitives in each GLB, 51,152 indexed triangles in the source GLB (raw sum). The runtime desktop count 1.46 M includes the city: `context.ts` counts `roadTris` 207,053, `trees` 306 instances types, `cars` 569, `people` 128, `flowerBlobs` 64, `furniture` 73, `lanes` 301, `junctionPads` 305. Roads are ~14 % of the triangle count.

## 3. Per-effect desktop cost (single run each, day TOD, `?fx=-token`)

Raw files: `results/fx_<token>.json`. Steady baseline: 154 dc, 1,458,988 tris, GPU median ~4.8 ms.

| Token off | Draw calls | Tris | GPU median (ms) | Note |
|---|---|---|---|---|
| (all on) | 154 | 1,458,988 | 4.6–4.9 | baseline, 3 runs |
| `none` | 65 | 536,896 | 1.8 | V5 look |
| `people` | 140 | 1,380,652 | 7.4 | noisy |
| `trees` | 152 | 1,432,292 | 8.3 | noisy; should be cheaper |
| `scrub` | 152 | 1,232,360 | 4.8 | −226 k tris |
| `exo` | 152 | 1,408,324 | 4.8 | −50 k tris |
| `fleet` | 154 | 1,424,908 | 4.9 | −34 k tris |
| `gtao` | 76 | 744,277 | 3.0 | **anomalous**: 76 dc not reproduced; likely unsettled sample |
| `shadow` | 154 | 1,458,988 | 10.2 | **noisy**: removing shadows should be cheaper |
| `sheen`, `foliage`, `glazing`, `bake`, `cumulus`, `probe`, `halo`, `band`, `fitshadow`, `ground`, `softsky`, `cityglass` | 154 | 1,458,988 | 4.8–6.4 | within noise |

Conclusion: triangle deltas are reliable (they come from the geometry counter). GPU deltas are not reliable from single runs; the harness needs 3+ interleaved runs per setting before any cost claim is made. Two rows are suspect (`gtao`, `shadow`).

## 4. Compression, loaders and texture formats

- **Loaders wired:** `DRACOLoader` on desktop (`tower.ts:31,68`, decoder at `/draco/`). `TextureLoader` for `curv_lm_b.webp` (`bake.ts:59-70`). Mobile walkthrough `viewer.ts` has a `KTX2Loader` path (`loadKtx2`, `setTranscoderPath('vendor/basis/')`, `detectSupport`) for cube faces `*.ktx2`. **No `.ktx2` file exists** in `mobile/public` or `web/public`; the walkthrough media are webp/jpg (55 webp). `mobile/public/vendor/basis/` contains `basis_transcoder.js/.wasm` (copied by `scripts/copy-vendor.mjs`).
- **No meshopt** decoder is wired. The GLB extension is `KHR_draco_mesh_compression` only.
- **Texture formats in use now:** no textures inside any GLB (`images: 0`, `textures: 0`). All materials are procedural: tower materials are created in code and replace the GLB materials (`tower.ts:360-386`), ground/trees/people/sky use canvas-generated textures (`ground.ts`, `trees.ts`, `people.ts`, `sky.ts`), size 2048 desktop / 1024 phone for ground and near textures. Only one image is a real file on the desktop critical path: `curv_lm_b.webp` (1024², 98 KB). Walkthrough media are webp.
- **KTX2/Basis feasibility:** WebGL2 supports ETC1S/UASTC transcoding via `KTX2Loader.detectSupport` on Metal (Chromium, WebKit) and mobile GPUs with ETC2 (almost all iOS/Android). Recommendation: **UASTC for normal and roughness maps** (ETC1S blurs normals and single-channel data); **ETC1S for albedo** (smaller, quality acceptable at 2048). Benefit is GPU memory (≈4–8× vs RGBA8 for block formats) and upload time, not wire size for the current 98 KB atlas. It helps most when real PBR albedo/normal/AO sets are added for facade, concrete and ground (currently zero). Do not assume transfer savings: the GLB is already Draco, and KTX2 files for a 2048² normal map in UASTC are often larger on the wire than the webp equivalent. Measure quality (SSIM on the fixed cams) and GPU memory before committing. Safari 17+ and iOS 16+ support the transcoder path; keep the webp fallback.
- **LODs:** none. Tower is a single mesh set (51 k tris). Vegetation uses `InstancedMesh` (trees, scrub, groundcover, props). LOD would matter for the road network (207 k tris) and trees at 540 m radius.

## 5. Risks and unknowns for implementation

1. **No UV0 on the tower GLB.** `curv_lm.glb` has `TEXCOORD_1` (lightmap) and `_BAKE` only. Adding PBR maps for concrete, metal or glass needs a new UV0 set in the Blender export (`modeling/scripts`) and the tower material replacement in `tower.ts:360-386` to use `map`/`normalMap` on the new UV. Lightmap stays on UV1. The geometry must not change, so UV0 generation must not alter vertices.
2. **Material replacement** happens in code, so any change to GLB materials has no effect unless the code path is changed. Check `curv_params.json` / Blender material names against `mats` keys (`CURV_Slab`, `CURV_Glass`, `CURV_Frame_White`, etc.).
3. **Instancing:** trees, scrub, groundcover, props use `InstancedMesh`. New vegetation should keep this pattern (one draw call per species) and not add per-tree meshes. Draw calls are 154 desktop, 69–76 phone, budget 200 / 90.
4. **Quality tiers:** `detectQuality(forceMobile)` (`config.ts`): mobile if `pointer: coarse` or `min(innerWidth, innerHeight) < 600`, or forced by the mobile `/explore`. Phone tier disables the city probe, lamps, and halves shadow/texture sizes. Any new glass reflection must have a phone path (sky-only).
5. **Context loss:** web `main.ts:726` shows a fatal "Reload to continue" on `webglcontextlost` and reloads on `webglcontextrestored`. Mobile `model/scene.ts:322` handles loss (stops loop, unbinds) and `walk/viewer.ts:689` calls `onLost`. Neither recovers without reload; this has not been tested in this session.
6. **Interrupted download / retry:** `tower.ts:74` has bounded retries with backoff for the GLB; `loader.ts` tracks `attempt`; `main.ts:81` Retry reloads the page. Not exercised here. The existing test `web/tests/loader.spec.ts` covers the model-retry path.
7. **Probe cost:** the city probe is a 6-face cube render plus PMREM, captured on TOD change (desktop only). Its frame cost was not isolated; the 189 ms dusk spike is likely the shadow map plus probe in one frame. Verify before adding more captures.
8. **Measurement harness limits:** rAF is vsync-capped; GPU timer is approximate and noisy; `renderer.info.memory` is not exposed on desktop; `?debug=1` counts are from the last frame including probe passes.

## 6. Measurement harness spec (works in this environment)

Launch flags (all runs): `--use-angle=metal --enable-gpu --ignore-gpu-blocklist`. Verify `UNMASKED_RENDERER` contains `Apple M4`; abort otherwise (SwiftShader results are invalid for perf).

Per milestone, per target, record to `results/<milestone>_<target>.json`:
- Environment: Chromium/WebKit version, GPU string, dpr, viewport, orientation, build hash (`__curv.build`).
- Load: `contextReady` time cold and warm (fresh context, then reload in same context); `__curv.timings` (or `__model`); PerformanceObserver longtasks (count, max, sum).
- Transfer: `performance.getEntriesByType('resource')`: name, transferSize, encodedBodySize, decodedBodySize, duration. Cold and warm sets.
- Frame: rAF median/p90 (vsync cap) plus GPU timer median/p90/max over 4 s, after 2 s settle. Repeat 3 times interleaved across milestones.
- Draw calls and triangles: `__curv.drawCalls`/`triangles` (desktop) or `__model.calls`/`triangles` (mobile), read after the settle period and only when two consecutive reads match (fixes the `gtao`-type unsettled samples).
- Texture bytes: WebGL call counter (`TEXINIT` in `scripts/measure.mjs`) as an approximate upper bound; add `renderer.info.memory` where exposed.
- Per TOD (day, golden, dusk, night) via `__curvDebug.setTodInstant` (desktop) or `ModelScene.setTod` (mobile, `ModelScene.setTod`).
- Console errors and warnings (filter known `toNonIndexed` warnings explicitly).

Scripts already written (scratch): `scripts/measure.mjs` (load, transfer, frames, TOD), `scripts/longtasks.mjs`, `scripts/fxcost.sh` (per-token sweep, needs the settle fix above), `scripts/webkit-probe.mjs`, `scripts/gpu-probe.mjs`.

Reproduce:
```bash
S=/private/tmp/claude-502/s/054840307927/scratchpad/three-investigation
cd /Users/yash.d/code/shivalik-curv/web && npx vite build --outDir $S/web-dist --emptyOutDir
cd /Users/yash.d/code/shivalik-curv/mobile && npx vite build --outDir $S/mobile-dist --emptyOutDir
cd /Users/yash.d/code/shivalik-curv/web && npx vite preview --outDir $S/web-dist --port 4222 --strictPort --host 127.0.0.1
cd /Users/yash.d/code/shivalik-curv/mobile && npx vite preview --outDir $S/mobile-dist --port 4223 --strictPort --host 127.0.0.1
cd $S && node scripts/measure.mjs web_desk "http://127.0.0.1:4222/?debug=1" desk "window.__curv && window.__curv.contextReady" 0,1,2,3
cd $S && node scripts/measure.mjs mobile_explore_phone "http://127.0.0.1:4223/explore?debug=1" phone "window.__model && window.__model.ready" 0,1,2,3
```

## 7. Visual test plan (fixed cameras, existing tools)

- Tool: `web/tools/cams.mjs <base> <outDir> --dev=desk|phone --tods=0,1,2,3 --views=...` (uses `__curvDebug.setFreeCam`/`setTodInstant`). Views in the file: `hero`, `glass_close`, `glass_mid`, `concrete_base`, `ground_trees`, `road_ground`, `neighbours`. Note `cams.mjs` uses `chromium` with the metal flags already, so it runs on the real GPU.
- Viewports: desktop 1440×900 dpr 1 and 2; phone 390×844 dpr 2 portrait; landscape 844×390 (not yet supported by `cams.mjs`; needs a new `--dev` entry).
- Times of day: 0 day, 1 golden, 2 dusk, 3 night. Wait 1.5–2 s after each switch (env rebuild).
- Before/after: capture the same list at the baseline commit (`?fx=none` is V5; current default is V8) and at each milestone, with `index.json` storing URL, build hash and console errors.
- Compare with a pixel diff (`web/tests/pixelcheck.py` exists) and keep `deliverables/redesign/v2/baseline` as the reference set.

## 8. Recommendations (performance-first, for the exterior realism milestones)

1. Keep desktop within ~200 draw calls and 1.5 M tris; the current 154 / 1.46 M leaves ~45 k tris and ~46 calls of headroom. Phone 90 / 400 k has ~6 k tris of headroom; any new geometry on phone must come from reducing something else (roads LOD is the obvious candidate: 207 k tris).
2. Put material and texture work first (UV0 + PBR maps on the existing geometry), because it costs little GPU and reads on screen; measure texture memory before LOD.
3. Use UASTC only for normal/roughness, ETC1S for albedo, webp fallback; benchmark load and quality before switching.
4. Re-run the baseline with the settle-aware harness, 3 runs per configuration, before claiming any per-effect GPU cost.
5. Keep the city probe off phone and do not add per-frame probe captures on desktop.

## 9. Open items and limits

- Not tested: context-loss recovery in a real session, interrupted download recovery, Safari app (only Playwright WebKit), physical devices, Firefox.
- Long-running interaction (30+ minutes) not run.
- Texture memory is an estimate from the call counter; `renderer.info.memory` is not exposed on desktop.
- The per-effect GPU sweep is not reliable at single-run resolution (see §3).
