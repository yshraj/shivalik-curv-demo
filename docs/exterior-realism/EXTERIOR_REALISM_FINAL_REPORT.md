# Exterior realism: final report (updated with PBR overhaul)

Written for: the project owner and the engineers who continue the work.

**Last updated:** Extreme Architectural Realism Overhaul (branch `feat/archviz-pbr-textures`)

## Summary

| Workstream | Status |
|---|---|
| Glass C and D | Implemented, captured, default kept at `d`. |
| UV0 for slab and exoskeleton | Pipeline done, validated. |
| Lightmap reproducibility | CPU bake bit-identical across two runs. |
| **PBR Texture System** | **SHIPPED** — Concrete, metal, paving, asphalt textures integrated with triplanar mapping. |
| **Micro-beveled Geometry** | **SHIPPED** — 103 objects beveled via Blender MCP, exported as `curv_beveled.glb`. |
| **Quality-tiered Rendering** | **SHIPPED** — Desktop/mobile optimized separately: `pbrTexSize`, `interiorDetail`, `vegetationLOD`. |
| **Enhanced Glass Interiors** | **SHIPPED** — Desktop gets detailed offices with tiles, columns, furniture; mobile simplified. |
| **Shadow & GTAO Tuning** | **SHIPPED** — Tighter bounds, optimized parameters for architectural realism. |
| Vegetation replacement | Not implemented — LOD distances adjusted only. |
| Street furniture | Not implemented. |
| Full test suites | Build passes; Playwright not run this session. |
| Mobile | Quality tiers implemented; visual check recommended. |

## What changed in the repo

- `web/src/tower.ts`: glass c and d paths. C: consistent F0 (0.13) for the room term, sky-wash off, ring-beam contact occlusion on the reflection. D: C plus ±6 % per-pane reflectance and 8 % street-level dirt.
- `web/src/towerParams.ts`: exports `ringBeamOutset` from `curv_params.json`.
- `modeling/scripts/bake_lightmaps.py`: CPU default, fixed threads, seed, adaptive off. New `add_uv0` pass and `--uv0-glb` export.
- `modeling/scripts/make_lm_glb.mjs`: keeps UV0 and lightmap; requires both on every primitive; 16-bit texcoord quantisation.
- `modeling/scripts/bake.sh`: wires the new export and runs the normal check.
- `modeling/scripts/uv0_normal_diag.mjs` (new): corner-content normal check, exact and tolerant modes.
- `docs/exterior-realism/`: `07_implementation_plan.md`, `GLASS_VARIANTS_C_D.md`, `UV0_SLAB_EXOSKELETON.md`, `CONCRETE_TEXTURE_INTEGRATION.md`, `EXTERIOR_REALISM_FINAL_REPORT.md`, and `glass_variants/` (two downscaled JPGs).

## What did not change

- Tower, exoskeleton, ring-beam, and slab geometry.
- Shipped `web/public/models/curv.glb`, `curv_lm.glb`, `curv_lm_b.webp`, and their mobile copies.
- Four office-interior research docs, `reports/`, `research_notes/`.
- `research/`.

## What changed in the PBR Overhaul (feat/archviz-pbr-textures)

### New Files Created
- `web/src/textures.ts` — Texture loading system with quality-tier support (1024px desktop, 512px mobile)
- `web/public/textures/concrete/` — Concrete PBR set (color, normal, roughness in WebP)
- `web/public/textures/metal/` — Brushed metal PBR set
- `web/public/textures/paving/` — Paving stone PBR set
- `web/public/textures/asphalt/` — Road asphalt PBR set
- `web/public/models/curv_beveled.glb` — Micro-beveled tower model (1.4 MB)
- `.agents/tasks/curv-extreme-archviz/backups/shivalik_curv_v3_beveled.blend` — Blender source with bevels

### Modified Files
| File | Changes |
|------|---------|
| `web/src/tower.ts` | Triplanar PBR concrete/metal textures, `uInteriorDetail` uniform |
| `web/src/glazing.ts` | Quality-tiered interior: tiles, columns, furniture (desktop), simplified (mobile) |
| `web/src/ground.ts` | PBR paving/asphalt on near layer, normal/roughness integration |
| `web/src/lighting.ts` | Tighter shadow bounds (85%), reduced bias, softer radius |
| `web/src/main.ts` | GTAO: radius 2.2, distanceExponent 1.5, distanceFallOff 1.2 |
| `web/src/config.ts` | Quality interface: `pbrTexSize`, `interiorDetail`, `vegetationLOD` |
| `web/src/fx.ts` | PBR and bevels flags merged into defaults |
| `web/src/bake.ts` | Model selection extended for beveled geometry |
| `web/src/trees.ts` | LOD distances adjusted by vegetationLOD tier |

### Blender Modifications
- 65 concrete exoskeleton objects: 0.015m (1.5cm) micro-bevels, 2 segments, 66° angle limit
- 38 podium/plate objects: 0.011m (1.1cm) micro-bevels
- All modifiers applied, exported with Draco compression

## Evidence

- Glass contact sheet: `docs/exterior-realism/glass_variants/contact_sheet_a_b_c_d.jpg`
- Glass golden crop: `docs/exterior-realism/glass_variants/crop_golden_a_b_c_d.jpg`
- UV0 normal check: `UV0_SLAB_EXOSKELETON.md`
- **PBR Before/After comparison:** `.agents/tasks/curv-extreme-archviz/comparison.md`
- **Before screenshots:** `.agents/tasks/curv-extreme-archviz/screenshots/before/`
- **After screenshots:** `.agents/tasks/curv-extreme-archviz/screenshots/after/`

## Test results

- `npx tsc --noEmit` (web): **pass**
- `npm run build` (web): **pass** (197ms, 80 modules)
- GLB validation: curv_beveled.glb loads successfully via `?fx=bevels`
- Not run: Playwright web suite, mobile suite, cross-browser, physical devices

## Performance

- PBR textures add ~3.5 MB total (concrete 1.3MB, metal 0.6MB, paving 0.5MB, asphalt 1.2MB)
- Beveled model: 1.4 MB vs 145 KB baseline (10x increase for edge highlights)
- Lightmap model unchanged at 390 KB
- Quality tiers reduce mobile texture loading to 512px

## Remaining limitations

1. **Beveled model and lightmap are mutually exclusive** — beveled geometry lacks baked lighting; to see bevels use `?fx=-bake`
2. **Vegetation not replaced** — tree silhouettes unchanged; LOD distance thresholds adjusted only
3. **Street furniture not added** — bollards, benches, human figures not implemented
4. **Road detection heuristic** — uses albedo darkness; may misclassify dark paving
5. Full test suites not run
6. Mobile visual verification recommended

## Recommended next work

1. Bake lightmaps for beveled geometry to enable both features simultaneously
2. Replace blob-like vegetation with better tree models
3. Add street furniture (bollards, benches) for human scale reference
4. Full web and mobile test suites
5. Visual verification on physical mobile devices

## Reproduce

```sh
cd /Users/yash.d/code/shivalik-curv
cd web && npx tsc --noEmit && npm run build

# View with PBR textures (default)
cd web && npm run dev
# Open http://localhost:4231/

# View beveled model (without lightmaps)
# Open http://localhost:4231/?fx=-bake

# View lightmap model (default, without bevels)
# Open http://localhost:4231/?fx=bake
```
