# V2 architectural refinement report

Reconstruction from INI drawings/renders. Not as-built. V1 assets untouched (`shivalik_curv_v1*`, `phase2_report.md`, `curv_params_v1_final.json`).

## What was wrong in V1 and why (source of each mismatch)
| V1 symptom | Real cause | V2 fix |
|---|---|---|
| Tower widened monotonically toward top | Rotation ran 0 -> +38 deg. Plans P00/P16/P33 show plate axis ~ +20 deg (N tip toward E) at ground, ~0 at P16, mirrored at top. Rotation is symmetric about mid-height | `twist.base_offset_deg = -19`, total 38, ccw going up. Waist now at ~floor 19 (model narrowest row = 69.6 m; drawing waist ~ floor 20) |
| Silhouette shifted wrong | Lean 22 m (architect quote) not reproducible. East-elevation edges + plan centre drift give 7-8 m south | lean 7.8 m, direction 270 (south), provisional |
| Floor heights | Used estimate 3.55/7.0. ELEV level labels (blurry) give 3.62 and ~4.15, terrace slab at level 32, building ~121.5 m | ftf 3.62, ground 4.15, 32 slabs + terrace, plant screen 5.1 m |
| Core wedges shrunk to 25% | V1 forced a fit with a wrong, symmetric 0-38 deg twist and swapped atrium axes. Cores were also modelled as trapezoids | Cores = triangles traced from P16 (apex outward), atrium landscape rect 16.6 x 13.2 (E-W x N-S, v1 axes swapped). No shrinking: min clearance to rotated plates N core 0.81 m (level 32), S 4.13 m, atrium 3.28 m (`v2_core_fit.json`) |
| Plate size | Silhouette fit: west semi 24.7, east semi 14.6, length 72 | in params, conf = fit |

Fit method: `fit_silhouette.py` least-squares of plate outline + rotation + lean against east and north silhouettes of drawing 006 (rms ~0.97 sigma, ~0.3 m). Rotation sign cannot be derived from silhouettes alone (both signs fit within 12% cost); chosen from plan overlays (P00 tip NE, P33 tip NW). A circular-segment outline (west arc fixed, chord rotating) was tried (`fit_segment.py`): marginally better silhouette fit but mismatches P16/P33 plan outlines, so rejected.

## Elevation comparison (model vs drawing, `modeling/renders/v2/compare/`)
Mean edge error east: left -0.78 m, right +0.41 m, width +1.2 m. North: left -0.77 m, right +0.62 m, width +1.4 m. Worst single-row error 1.6 m (L), 3.9 m (east right edge near base, ground-floor canopy). Model height to top of plant screen 121.6 m vs drawing ~121 m. Files: `overlay_{east,north}.png`, `sidebyside_{east,north}.png`, `elevation_discrepancy.md`, `elevation_summary.json`. Renders also exist for south and west (no drawing supplied to overlay).

## Remaining differences (not fixed)
1. Drawing's west (curved) edge is constant in the north view; model's west edge bows ~0.6 m because plate is a rotating ellipse, not a fixed concentric arc + rotating chord. Plans suggest a more complex outline.
2. Fin fan on NE side at upper floors, curved spine wall, ground-level retail ring: not modelled.
3. Facade bays: drawing has ~9 wide bays with fine mullions and thick spandrels; model has uniform ring beams + 22 columns + glass. Frame section sizes estimated.
4. Central core seam band (diagonal stripe in north view) only partially reproduced via fixed core showing through glass.
5. Level labels in the drawing are blurry; heights are medium-low confidence.
6. Lean direction, twist direction: provisional. Lean magnitude: fit (7-10 m), contradicts architect quote 20-25 m.

## Parameter status (curv_params_v2.json)
- Verified/corroborated: G+31 levels, ~120 m, 107 m atrium (capped by roof at z=118.4 in model), fixed core+atrium.
- Measured from plans: atrium size/centre, core triangles (low-med).
- Fit to drawing: plate semi-axes/length, rotation start/total, lean magnitude.
- Provisional: twist direction, lean direction, rotation profile (linear).
- Estimated: slab 0.4, frame/member sizes, glass colour/opacity, podium/canopy/ramp.

## GLB review
| file | size | validator | tris | draw calls |
|---|---|---|---|---|
| v2.glb | 2.44 MB | 0 err / 0 warn | 59,648 | 145 |
| v2_optimized.glb (Draco, no palette, no simplify) | 161 KB | 0 err (6 info) | 59,648 | 5 |
| v2_web.glb (basements/pad stripped, joined, Draco) | 157 KB | 0 err | 57,684 | 8 |
| v2_environment.glb (ground plane + road, isolated) | 3 KB | - | - | - |

First optimization attempt used gltf-transform `palette` which merged materials into PaletteMaterial001-005; discarded. Final optimized file keeps 8 original materials.
Fresh-Blender re-import of original vs optimized, same ortho + perspective camera: silhouette xor 69 px of 355k (0.02%), mean RGB difference 0.28/255 (ortho), 0.09/255 (persp); object names/transforms/scale (90 x 110 x 133 m incl. pad and basements) and orientation identical. Images: `renders/v2/glbcheck/`. Normals checked visually (no faceting/inversion).
Ground plane no longer in tower GLBs (separate `Environment` collection/GLB; stays in blend).

## Deliverables
`modeling/blend/shivalik_curv_v2.blend`, `modeling/exports/shivalik_curv_v2{,_optimized,_web,_environment}.glb`, scripts (`gen_geometry.py`, `build_scene.py`, `cameras.py`, `fit_silhouette.py`, `fit_segment.py`, `compare_elevations.py`, `render_glb.py`, `make_web_glb.mjs`), `curv_params_v2.json`, renders in `modeling/renders/v2/` (4 elevations N/E/S/W; perspectives three_quarter, rear_perspective, birdseye, ground_approach; comparisons).
