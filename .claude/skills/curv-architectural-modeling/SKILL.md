---
name: curv-architectural-modeling
description: Project knowledge and workflow for procedurally reconstructing the Shivalik CURV tower (GIFT City, Gandhinagar) in Blender via Python and exporting a validated GLB for Three.js. Use when generating, adjusting, calibrating, exporting or validating the CURV exterior model, or when anyone asks what is verified vs estimated about CURV geometry. Not for website/React code.
---

# CURV Architectural Modeling

Project-specific. General Blender/glTF mechanics live in the `blender-web-pipeline` skill; Three.js in `threejs-webgl`. Do not copy general advice here.

## Source of truth
1. `research/project_facts.md` - facts with confidence tags and disputed values.
2. `research/architectural_analysis.md` - geometry analysis + blueprint.
3. `modeling/params/curv_params.json` - machine-readable parameters. **All generation reads this file. Never hard-code numbers in scripts.**
4. References: `research/references/` (index in `research/image_inventory.md`).

If a value is not in these files, it is unknown. Do not invent it: add it to `curv_params.json` with `"value": null` and `conf: "unknown"`, or ask.

## Verified vs estimated (summary - details in params file)
| Item | Status |
|---|---|
| G+31 levels, 4 basements | corroborated (RERA relay + INI) |
| Height 117-120 m (use 118) | corroborated; **190 m rejected** |
| Lean 20-25 m | architect-stated |
| Total twist ~38 deg (~1.2 deg/floor) | **our interpretation**; "38 per floor" is impossible |
| Core + atrium fixed; perimeter ring rotates | read from plans P00/P16/P33 (med-high) |
| Atrium 107 m (170 m label = typo) | high |
| White exoskeleton, dark blue-grey glass | high (qualitative); glass spec unpublished |
| Floor-to-floor 3.7 m, plate ~40x45 m, slab/member sizes, twist direction, lean direction | **estimates / unknown** |

All references are renders/drawings: no photo of the built tower exists in the library. Never describe the model as "as-built".

## Conventions
- Units metres, Blender Z-up, glTF export Y-up (`export_yup=True`). Origin = core centroid at ground-floor level. +X = east (chord side), +Y = north.
- Object names: `CURV_<part>_<index>` (e.g. `CURV_Plate_012`, `CURV_Frame_Ring`, `CURV_Core_N`). Collections: `CURV_Structure`, `CURV_Facade`, `CURV_Core`, `CURV_Atrium`, `CURV_Roof`, `CURV_Site`.
- Materials (Principled BSDF only, glTF-safe): `CURV_Frame_White`, `CURV_Glass`, `CURV_Slab`, `CURV_Core`, `CURV_Roof`, `CURV_Accent_Warm`, `CURV_Ground`. Metallic is 0 or 1.
- Blender 5.x: Principled BSDF v2 - some inputs (e.g. `Weight`, `Subsurface IOR`) are not reachable by string key; verify input names in 5.2 before scripting.

## Geometry approach
Per plate i (0..N-1): D-shaped outline -> rotate by `total_rotation * ease(i/(N-1))` about the core axis -> translate by `lean_total * ease(i/(N-1))` along lean direction -> slab. Core and atrium are extruded **straight** and never rotate. Exoskeleton (v5): columns stand at the angles in `exoskeleton.column_angles_deg`, read off the 16th-floor plan. They run along the whole west curve and the east side; the only frameless glazing is a narrow strip at each tip (`glazed_tips_deg`). Earlier versions read a wide frameless "spine" on the west curve from c012; that was wrong. One open storey of frame stands above the roof slab (`roof.open_crown`), and the core stops at that slab. Columns are carried on ring points per plate; members connect point k on plate i to k on plate i+1; ring beam along each plate outline. Glass inset behind frame. No extra diagonals (none visible in sources). Prefer one generator script that builds from params; use instancing/linked data and merge by material to keep draw calls low.

## Workflow (headless, regenerable)
1. Edit `modeling/params/curv_params.json` (or an override file).
2. `Blender --background --factory-startup --python modeling/scripts/<generator>.py -- --params ... --out modeling/blend/curv.blend`.
3. Material/lighting/camera scripts are separate, idempotent steps.
4. Export GLB via `bpy.ops.export_scene.gltf` (static: animations off, cameras/lights off, apply modifiers).
5. `npm run glb:validate modeling/exports/curv.glb`, then `npm run glb:optimize`/Draco if needed.
6. Calibration: compare orthographic renders against ELEV, P00/P16/P33, and renders d105/c040/d133/d134 (`calibration_targets` in params). Record deltas in `modeling/reports/`.

## Export requirements
Static mesh, single GLB, PBR only, no custom shaders, no baked lights, <= ~5 MB target / <= ~200k tris for exterior-only (adjust with the website team), Draco/meshopt optional via gltf-transform, textures <= 2048 px, all objects named, no unapplied scale/rotation.

## Validation checklist
- [ ] glTF-Validator: 0 errors.
- [ ] Silhouette overlay vs ELEV (both axes) within tolerance noted in report.
- [ ] Plans at floors 0/16/31 overlay P00/P16/P33 (core fixed, ring moved).
- [ ] 3/4 views match reference renders for lean side and waist.
- [ ] Bay count ~9 across x ~32 high.
- [ ] Triangle count, draw calls, file size recorded.
- [ ] Every estimated parameter still flagged in params; no unknown promoted to fact.
- [ ] Naming/collections/materials as above.

## Hard rules
No website code in this phase. Do not modify `research/`. Do not substitute generic twisted-tower geometry for missing detail. Images are copyrighted: never ship reference images or re-host them.
