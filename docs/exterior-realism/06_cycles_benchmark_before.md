# 06. Cycles benchmark of the current asset (before any change)

Date: 2026-12-29. Branch `exterior-realism`, base commit `3fc619b` (nothing in the asset or the web renderer had been changed when these images were made).

## What was rendered

- Source model: `web/public/models/curv.glb` imported unchanged into Blender 5.2.2 (9 meshes, 51,152 triangles). No geometry was edited, regenerated or re-exported. The model is byte-identical to the shipped `curv.glb`.
- Script: `modeling/scripts/cycles_benchmark.py` (reproducible, headless). Cameras: `modeling/benchmark/cameras.json`, shared with the browser capture tool `web/tools/cams.mjs --set=benchmark`, so Cycles and Three.js use identical positions, targets and vertical FOV (16:10).
- Renderer: Cycles, Apple M4 Pro GPU (Metal), 3840 x 2400, 256 samples with adaptive sampling (threshold 0.01), OpenImageDenoise, 24 bounces, 64 transparent bounces, indirect clamp 10, fixed seed 7. Render time per view: hero 70 s, glass close 139 s, exoskeleton close 149 s, ground level 82 s, neighbours 79 s, aerial 116 s (about 10 minutes for six 4K views).
- Light: Blender multiple-scattering sky (physical sun disc 0.545 degrees, aerosol density 2.2 for the Gujarat haze), sun azimuth 228 and elevation 42, the same as the web's `day` time of day (`web/src/tod.ts`). Cycles `sun_rotation` equals the compass azimuth (checked by rendering the sky and locating the sun). No HDRI was used for this baseline; the sky is analytic. Exposure -4 EV, AgX view transform, no look.
- Site: roads, footways and neighbouring footprints extruded from `web/src/site/site_data.json` (OpenStreetMap, ODbL). Neighbour height comes from the data (`height` tag or levels x 3.6 m). The ground is a flat plane. There are no trees, people or cars in the Cycles scene.
- Materials: the GLB's material names are mapped to physically plausible Cycles materials. These are **my benchmark assumptions**, not facts about the real building:
  - `CURV_Glass`: thin coated architectural glass. A mix of a tinted transparent BSDF (RGB 0.11, 0.17, 0.21) and a glossy BSDF, weighted by Fresnel (IOR 1.52) times 0.78 plus 0.18. That puts normal-incidence reflectance at about 22 percent, rising to 100 percent at grazing angles. No refraction.
  - `CURV_Frame_White`: off-white concrete (albedo 0.80), roughness 0.55, procedural noise tone and bump.
  - Slab, core, roof, paving: grey concrete with the same procedural treatment. Dark metal: metallic 1, roughness 0.42.
  - Asphalt: albedo 0.045, roughness 0.88. Neighbours: concrete bands and dark windows by world height and wall run.
- Time of day: day only for the baseline.

Files (git-ignored, in `deliverables/exterior-realism/benchmark/before/`): `cycles_<view>_day.png` (3840 x 2400, 16 bit), `three_<view>_day.png` (1440 x 900, the production desktop viewport, DOM overlays hidden), `compare_<view>_day.jpg` (side by side), `bench_before.blend`, `render.log`, `cycles_log_day.json`.

## The six fixed cameras

| # | View | Position (three.js, m) | Target | FOV |
|---|---|---|---|---|
| 1 | hero | 150, 70, 190 | 0, 58, 0 | 38 |
| 2 | glass_close | 34, 40, 46 | 0, 52, 0 | 34 |
| 3 | exo_close | 60, 52, 62 | 8, 54, 8 | 26 |
| 4 | ground_tower | 62, 1.7, 100 | 0, 40, 0 | 58 |
| 5 | neighbours | 330, 90, 330 | 10, 35, 0 | 48 |
| 6 | aerial | 300, 280, 340 | 0, 20, 0 | 42 |

## What the comparison shows

Same camera, same sun, same tower geometry. The Cycles render is a plain physically based material assignment with no textures at all, no vegetation and a flat ground, and it still reads as more architectural than the Three.js frame in the facade views. That is the key evidence for the question "where does the gap come from".

1. **Asset geometry is not the main gap.** The exoskeleton in Cycles has real depth: ring beams stand proud of the glass, cast soft shadows on it and leave a dark recess between beam and glass (`cycles_glass_close_day.png`). The same geometry in Three.js reads flat because it has no ambient occlusion, no contact shadow onto the glass and no surface response. The geometry is approved and stays unchanged. It is good enough.
2. **Glass material and reflection are the largest gap.** Three.js glass is a saturated flat blue (`#2b4670`, IOR 1.8, `envMapIntensity` 2.3) crossed by many analytic dark lines (mullions every 1.45 m, a transom line at every floor, spandrel bands). It reads as painted blue with stripes. Cycles glass is a dark mirror whose colour comes from what it reflects: blue sky on the upper floors, the tan ground and neighbouring towers (inverted, with road curves) on the lower floors. This vertical change of reflection source is the single most photographic cue and it is missing in Three.js: the real-time glass reflects only a procedural sky PMREM plus, on desktop, a low-resolution city probe.
3. **Missing texture detail.** In Cycles even a procedural noise bump on the concrete gives the white members a believable surface. The Three.js members are one flat cream colour with a small shader mottling, and there are no texture maps anywhere (`03_asset_material_audit.md` section 1.3).
4. **Environment and lighting.** The Cycles sky is clean and physically exposed. The Three.js sky has clouds, haze and a fog gradient that desaturate and flatten the context. That atmosphere is a strength of the web scene (it hides detail loss in the distance), but it also lowers contrast on the tower. The Cycles sun shadow of the tower is crisp and long (the aerial view); the Three.js ground shadow is softer.
5. **Vegetation, ground, roads, neighbours.** These are where the Three.js scene is ahead in content (trees, cars, people, lane markings, a skyline) and behind in surface quality. Compare `compare_ground_tower_day.jpg`: the Three.js trees are the repeated rounded-ball canopies, the asphalt is a flat colour, the plaza paving is a flat colour, the neighbours are simple boxes. The Cycles scene has none of that content, so this benchmark cannot judge those categories until the improved assets exist. The "after" benchmark will include them.
6. **Reflection and real-time limits.** What cannot be copied directly into Three.js: path-traced inter-reflection (the facade reflecting its neighbours and the ground at correct angle), accurate soft contact shadow of every beam on the glass, and thin-film or coating colour shift. What can be approximated well: a Fresnel reflection of a good environment (HDR sky plus a captured city and ground probe), baked ambient occlusion in the recess between beam and glass (the exoskeleton already has a per-vertex `_BAKE` channel), and a coated-glass specular model with a dark room behind.
7. **Composition and camera.** The six cameras are the same in both, so composition is not the difference. The existing hero camera is a good one. Ground-level (view 4) is the weakest composition: from 1.7 m the foreground is road with no pedestrians or trees in the Cycles scene.

Ranking of the contributors to the visual gap, with the evidence in the images:

| Rank | Contributor | Evidence |
|---|---|---|
| 1 | Glass material and reflection source | glass_close, exo_close: flat blue with stripes vs dark mirror reflecting sky and ground |
| 2 | Exoskeleton surface response and missing AO and contact shadow against the glass | glass_close: recess and shadow in Cycles, flat in Three.js |
| 3 | Missing texture maps on every surface | hero, ground_tower |
| 4 | Vegetation shape and ground and road surfaces | hero, ground_tower, aerial |
| 5 | Environment and tone (clouds and haze are good; the missing HDR reflection source is not) | hero |
| 6 | Neighbouring buildings | neighbours, aerial: boxes in both, but the Three.js windows lack depth |
| 7 | Geometry | not a gap |
| 8 | Camera and composition | not a gap |

## Honest limits of this benchmark

- No photograph of the built tower exists in the repository (`CLAUDE.md`: all references are renders and drawings). The Cycles glass colour, reflectance and the concrete albedo are estimates. The Cycles frame is a better-lit version of the current model, not a ground truth of the real building.
- Cycles and Three.js use different exposure and tone mapping (AgX at -4 EV against the web's per-time-of-day exposure), so colour and brightness are compared in character, not numerically.
- The Cycles sky has no clouds. Clouds belong to the web scene only.
- The Cycles scene omits vegetation, cars and people on purpose: it is a benchmark of the asset, not of the site content.

## Reproduce

```bash
# Cycles benchmark (about 10 minutes on an M4 Pro)
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
  --python modeling/scripts/cycles_benchmark.py -- \
  --out deliverables/exterior-realism/benchmark/before --tod day --samples 256 --scale 1.0

# Three.js capture of the same cameras (serve a build first)
cd web && npx vite build --outDir /tmp/dist-before --emptyOutDir
npx vite preview --outDir /tmp/dist-before --port 4190 &
node tools/cams.mjs http://127.0.0.1:4190/ ../deliverables/exterior-realism/benchmark/before --set=benchmark --tods=0
```
