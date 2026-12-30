# CURV ArchViz Upgrade: Research and Baseline Inspection Report

**Generated:** 2026-12-31
**Branch:** `main` at commit `134e4b1`
**Scope:** Research phase for professional architectural visualization improvements

---

## Executive Summary

The CURV project has a mature Three.js rendering pipeline with procedural materials, baked lightmaps, GTAO ambient occlusion, time-of-day lighting, and a city probe reflection system. The existing `docs/exterior-realism/` documentation contains extensive analysis of the current state, including glass variants, UV pipeline, and Blender workflows.

**Key findings:**
1. The rendering pipeline is sophisticated but relies entirely on procedural materials with no PBR texture maps
2. Glass materials have been iterated to variant D (best) with real Fresnel, ring-beam contact shadows, and per-pane variation
3. The Blender pipeline is deterministic only in CPU mode; the shipped lightmap cannot be reproduced
4. No HDRI is loaded at runtime; all environment lighting comes from a procedural sky shader
5. External references (VolumeCraft, realism-effects) offer applicable techniques but require careful integration

**Recommended priority:**
1. HDRI-based IBL implementation (highest impact)
2. PBR texture integration for concrete/metal surfaces (requires UV0)
3. Glass reflection quality improvements
4. Performance monitoring throughout

---

## Part 1: Current State of the Rendering Pipeline

### 1.1 Git Status

| Item | Value |
|------|-------|
| Branch | `main` |
| HEAD | `134e4b1 docs: update research documents with implementation details` |
| Status | Clean, up to date with `origin/main` |
| Recent work | Exterior realism milestone (glass C/D, UV0 pipeline, lightmap determinism) |

### 1.2 Existing Documentation

The project has extensive documentation in `docs/exterior-realism/`:

| File | Contents |
|------|----------|
| `01_reference_study.md` | ArchViz reference analysis, glass IOR values, lighting techniques |
| `02_asset_licences.md` | Verified CC0 sources (ambientCG, Poly Haven), blocked sources (Botaniq) |
| `03_asset_material_audit.md` | Per-mesh analysis, banding causes, material deficiency ranking |
| `04_blender_pipeline.md` | Full pipeline investigation, UV0 prototype, determinism flags |
| `05_threejs_render_perf.md` | Baseline measurements, draw calls, GPU timings, transfer sizes |
| `EXTERIOR_REALISM_FINAL_REPORT.md` | Current milestone status and remaining work |

### 1.3 Three.js Rendering Stack

**Renderer Configuration (`web/src/main.ts`, `lighting.ts`):**
- WebGL2 via `WebGLRenderer` (no WebGPU path)
- `antialias: false` on desktop, MSAA 4× via composer
- `powerPreference: high-performance`
- Pixel ratio: `min(dpr, 2)` desktop, `min(dpr, 1.5)` phone
- Output color space: `srgb`
- Tone mapping: ACES filmic by default (`?tm=agx`, `?tm=neutral` available)

**Lighting System (`web/src/lighting.ts`):**
- One `DirectionalLight` (sun), intensity 3, position computed from TOD
- Shadow: `PCFShadowMap`, 4096 desktop / 1024 phone, fitted via `TowerShadow`
- `HemisphereLight` for ambient fill
- `FogExp2` with per-TOD density
- **No HDRI loaded** - environment comes from `PMREMGenerator.fromScene()` of a procedural `Sky` shader + 400m grey floor plane

**Environment Probe (`web/src/lighting.ts:52-72`):**
- PMREM generated from live sky mesh
- Size: 256 (desktop), 128 (phone)
- Rebuilt on TOD change, not per-frame
- City probe (`probe.ts`) adds cubemap reflection of neighbors - **desktop only**

**Post-processing:**
- `EffectComposer` with GTAO pass (`?fx=gtao`)
- Bloom disabled by default (`?fx=bloom` to enable)
- No SSR, no SSGI, no temporal AA

### 1.4 Tower Materials (`web/src/tower.ts`)

**Glass (`CURV_Glass`, lines 187-338):**
- `MeshPhysicalMaterial` with custom `onBeforeCompile`
- Variant system: `a` (V8), `b` (physically-based Fresnel), `c` (+ ring-beam contact shadow), `d` (+ pane variation)
- Current default: **variant D** (`?glass=d`)
- IOR: 1.5 (variants b/c/d) or 1.8 (variant a)
- Roughness: 0.04-0.05
- **Opaque** (`transparent: false`) - room rendered via interior mapping shader
- Mullions/transoms: analytic shader lines, not geometry (3cm, 5.5cm half-widths)
- Reflections: `envMap` from sky PMREM + city probe blend (desktop only)

**Exoskeleton (`CURV_Frame_White`, lines 135-173):**
- `MeshStandardMaterial`, color `#eeece6`, roughness 0.48, metalness 0.02
- Procedural mottling via value noise (`fx('facade')`)
- Per-vertex bake attribute `_BAKE` for narrow members
- **No texture maps** - single flat color with shader variation

**Slab/Concrete (`CURV_Slab`, line 361):**
- `MeshStandardMaterial`, color `#8f8c84`, roughness 0.84
- Baked lightmap on indirect light (`bake.ts`)
- **No texture maps**

**Other materials:**
- Core: flat `#5e5d57`, roughness 0.9
- Roof/Paving: flat colors, roughness 0.72-0.86
- Sculpture: metallic, envMapIntensity 2.2
- Dark louvre band: shader stripes from world Y

### 1.5 Baked Lighting System (`web/src/bake.ts`)

- Atlas `curv_lm_b.webp` (1024², R=AO, G=sky visibility, B=ground irradiance)
- Applied to **indirect light only** via `onBeforeCompile`
- Frame members use per-vertex `_BAKE` attribute instead of atlas
- Glass, dark metal, roof are unbaked

### 1.6 Quality Tiers (`web/src/config.ts`)

| Setting | Desktop | Phone |
|---------|---------|-------|
| dprMax | 2.0 | 1.5 |
| shadowMap | 2048 | 1024 |
| shadowExtent | 230m | 200m |
| treeRadius | 540m | 360m |
| groundTex | 2048 | 1024 |
| envSize | 256 | 128 |
| City probe | Yes | No |
| Lamps | Yes | No |
| MSAA | 4 | 0 |

### 1.7 Current Performance Baselines

From `05_threejs_render_perf.md`:

| Metric | Desktop (day) | Phone (day) |
|--------|---------------|-------------|
| Draw calls | 154 | 74-76 |
| Triangles | 1,459k | 375-384k |
| GPU median | 4.7ms | 1.1-1.7ms |
| Cold load | 1.1-2.6s | 1.7s |
| Transfer | 1,181KB wire | 1,181KB wire |

**Budgets:** Desktop 200 dc / 1.5M tris, Phone 90 dc / 400k tris

---

## Part 2: Existing Materials and Their Deficiencies

From `03_asset_material_audit.md`, ranked by visual impact:

### 2.1 Primary Deficiencies (Highest Impact)

1. **Exoskeleton is flat, untextured cream** - reads as painted plastic, creates stripe pattern
2. **Glass has no pane geometry** - mullions are shader lines that alias at distance
3. **No PBR texture maps anywhere** - all materials are procedural color + roughness
4. **Environment is procedural only** - no photographic HDRI for realistic reflections

### 2.2 Secondary Deficiencies

5. **Vegetation is spherical** - icosahedron lobes, not realistic tree shapes
6. **Ground is flat painted canvas** - no normal or roughness detail
7. **Roads are vertex-colored ribbons** - no asphalt texture
8. **Neighboring buildings are boxes** - shader windows only

### 2.3 Current UV State

| Mesh | Current UVs | Needed for PBR |
|------|-------------|----------------|
| Slab (17k tris) | TEXCOORD_1 (lightmap) | TEXCOORD_0 for concrete maps |
| Frame (25k tris) | TEXCOORD_1, _BAKE | TEXCOORD_0 for paint/roughness |
| Glass (6k tris) | TEXCOORD_1 | None (shader-based) |
| Others | TEXCOORD_1 | Triplanar sufficient |

**UV0 Pipeline Status:** Prototype complete, validated, but not shipped (lightmap decision pending, normal seam issue unresolved)

---

## Part 3: Current Lighting Setup and Issues

### 3.1 Lighting Configuration

**Directional Sun:**
- Intensity: 3
- Position: computed from TOD azimuth/elevation
- Shadow: PCFShadowMap, bias -0.00022, normalBias 0.28, radius 2.6 (desktop)
- Shadow camera: fitted via `TowerShadow` to tower bounds

**Hemisphere Fill:**
- Sky color: per-TOD
- Ground color: per-TOD
- Intensity: per-TOD

**Environment:**
- Generated from `PMREMGenerator.fromScene(envScene)`
- `envScene` contains: `sky.envMesh` + 400m grey floor plane at y=-6
- Floor is `MeshBasicMaterial` with color adjusted by sun intensity
- Rebuilds on TOD change via `envDirty` flag

### 3.2 Known Lighting Issues

1. **No HDRI** - environment is procedural, lacks photographic detail
2. **City reflection desktop only** - phone glass reflects sky alone
3. **Single PMREM for all glass** - no parallax correction, single capture point
4. **Dusk glass near-black on lower floors** - documented in `EXTERIOR_REALISM_FINAL_REPORT.md`
5. **Environment floor is unlit** - uses MeshBasicMaterial to fake ground reflection

### 3.3 Time-of-Day System (`web/src/tod.ts`)

4 presets: day (0), golden (1), dusk (2), night (3)
- Interpolates sun position, colors, fog, exposure
- `sampleTod(t, state)` fills lighting state
- `setTodInstant(t)` for debug jumps

---

## Part 4: External Skills and References Analysis

### 4.1 VolumeCraft Building Configurator

**Repository:** `achrefelouafi/building-configurator-threejs`
**License:** MIT (fully usable)

**Applicable Techniques:**
1. **TSL Fresnel glazing** - custom Three.js Shading Language glass material
2. **Recessed 3D interiors** - floor slabs, ceilings, columns, partition walls
3. **GTAO post-processing** - with bilateral denoise
4. **Poly Haven HDRIs** - `kloofendal_48d_partly_cloudy_puresky`, `evening_road_01_puresky`, `qwantani_dusk_2_puresky`
5. **ambientCG textures** - Concrete034 for roofs, PavingStones128, Bricks051, etc.
6. **5-light rig** - for studio-quality architectural presentation

**Key Implementation Details:**
- Uses `THREE.WebGPURenderer` with WebGL2 fallback
- 3 architectural styles: Limestone, Brick Loft, Travertine
- 3 HDRI lighting presets: Golden, Day, Twilight
- Procedural botanical planters on terraces

**Direct Applicability to CURV:** High for HDRIs and texture sourcing patterns, medium for glazing (CURV already has sophisticated glass shader), low for TSL/WebGPU (CURV uses WebGL2).

### 4.2 Three.js Realistic Rendering

**Repository:** `davidllona/Threejs-realistic-rendering`
**License:** Not stated (inspect before copying code)

**Applicable Techniques:**
1. **PMREM from HDR** - proper HDR loading and environment setup
2. **Tone mapping** - ACES filmic with exposure control
3. **Shadow configuration** - proper shadow camera fitting

**Code Pattern:**
```javascript
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
rgbeLoader.load('environment.hdr', (texture) => {
  texture.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = texture;
});
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
```

**Direct Applicability to CURV:** High - this is exactly what CURV needs for IBL.

### 4.3 Realism Effects

**Repository:** `0beqz/realism-effects`
**License:** Not stated (requires investigation)

**Available Effects:**
1. **SSGI** - Screen-Space Global Illumination (heavy, being reworked in v2)
2. **TRAA** - Temporal Anti-Aliasing
3. **Motion Blur**
4. **HBAO** - Horizon-Based Ambient Occlusion
5. **SSR** - Screen-Space Reflections

**Performance Concerns:**
- SSGI is expensive and requires careful tuning
- TRAA needs `VelocityDepthNormalPass` overhead
- v2 branch has better performance but is WIP

**Direct Applicability to CURV:** 
- HBAO: Low priority (CURV already has GTAO + baked AO)
- SSR: Medium interest for glass reflections but expensive
- SSGI: Low priority for architectural exterior (overkill)
- TRAA: Low priority (CURV uses MSAA)

**Verdict:** Monitor v2 branch; don't add now due to performance cost.

### 4.4 Poly Haven Assets

**Website:** `polyhaven.com`
**License:** CC0 (verified in `02_asset_licences.md`)

**Recommended HDRIs for CURV:**
| Name | Use Case | Notes |
|------|----------|-------|
| `kloppenheim_06_puresky` | Clear daylight | Already in `modeling/renders/mobile/assets/hdri/` |
| `belfast_sunset_puresky` | Golden hour | Already in repo |
| `autumn_field_puresky` | Warm afternoon | Already in repo |
| `citrus_orchard_road_puresky` | Neutral outdoor | Candidate |
| `qwantani_dusk_2_puresky` | Twilight | From VolumeCraft |

**Recommended PBR Textures:**
| ID | Use | Resolution |
|----|-----|------------|
| Concrete034 | Exoskeleton, slabs | 2K-4K |
| Concrete048 | Architectural stone | 2K |
| PavingStones128 | Ground pavers | 2K |
| PavingStones142 | Already in repo | 2K |
| Asphalt026A/B/C | Roads | 2K |
| Metal049A | Mullions, frames | 1K |

**Already in Repo:** `modeling/renders/mobile/assets/hdri/` has 3 PureSky HDRIs (~17MB each). Paving stones textures exist in the modeling directory.

### 4.5 Three.js Skills Analysis

**threejs-materials-lighting (gamedev-skills):**
- Targets r188, covers physically-based lighting
- Key gotcha: intensities from pre-r155 tutorials are too dark (use 2-3 for key light)
- Color textures need `colorSpace = THREE.SRGBColorSpace`
- Verification script for lighting setup

**threejs-lighting (zocomputer):**
- Comprehensive light type reference
- Shadow camera fitting patterns
- IBL setup with HDRLoader and PMREMGenerator
- Performance tips: tight shadow frustums, limit light count

**threejs-postprocessing (CloudAI-X):**
- EffectComposer pass ordering: RenderPass → effects → SMAAPass → OutputPass → FXAAPass
- WebGPU/TSL pipeline reference (not applicable to CURV's WebGL2)
- GTAO setup for WebGPURenderer (CURV uses addon GTAO)

### 4.6 Blender Skills (arjun988/blender-skills)

**Coverage:** 95 skills across modeling, production, technical, pipeline
**Relevant Skills:**
- `hard-surface` - for exoskeleton refinement
- `materials` - PBR material setup
- `uv-workflow` - UV unwrapping best practices
- `export-pipeline` - GLB export optimization
- `texture-workflow` - Texture baking

**Usage:** These skills work with Blender MCP and can be invoked for asset preparation.

### 4.7 threejs-complete-set-of-skill (linegel)

**Coverage:** 27 skills for Three.js r185 WebGPU/TSL
**Relevant Skills:**
- `threejs-sky-atmosphere-and-haze` - procedural sky improvements
- `threejs-exposure-color-grading` - tone mapping and grading
- `threejs-scalable-real-time-shadows` - shadow optimization
- `threejs-ambient-contact-shading` - AO techniques

**Applicability:** Limited - targets WebGPU/TSL, CURV uses WebGL2.

---

## Part 5: Specific Techniques Applicable to CURV

### 5.1 High Priority: HDRI-Based IBL

**What to Implement:**
1. Load HDR environment maps using `RGBELoader` (or `HDRLoader` for r180+)
2. Generate PMREM with `PMREMGenerator.fromEquirectangular()`
3. Set `scene.environment` for all PBR materials
4. Optionally set `scene.background` for visible sky (or keep procedural sky)

**Files to Modify:**
- `web/src/lighting.ts` - add HDR loading, replace `fromScene()` with `fromEquirectangular()`
- `web/public/` - add HDR files (or reference from `modeling/renders/mobile/assets/hdri/`)

**Performance Consideration:** HDR loading adds ~17MB per HDRI. Consider:
- Load a single HDRI at startup
- Or: generate a lightweight procedural sky PMREM + keep a low-res HDRI for key reflections

### 5.2 High Priority: PBR Texture Integration

**Prerequisites:**
1. Ship UV0 on tower meshes (pipeline exists, needs lightmap decision)
2. Source CC0 textures from ambientCG/Poly Haven

**Implementation Path:**
1. Add `TEXCOORD_0` via `modeling/scripts/bake_lightmaps.py` UV0 pass
2. Load texture sets (albedo, normal, roughness, AO)
3. Modify `tower.ts` materials to use `map`, `normalMap`, `roughnessMap`
4. Keep procedural mottling as detail layer

**Target Surfaces:**
- Slab/concrete: Concrete034 or similar at 1m/texel
- Exoskeleton: paint/weathering normal + roughness variation
- Ground: tiling ground textures replacing canvas

### 5.3 Medium Priority: Glass Reflection Quality

**Current State:** Glass variant D is good but limited by:
- Sky-only reflections on mobile
- Single PMREM capture point for desktop
- No SSR

**Improvement Options:**
1. **Low-res city probe on mobile** - capture at 64px instead of none
2. **Multiple probe captures** - at different heights for parallax
3. **SSR from realism-effects** - expensive, evaluate carefully

**Recommendation:** Start with option 1 (mobile probe), measure impact.

### 5.4 Medium Priority: Vegetation Improvement

**Current Issues:**
- Spherical canopy (icosahedrons + noise)
- Single alpha mask for all trees
- Faked normals

**Reference Pattern (from VolumeCraft):**
- Procedural botanical sprig textures generated on canvas
- Multiple leaf-card variants in atlas
- Real normal directions

**Implementation Path:**
1. Create 4-8 leaf mask variants in one atlas
2. Vary canopy shape per tree type
3. Use real normals for better shading

### 5.5 Lower Priority: Post-Processing Enhancements

**Current:** GTAO (desktop), no bloom by default

**Potential Additions:**
1. **Subtle bloom** - for golden/dusk sky glow (currently disabled because it hazed the sky)
2. **Color grading LUT** - for cinematic look
3. **DOF** - for hero shots only

**Recommendation:** Keep post-processing minimal for performance. Consider bloom only for sunset/dusk times.

---

## Part 6: Recommended Asset Sources

### 6.1 HDRIs (All CC0)

| Source | Asset | Use |
|--------|-------|-----|
| Poly Haven | `kloppenheim_06_puresky` | Clear day |
| Poly Haven | `evening_road_01_puresky` | Golden hour |
| Poly Haven | `qwantani_dusk_2_puresky` | Twilight/dusk |
| Poly Haven | `citrus_orchard_road_puresky` | Neutral outdoor |
| Repo (exists) | `kloppenheim_06_puresky.hdr` | Already available at 17MB |
| Repo (exists) | `belfast_sunset_puresky.hdr` | Already available |
| Repo (exists) | `autumn_field_puresky.hdr` | Already available |

### 6.2 PBR Textures (All CC0)

**From ambientCG:**
| ID | Maps | Use in CURV |
|----|------|-------------|
| Concrete034 | Color, Normal, Roughness | Exoskeleton, slabs, roof |
| Concrete048 | Color, Normal, Roughness, AO | Alternative stone |
| PavingStones128 | Color, Normal, Roughness, AO | Podium pavers |
| Asphalt026A | Color, Normal, Roughness, AO | Road surfaces |
| Metal049A | Color, Normal, Roughness, Metalness | Mullion frames |
| Plaster001 | Color, Normal, Roughness | Interior walls |

**Already in Repo:**
- `modeling/exports/textures/PavingStones142_2K-JPG_*` - full PBR set

### 6.3 License Summary

| Source | License | Status |
|--------|---------|--------|
| ambientCG | CC0 1.0 | Usable, no attribution required |
| Poly Haven | CC0 | Usable, no attribution required |
| Botaniq | Royalty Free | **Not usable** for web shipping |
| Quixel/Fab | Fab Standard | Unverified, do not use |
| Sketchfab | Per-model | Requires per-model check |

---

## Part 7: Performance Considerations

### 7.1 Mobile Constraints

**Budget:** 90 draw calls, 400k triangles, 1.5 dpr max

**Current Usage:** 74-76 dc, 375-384k tris (near budget)

**Implications:**
- Cannot add significant new geometry
- Texture-based improvements are preferred over geometry
- Mobile should not load full-res HDRIs (use lower resolution or procedural)

### 7.2 Desktop Constraints

**Budget:** 200 draw calls, 1.5M triangles, 2 dpr max

**Current Usage:** 154 dc, 1.46M tris (some headroom)

**Implications:**
- Can add moderate texture overhead
- Can enable additional post-processing
- HDRIs are feasible at 2K resolution

### 7.3 Texture Memory Estimates

| Asset | Uncompressed RGBA | With KTX2/UASTC |
|-------|-------------------|-----------------|
| 2K albedo | 16 MB | ~4 MB |
| 2K normal | 16 MB | ~4 MB |
| 2K roughness | 16 MB (single channel packs to 4MB) | ~1 MB |
| 2K HDRI (equirect) | 24 MB (RGB float) | ~12 MB |

**Recommendation:**
- Use JPG/WebP for albedo (browser decompress to RGBA)
- Consider KTX2 for normal/roughness if performance issues arise
- Keep HDRIs as HDR format (required for IBL)

### 7.4 Load Time Considerations

**Current cold load:** 1.1-2.6s desktop, 1.7s mobile

**HDR Impact:** 
- 17MB HDRI adds ~1.3s on 100 Mbit/s
- Consider: smaller HDRI (1K = ~4MB), or async loading after tower appears

---

## Part 8: Architectural Constraints (DO NOT MODIFY)

The following are approved and must not be changed:

1. **Tower geometry** - 51,152 triangles, 9 meshes, proportions fixed
2. **Exoskeleton dimensions** - ring beam outset, depth per `curv_params.json`
3. **Floor-to-floor height** - 3.62m
4. **Glass grid** - mullion spacing 1.45m, floor pitch alignment
5. **Material naming** - `CURV_*` names in GLB map to runtime materials

**What CAN change:**
- Material properties (color, roughness, metalness, maps)
- Lighting setup (intensity, position, environment)
- Post-processing passes
- UV mapping (via Blender pipeline)
- Texture application

---

## Part 9: Summary and Recommendations

### 9.1 Immediate Actions (High Impact, Low Risk)

1. **Add HDRI loading to `lighting.ts`**
   - Use existing HDRIs from `modeling/renders/mobile/assets/hdri/`
   - Replace `fromScene()` with `fromEquirectangular()` for environment
   - Keep procedural sky for visible background

2. **Enable mobile city probe at low resolution**
   - Currently desktop-only due to `!q.mobile` check
   - Add 64px probe for mobile glass reflections

3. **Review and merge UV0 pipeline**
   - Prototype exists, validated
   - Resolve lightmap difference decision
   - Enables all future texture work

### 9.2 Near-Term Actions (High Impact, Medium Effort)

4. **Integrate concrete PBR textures**
   - After UV0 ships
   - Start with exoskeleton (highest visibility)
   - Use ambientCG Concrete034

5. **Ground texture replacement**
   - Replace canvas textures with tiling PBR
   - Use existing UV coordinates (PlaneGeometry has default UVs)

### 9.3 Evaluation Required

6. **Glass SSR** - measure performance impact of realism-effects SSR
7. **Vegetation overhaul** - significant effort, may defer
8. **KTX2 compression** - requires installing KTX-Software tooling

### 9.4 Not Recommended

- **SSGI** - too expensive for architectural exterior, overkill
- **WebGPU migration** - large undertaking, not needed for visual quality
- **Geometry changes** - constrained by architectural approval

---

## Appendix A: File Locations Quick Reference

| Component | Path |
|-----------|------|
| Tower materials | `web/src/tower.ts` |
| Lighting system | `web/src/lighting.ts` |
| Glass shader | `web/src/tower.ts`, `web/src/glazing.ts` |
| Baked light | `web/src/bake.ts` |
| Quality config | `web/src/config.ts` |
| FX switches | `web/src/fx.ts` |
| Blender pipeline | `modeling/scripts/bake_lightmaps.py` |
| GLB processor | `modeling/scripts/make_lm_glb.mjs` |
| Existing HDRIs | `modeling/renders/mobile/assets/hdri/` |
| Existing textures | `modeling/exports/textures/` |
| Previous research | `docs/exterior-realism/` |

## Appendix B: Commands for Testing

```bash
# Build and preview web
cd web && npm run build && npm run preview

# Run tests
cd web && npm test

# Capture screenshots
cd web && node tools/cams.mjs http://127.0.0.1:4173/ <outDir> --tods=0,1,2 --views=hero,glass_close,exo_close

# Validate GLB
npm run glb:validate -- web/public/models/curv_lm.glb

# Check environment
npm run env:check
```

## Appendix C: External Repository Links

- VolumeCraft: https://github.com/achrefelouafi/building-configurator-threejs
- Realism Effects: https://github.com/0beqz/realism-effects
- Realistic Rendering: https://github.com/davidllona/Threejs-realistic-rendering
- Blender Skills: https://github.com/arjun988/blender-skills
- Three.js Skills Pack: https://github.com/linegel/threejs-complete-set-of-skill
- Poly Haven: https://polyhaven.com/
- ambientCG: https://ambientcg.com/

---

*Report generated as part of CURV ArchViz Upgrade research phase.*
