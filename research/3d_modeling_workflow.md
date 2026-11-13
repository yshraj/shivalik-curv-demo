# CURV 3D Modeling Workflow (short guide)

Pipeline: **References -> Geometry analysis -> Procedural Blender -> Materials -> Lighting -> Cameras -> GLB export -> Validation -> Three.js integration**.

Everything is regenerated from `modeling/params/curv_params.json` by headless Blender. Never edit the model by hand; edit params or scripts and re-run.

| # | Step | Input | Tool / command | Output |
|---|---|---|---|---|
| 0 | Env check | - | `npm run env:check` | Blender 5.2.2, glTF, Cycles OK |
| 1 | Research | `research/*` | read | facts + confidence |
| 2 | Parameters | facts | edit `modeling/params/curv_params.json` | tagged params (unknown = `null`) |
| 3 | Geometry | params | `Blender -b --factory-startup --python modeling/scripts/gen_geometry.py -- --params ...` | `modeling/blend/curv.blend` (script to be written) |
| 4 | Materials | blend | `scripts/materials.py` (Principled only, `CURV_*` names) | materials assigned |
| 5 | Lighting + cameras | blend | `scripts/lighting.py`, `scripts/cameras.py` (ortho cams matching ELEV and plans) | calibration renders |
| 6 | Calibrate | renders vs ELEV/P00/P16/P33/d105/c040/d133/d134 | overlay in `modeling/renders/` | deltas in `modeling/reports/` -> adjust params |
| 7 | Export | blend | `bpy.ops.export_scene.gltf` (GLB, static, yup, no cams/lights) | `modeling/exports/curv.glb` |
| 8 | Validate | glb | `npm run glb:validate modeling/exports/curv.glb`; `npm run glb:inspect` | 0 errors, tris, draw calls, size |
| 9 | Optimize | glb | `npm run glb:optimize in.glb out.glb` (Draco/meshopt, texture cap) | web-ready GLB |
| 10 | Integrate | optimized GLB | R3F + drei (later phase) | website |

## Independent knobs (all in params)
height / floor count / floor-to-floor, plate ellipse + chord, total rotation + easing + direction, lateral offset + direction, exoskeleton (columns, beam, member), core, atrium, glass, materials/colours.

## Rules
- Unknown stays unknown (`null`); estimates are tagged low/med and listed in the calibration report.
- Core and atrium never rotate; only the perimeter ring does.
- Do not model beyond the sources (no invented podium or facade details).
- Principled BSDF only; metallic 0 or 1; no custom shader nodes (glTF-safe).
- Naming: `CURV_<part>_<index>`; collections `CURV_Structure/Facade/Core/Atrium/Roof/Site`.
- Reference images are copyrighted: use for calibration only, never export or ship them.

## Gate before website phase
GLB validates with 0 errors; silhouette and plan overlays within recorded tolerance; size/tri budget met; every estimate documented.
