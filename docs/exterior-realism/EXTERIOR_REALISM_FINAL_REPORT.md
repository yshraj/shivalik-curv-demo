# Exterior realism: final report (this milestone)

Written for: the project owner and the engineers who continue the work.

## Summary

| Workstream | Status |
|---|---|
| Glass C and D | Implemented, captured, default kept at `d`. Weak selection. |
| UV0 for slab and exoskeleton | Pipeline done, validated (0 validator errors, normals unchanged). Not shipped: lightmap decision pending. |
| Lightmap reproducibility | CPU bake bit-identical across two runs. Shipped atlas not reproduced. |
| Concrete textures | Blocked by UV0. Not integrated. |
| Performance | Not re-measured for this change (glass change is per-pixel, UV0 not shipped). |
| Full test suites | Not run in this session. |
| Mobile | Not checked for this change. |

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

## Evidence

- Glass contact sheet: `docs/exterior-realism/glass_variants/contact_sheet_a_b_c_d.jpg` (variants a, b, c, d and Cycles day reference; views glass_close, exo_close, hero; day, golden, dusk where rendered).
- Glass golden crop: `docs/exterior-realism/glass_variants/crop_golden_a_b_c_d.jpg`.
- UV0 normal check, lightmap hashes, and atlas difference: `UV0_SLAB_EXOSKELETON.md`.

## Test results

- `npx tsc --noEmit` (web): pass.
- `npm run build` (web): pass.
- `validate_glb.mjs` on candidate UV0 GLB: 0 errors, 0 warnings.
- Normal correspondence, tolerant and exact: pass, max 0.050°.
- Bake determinism, two CPU runs: bit-identical GLB and WebP.
- Not run: Playwright web suite, mobile suite, cross-browser, interrupted download, context loss, long interaction, physical devices.

## Performance

- Not measured for c/d or for the candidate GLB. Glass change is in the same fragment shader as b, with a few extra arithmetic ops and no new texture or pass.
- Candidate GLB: 557 KB vs 399 KB shipped, because of UV0 and 16-bit texcoords. Draw calls and triangle count unchanged.

## Remaining limitations

1. Lightmap decision. The candidate differs from the shipped atlas (mean 4.1 levels). It needs an on-screen check. Choose: ship it, or find a way to keep the shipped atlas.
2. Concrete textures blocked until UV0 is served.
3. Glass selection is weak. The reviewer comparison the brief asked for is not done.
4. Dusk glass near black on lower floors for b, c, d. Not fixed.
5. No mobile check for glass c/d.
6. Full test suites not run.
7. KTX2 not evaluated (`toktx`, `basisu` not installed).
8. Shipped lightmap source still unknown.

## Recommended next work

1. On-screen check of the candidate atlas at hero, glass close, and exo close, against the shipped one. Then decide.
2. Reviewer pass on glass a/b/c/d at golden and dusk. Decide whether d is still the default.
3. Measure c/d on mobile at 390×844.
4. Once UV0 ships: concrete integration per `CONCRETE_TEXTURE_INTEGRATION.md`.
5. Full web and mobile test suites.

## Reproduce

```sh
cd /Users/yash.d/code/shivalik-curv
cd web && npx tsc --noEmit && npm run build
cd ..
# lightmap + UV0 candidate, reproducible CPU bake (into a scratch directory)
sh modeling/scripts/bake.sh /path/to/scratch/bake
node modeling/scripts/validate_glb.mjs /path/to/scratch/bake/curv_lm.glb
# normal correspondence on the candidate (reference = lightmap-only export; regenerate with bake_lightmaps.py)
node modeling/scripts/uv0_normal_diag.mjs <lightmap_only_tmp.glb> /path/to/scratch/bake/curv_lm.glb --tolerant
# glass captures (dev server on port 4231)
cd web && node tools/cams.mjs http://127.0.0.1:4231/ <out> --set=benchmark --tods=0,1,2 --views=glass_close,exo_close,hero --q=glass=c
```
