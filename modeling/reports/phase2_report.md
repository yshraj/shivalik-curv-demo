# Phase 2 report - procedural CURV exterior (v1)

Reconstruction from renders/drawings. Not as-built.

## Outputs
- Scripts: `modeling/scripts/{gen_geometry,materials,lighting,cameras,build_scene,audit_glb}.py`
- `modeling/blend/shivalik_curv.blend`
- `modeling/exports/shivalik_curv_v1.glb` (2.35 MB), `shivalik_curv_v1_optimized.glb` (158 KB, gltf-transform optimize + Draco; not re-tested in a viewer)
- Renders `modeling/renders/`: 6 cameras (daytime) + three_quarter at golden_hour, sunset, blue_hour, night. Iteration renders in `iter1/ iter2/ iter5/`.
- Rebuild: `Blender -b --factory-startup --python modeling/scripts/build_scene.py -- --iter 5 --light daytime --cams ... --render modeling/renders/ --blend ... --glb ...`

## Checks
- glTF-Validator: 0 errors, 0 warnings. 143 draw calls, 57,764 tris, 87,916 verts, 10 materials, 0 textures, 0 animations.
- Re-import in fresh Blender: 143 meshes, no empties, no cameras/lights, height 118 m (Z). Bbox X/Y = 1200 m because of the ground plane (Environment); shrink or exclude it before web use.
- Draw calls 143: per-level objects kept separate by request; merge by material for web.

## Verified vs estimated
- Verified-ish: G+31, ~118 m, 107 m atrium (capped at roof by script: top z=116), fixed core/atrium, plate ~38x72 m (measured from INI plans), atrium ~16.8x11.8 m.
- Estimated: floor-to-floor 3.55 m, ground 7 m, slab 0.4 m, member sizes, core wedge dims, outline shape (two half-ellipses; fin fan omitted), glass colour/opacity, podium/canopy/ramp, basements (below grade, not visible).
- PROVISIONAL / unverified: twist direction (ccw), lean direction (south), twist profile (linear), lean magnitude 10 m (architect says 20-25; ELEV drawing shows ~10 m).

## Known mismatches vs ELEV drawings
1. North view: model widens toward top; drawing has near-constant width with waist near floor 20. Monotonic 38 deg twist cannot make it. Try `twist.profile=custom`.
2. Fixed core wedges shrunk to ~25% of traced size so they stay inside rotated plates. Real plan geometry likely differs (plate outline/fin fan).
3. No diagonal/seam facade pattern from reference, no feature band, no terrace/louvre detail beyond a simple plant screen.
4. Exposure/glass opacity tuned by eye; night render has no interior/emissive lighting.
5. Nominal 107 m atrium from level 3 exceeds roof; capped.

## Next
Fit rotation profile + lean to ELEV silhouettes, trace real core/outline from plans, add overlay comparison, merge-by-material export for web.
