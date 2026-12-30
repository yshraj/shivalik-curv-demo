# CURV ArchViz Upgrade - Implementation Plan

## Overview

This plan upgrades the CURV project's visual quality towards professional ArchViz standards. The existing rendering pipeline is sophisticated (procedural sky, GTAO, baked lightmaps, glass variant D), but lacks HDRI-based IBL and PBR texture maps.

**Constraints:**
- Preserve approved tower geometry
- Do NOT create a second rendering pipeline
- Do NOT run destructive transforms on `curv_lm.glb`
- Maintain mobile performance (90 dc, 400k tris budget)

**Verification commands:**
```bash
cd web && npx tsc --noEmit       # Type check
cd web && npm run build          # Production build
cd web && npm run preview        # Start preview server on :4173
# Screenshot capture (after starting preview server):
cd web && node tools/cams.mjs http://127.0.0.1:4173/ <outDir> --tods=0,1,2 --views=hero,glass_close,exo_close
```

---

## Stage 1: Baseline Screenshots

- [ ] 1.1 Capture baseline screenshots before any changes.
      Start the preview server and capture screenshots at all times of day (day, golden, dusk) and key views (hero, glass_close, glass_mid, concrete_base, ground_trees, road_ground, neighbours).
      Files: none (screenshots saved to `docs/exterior-realism/baseline_before/`)
      Verify: Screenshots captured for 7 views × 3 TODs = 21 images; `index.json` written with no errors.

---

## Stage 2: Lighting, HDRI, Tone Mapping, Shadows

- [ ] 2.1 Add HDRI loading infrastructure to `lighting.ts`.
      Import `RGBELoader` from Three.js examples. Add a function `loadHDRI(path)` that returns a Promise of the PMREM-processed texture. Create a TOD-to-HDRI mapping object for the 4 existing HDRIs: `kloppenheim_06_puresky.hdr` (day), `autumn_field_puresky.hdr` (afternoon), `belfast_sunset_puresky.hdr` (golden/dusk). Keep the procedural sky for visible background but use HDRI for `scene.environment`.
      Files: `web/src/lighting.ts`, `web/src/hdri.ts` (new)
      Verify: `npx tsc --noEmit` passes; `npm run build` succeeds.

- [ ] 2.2 Copy HDRIs to web public directory.
      Copy the existing HDRIs from `modeling/renders/mobile/assets/hdri/` to `web/public/hdri/` for runtime loading. These are CC0 Poly Haven assets (~17MB each).
      Files: `web/public/hdri/kloppenheim_06_puresky.hdr`, `web/public/hdri/autumn_field_puresky.hdr`, `web/public/hdri/belfast_sunset_puresky.hdr`
      Verify: Files exist and are readable; total ~51MB added.

- [ ] 2.3 Integrate HDRI into the lighting system.
      Modify `createLighting()` to load the appropriate HDRI at startup. Replace `pmrem.fromScene(envScene)` with `pmrem.fromEquirectangular(hdriTexture)` for `scene.environment`. Keep the procedural envScene generation as a fallback and for the visible sky mesh. Add `?fx=hdri` toggle (default on) for comparison.
      Files: `web/src/lighting.ts`, `web/src/fx.ts`
      Verify: Run dev server, inspect glass reflections show photographic HDRI content instead of procedural sky gradient.

- [ ] 2.4 Add time-of-day HDRI switching.
      In the `apply()` method of the lighting system, switch HDRIs based on TOD: day uses `kloppenheim`, golden uses `belfast_sunset`, dusk uses `belfast_sunset` with reduced intensity, night stays procedural (or very low HDRI). Dispose old HDRI textures properly to prevent memory leaks.
      Files: `web/src/lighting.ts`, `web/src/hdri.ts`
      Verify: Scrub through TODs; reflections change appropriately; memory does not grow unboundedly.

- [ ] 2.5 Tune tone mapping exposure for HDRI.
      Adjust `TM_GAIN` values in `tod.ts` if needed to balance HDRI intensity with the existing procedural lighting. The ACES filmic tone mapper is already configured. Ensure glass does not clip white and concrete is not too dark.
      Files: `web/src/tod.ts`
      Verify: Visual inspection at all TODs shows natural exposure without blown highlights or crushed shadows.

- [ ] 2.6 Review and tune shadow configuration.
      Verify the existing shadow setup (PCFShadowMap, 4096 desktop / 1024 mobile, bias -0.00022, normalBias 0.28, radius 2.6). The `TowerShadow` class already fits the shadow camera. No changes expected unless visual artifacts appear.
      Files: `web/src/lighting.ts` (read), `web/src/towershadow.ts` (read)
      Verify: Shadows have no acne, no peter-panning; building contacts ground cleanly.

---

## Stage 3: Materials - Concrete, Stone, Metal, Glazing

- [ ] 3.1 Source PBR texture sets for concrete/stone.
      Download CC0 Concrete034 from ambientCG (2K resolution): Color, Normal, Roughness maps. Store in `web/public/textures/concrete/`. These will be used for the exoskeleton frame material.
      Files: `web/public/textures/concrete/Concrete034_2K_Color.jpg`, `web/public/textures/concrete/Concrete034_2K_Normal.jpg`, `web/public/textures/concrete/Concrete034_2K_Roughness.jpg`
      Verify: Files exist, total ~3-5MB.

- [ ] 3.2 Add texture loading utilities.
      Create `web/src/textures.ts` with a `loadPBRSet(basePath)` function that loads color, normal, roughness maps and returns configured textures with correct color spaces (sRGB for color, NoColorSpace for normal/roughness). Include `wrapS/wrapT = RepeatWrapping` for tiling.
      Files: `web/src/textures.ts` (new)
      Verify: `npx tsc --noEmit` passes.

- [ ] 3.3 Enhance exoskeleton frame material with PBR textures.
      Modify the `CURV_Frame_White` material in `tower.ts` to conditionally load and apply the concrete texture set when `fx('pbr')` is enabled. Use triplanar mapping in the shader since the frame may lack proper UV0. Scale textures to ~0.5m per repeat for realistic grain. Blend with the existing procedural mottling.
      Files: `web/src/tower.ts`
      Verify: `npm run build` succeeds; exoskeleton shows concrete grain and normal detail when `?fx=pbr` is active.

- [ ] 3.4 Add roughness variation to metal materials.
      Enhance `CURV_Frame_DarkMetal` and `CURV_Sculpture` materials with subtle procedural roughness variation using the existing value noise pattern. Add slight environment reflection intensity tuning.
      Files: `web/src/tower.ts`
      Verify: Metal surfaces show subtle surface variation; sculpture reflections are crisp.

- [ ] 3.5 Review glass material (already sophisticated).
      The glass is already at variant D with Fresnel, ring-beam contact shadows, pane variation, and interior mapping. Review `glazing.ts` for any remaining enhancements. Consider adding subtle dirt/weathering on lower floors (partially implemented in variant D).
      Files: `web/src/glazing.ts`, `web/src/tower.ts` (read)
      Verify: Glass looks realistic at all TODs; no changes needed if already satisfactory.

- [ ] 3.6 Add PBR textures to slab/concrete surfaces.
      Apply the same concrete texture set to `CURV_Slab` material using triplanar projection. This surfaces uses TEXCOORD_1 for lightmaps, so triplanar avoids UV0 dependency. Add `?fx=pbr` toggle.
      Files: `web/src/tower.ts`
      Verify: Slab surfaces show concrete texture detail when `?fx=pbr` active.

---

## Stage 4: Environment Improvements

- [ ] 4.1 Enhance ground material with PBR texture.
      Download CC0 PavingStones128 or similar from ambientCG. Apply to `baseGround` mesh in `lighting.ts` and the detailed ground in `ground.ts`. Use UV coordinates with appropriate scale (~2m per tile).
      Files: `web/public/textures/ground/PavingStones128_2K_Color.jpg`, `web/public/textures/ground/PavingStones128_2K_Normal.jpg`, `web/public/textures/ground/PavingStones128_2K_Roughness.jpg`, `web/src/ground.ts`, `web/src/lighting.ts`
      Verify: Ground shows paving stone detail instead of flat color.

- [ ] 4.2 Add asphalt texture for roads.
      Download CC0 Asphalt026A from ambientCG. Apply to road surfaces in `roads.ts` using the existing UV coordinates or triplanar projection.
      Files: `web/public/textures/ground/Asphalt026A_2K_Color.jpg`, `web/public/textures/ground/Asphalt026A_2K_Normal.jpg`, `web/public/textures/ground/Asphalt026A_2K_Roughness.jpg`, `web/src/roads.ts`
      Verify: Road surfaces show asphalt texture detail.

- [ ] 4.3 Review vegetation (trees).
      Current trees are icosahedron-based with alpha masks. Full overhaul is deferred (significant effort), but check if minor improvements are possible: leaf texture variation, slight color variation per tree.
      Files: `web/src/groundcover.ts` (read)
      Verify: Document current state; note any quick wins implemented.

- [ ] 4.4 Review atmospheric depth and fog.
      The existing `FogExp2` with height-dependent attenuation (via shader patch) is already implemented. Verify settings work well with HDRI lighting. Tune fog density per TOD if needed.
      Files: `web/src/main.ts`, `web/src/lighting.ts` (read)
      Verify: Distant objects fade naturally; fog color matches sky color.

---

## Stage 5: AO, Anti-Aliasing, Post-Processing

- [ ] 5.1 Review existing GTAO configuration.
      GTAO is already implemented via `GTAOPass`. Check settings in `main.ts` around line 148+. Tune parameters if contact shadows are too strong/weak.
      Files: `web/src/main.ts` (read around GTAO setup)
      Verify: AO provides natural contact shadows without excessive darkening.

- [ ] 5.2 Review existing anti-aliasing (SMAA/MSAA).
      Desktop uses MSAA 4× via the composer's render target, plus SMAAPass. Mobile uses no MSAA. Verify edge quality is acceptable.
      Files: `web/src/main.ts` (read)
      Verify: Edges are smooth; no significant aliasing on glass mullions.

- [ ] 5.3 Evaluate subtle bloom for golden/dusk.
      Bloom is currently off (`fx('bloom')` default off because it hazed the sky). Consider enabling it only for golden hour/dusk with very low intensity. Modify bloom threshold/intensity per TOD.
      Files: `web/src/main.ts`
      Verify: If enabled, bloom adds subtle glow to bright areas without washing out the image.

- [ ] 5.4 Add color grading controls (optional).
      If the image needs final color adjustment, add simple saturation/contrast uniforms to the OutputPass or add a custom color grading pass. Skip if tone mapping produces satisfactory results.
      Files: `web/src/main.ts` (optional)
      Verify: Final color palette is suitable for architectural presentation.

---

## Stage 6: Mobile and Desktop Optimization

- [ ] 6.1 Profile desktop performance.
      Use Chrome DevTools Performance panel and Three.js Stats. Measure draw calls, triangles, GPU time. Compare against baselines in `docs/exterior-realism/05_threejs_render_perf.md`.
      Files: none (measurement)
      Verify: Desktop stays within 200 dc, 1.5M tris; GPU time < 10ms at 60 fps.

- [ ] 6.2 Profile mobile performance.
      Test on a real device or emulated mobile. Check phone tier settings in `config.ts`. Ensure new features (HDRI, PBR textures) are disabled or reduced on mobile.
      Files: `web/src/config.ts`
      Verify: Mobile stays within 90 dc, 400k tris; smooth 30+ fps on mid-range device.

- [ ] 6.3 Add quality tier adjustments for new features.
      Ensure HDRI loading respects mobile tier (use smaller resolution or skip). PBR textures should use 1K on mobile, 2K on desktop. Add `q.pbrTexSize` to `Quality` interface.
      Files: `web/src/config.ts`, `web/src/textures.ts`
      Verify: Mobile tier uses appropriate reduced settings.

- [ ] 6.4 Optimize texture sizes if needed.
      If texture memory is too high, convert to WebP or use KTX2/UASTC compression. Measure total texture memory.
      Files: texture files in `web/public/textures/`
      Verify: Texture memory is reasonable (< 50MB desktop, < 20MB mobile).

---

## Stage 7: Blender Asset Pipeline (if needed)

- [ ] 7.1 Review existing UV pipeline.
      Read `docs/exterior-realism/UV0_SLAB_EXOSKELETON.md` and `04_blender_pipeline.md`. UV0 pipeline is prototyped but not shipped. For this upgrade, triplanar projection avoids UV0 dependency.
      Files: `docs/exterior-realism/UV0_SLAB_EXOSKELETON.md` (read)
      Verify: Document current state; note if UV0 shipping is required for any feature.

- [ ] 7.2 Validate GLB integrity.
      Run `npm run glb:validate -- web/public/models/curv_lm.glb` to ensure the model is valid after any changes.
      Files: none (validation)
      Verify: 0 errors, 0 warnings from glTF validator.

---

## Stage 8: Testing and Documentation

- [ ] 8.1 TypeScript compilation.
      Run `npx tsc --noEmit` in web directory to verify no type errors.
      Files: none (all TypeScript files)
      Verify: Exit code 0, no errors.

- [ ] 8.2 Production build.
      Run `npm run build` in web directory. Verify build completes without errors.
      Files: none (all source files)
      Verify: Build succeeds; `dist/` directory contains all assets.

- [ ] 8.3 Capture after screenshots.
      Capture screenshots at the same views and TODs as baseline. Save to `docs/exterior-realism/archviz_after/`.
      Files: none (screenshots)
      Verify: 21 screenshots captured matching baseline composition.

- [ ] 8.4 Create before/after comparison.
      Create a comparison document showing side-by-side before/after images for key views.
      Files: `docs/exterior-realism/ARCHVIZ_UPGRADE_COMPARISON.md` (new)
      Verify: Document shows visual improvements clearly.

- [ ] 8.5 Document performance metrics.
      Record final performance metrics (draw calls, triangles, GPU time, load time) for desktop and mobile.
      Files: `docs/exterior-realism/ARCHVIZ_UPGRADE_PERF.md` (new)
      Verify: Metrics documented and within budget.

- [ ] 8.6 Run Playwright tests.
      Run `npm test` to verify existing functionality is not broken.
      Files: `web/tests/*.spec.ts`
      Verify: All tests pass (or document known failures with reasons).

- [ ] 8.7 Final commit to main.
      Commit all changes with descriptive message. Push to `main` as directed.
      Files: all modified files
      Verify: Clean git status; build passes; screenshots demonstrate improvement.

---

## Digest

### Files to Create
| File | Purpose |
|------|---------|
| `web/src/hdri.ts` | HDRI loading with RGBELoader, TOD mapping |
| `web/src/textures.ts` | PBR texture loading utilities |
| `web/public/hdri/*.hdr` | Copy of 3 existing HDRIs from modeling |
| `web/public/textures/concrete/*` | Concrete034 PBR set from ambientCG |
| `web/public/textures/ground/*` | PavingStones + Asphalt PBR sets |
| `docs/exterior-realism/baseline_before/` | Before screenshots |
| `docs/exterior-realism/archviz_after/` | After screenshots |
| `docs/exterior-realism/ARCHVIZ_UPGRADE_COMPARISON.md` | Comparison doc |
| `docs/exterior-realism/ARCHVIZ_UPGRADE_PERF.md` | Performance metrics |

### Files to Modify
| File | Changes | Key Functions/Lines |
|------|---------|---------------------|
| `web/src/lighting.ts` | HDRI loading, TOD switching, env integration | `createLighting()` lines 24-100 |
| `web/src/tower.ts` | PBR texture integration for frame/slab materials | `build()` lines 135-173 (frame), 361 (slab) |
| `web/src/fx.ts` | Add `hdri`, `pbr` toggles | `DEFAULT_ON` array |
| `web/src/config.ts` | Add `pbrTexSize` to Quality interface | `Quality` interface, `detectQuality()` |
| `web/src/ground.ts` | Ground PBR texture | Material setup sections |
| `web/src/roads.ts` | Road asphalt texture | Material setup sections |
| `web/src/tod.ts` | Tune exposure for HDRI (if needed) | `TM_GAIN` object |
| `web/src/main.ts` | Bloom per-TOD (optional) | `UnrealBloomPass` setup ~line 148+ |

### Verification Commands
| Command | Expected Result |
|---------|-----------------|
| `cd web && npx tsc --noEmit` | Exit 0, no errors |
| `cd web && npm run build` | Build succeeds, dist/ populated |
| `cd web && npm run preview` | Server starts on :4173 |
| `node tools/cams.mjs ...` | 21 screenshots, 0 errors in index.json |
| `npm run glb:validate -- web/public/models/curv_lm.glb` | 0 errors, 0 warnings |
| `cd web && npm test` | All tests pass |

### Existing Assets Verified
| Asset | Location | Status |
|-------|----------|--------|
| HDRIs (3 files, ~51MB) | `modeling/renders/mobile/assets/hdri/` | Available, CC0 |
| curv_lm.glb | `web/public/models/` | 399KB, baked lightmaps |
| curv_lm_b.webp | `web/public/models/` | 98KB, lightmap atlas |
| Glass variant D | `web/src/tower.ts` | Active default |
| GTAO pass | `web/src/main.ts` | Active, `fx('gtao')` |
| City probe | `web/src/probe.ts` | Desktop only |

### Performance Baselines (from research)
| Metric | Desktop | Mobile | Budget |
|--------|---------|--------|--------|
| Draw calls | 154 | 74-76 | 200 / 90 |
| Triangles | 1,459k | 375-384k | 1,500k / 400k |
| GPU median | 4.7ms | 1.1-1.7ms | <16ms / <33ms |
| Cold load | 1.1-2.6s | 1.7s | <3s / <3s |
