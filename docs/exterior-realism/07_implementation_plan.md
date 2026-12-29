# 07. Implementation plan: glass C/D, UV0, concrete

Written for: the engineers and reviewers who continue this work.

This plan was written after the first code changes, not before. The order below is the order that was followed. Decisions are updated at the end.

## Order

1. UV0: diagnose normal mismatch, fix in the bake pipeline, validate. Start background CPU bakes.
2. Glass C and D: implement, capture a/b/c/d at day, golden, dusk, select a default.
3. Concrete: blocked until UV0 is shipped. Keep behind a dev flag if started.
4. Final report and docs, commit, merge into `main` without push.

## Decisions

- Normal check: corner-content matching, not vertex index (see `UV0_SLAB_EXOSKELETON.md`).
- UV0 is planar per face, not cylindrical. Cylindrical UV collapses on horizontal faces (ring-beam tops, soffits).
- CPU bake is the reproducible reference. Fixed 14 threads, seed 0, adaptive off.
- Production lightmap is not replaced until the candidate is compared on screen.
- Glass default is `d` (no change from the prior default). Selection is weak, see `GLASS_VARIANTS_C_D.md`.
- Beam occlusion strength and decay length come from `curv_params.json` (outset, depth). Geometry is not changed.
- Commit trailer: `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.

## Constraints kept

- No geometry change to the tower, exoskeleton, or ring beams.
- No edit to `research/`.
- Four office-interior docs and `reports/`, `research_notes/`: untouched and not staged.
- No gltf-transform decode with uncompressed write on `curv_lm.glb`.
- No `toktx` or `basisu`.
- No push, no deploy.
