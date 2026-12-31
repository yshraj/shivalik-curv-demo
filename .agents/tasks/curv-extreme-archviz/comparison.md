# CURV realism overhaul: before and after

Branch `feat/archviz-pbr-textures` against `main` (ba74ec8). Both sides are captured with the same cameras
(`web/tools/cams.mjs`), desktop, 1440 px wide, UI hidden. The day sun moved on purpose (see Lighting), so day
shading differs as well as materials.

An earlier version of this file listed improvements that had not been checked: the glass shader did not
compile on that build, and some "after" images were loading screens. It has been replaced.

| View | Before (`main`) | After |
|---|---|---|
| Full tower, day | `screenshots/before/01_hero_daytime.png` | `screenshots/after/01_hero_daytime.png` |
| Low-angle facade, day | `screenshots/before/02_low_angle_facade.png` | `screenshots/after/02_low_angle_facade.png` |
| Concrete and metal close-up | `screenshots/before/03_concrete_metal.png` | `screenshots/after/03_concrete_metal.png` |
| Glass with interiors | `screenshots/before/04_glass_facade.png` | `screenshots/after/04_glass_facade.png` |
| Golden hour | `screenshots/before/05_golden_hour.png` | `screenshots/after/05_golden_hour.png` |
| Dusk | `screenshots/before/06_dusk.png` | `screenshots/after/06_dusk.png` |
| Entrance plaza | `screenshots/before/07_entrance_plaza.png` | `screenshots/after/07_entrance_plaza.png` |
| Night | `screenshots/before/08_night.png` | `screenshots/after/08_night.png` |

## What changed

- **Geometry (model v4):** glazing recessed 0.15 m, mullions and transoms as geometry, rooftop plant,
  35 mm chamfers on roof plant, chamfered column shafts. Lightmap rebaked. All new dimensions are
  low-confidence estimates in `curv_params.json`.
- **Glass:** fixed a shader compile failure introduced earlier on this branch; interiors now show by day.
- **Concrete:** subtler tonal variation, rain streaks, panel joints; fixed triplanar normals.
- **Textures:** metal maps replaced with ambientCG Metal009 (CC0); provenance of all four sets is listed in
  `docs/exterior-realism/08_pbr_textures_added.md`.
- **Ground and entrance:** paving only on neutral forecourt surfaces, asphalt on roads, stone kerbs, raised
  planters, ramp railing, lobby door frames, shrubs.
- **Vegetation (desktop):** many small leaf cards in place of a few large blobs. Phones keep the earlier crowns.
- **Lighting:** day sun moved to azimuth 170 and elevation 32 so the camera-facing facade is lit, less haze and
  exposure, warm ground light around the podium at night.
- **Camera:** longer lenses on scroll keys 1 to 3. The landing view is unchanged.

The difference is clear at close and mid range. At full-tower distance it is moderate: warmer facade,
shadow lines and better trees, not a different building.

## Limitations

- Trees are still procedural. At close range the trunks and leaf cards look simple.
- Cars and people are unchanged low-detail models.
- Night ground away from the podium stays very dark.
- At close range, a few pinhole dots show where stacked column segments meet. `main` shows faint lines at the
  same joints.
- `curv_beveled.glb` (`?fx=bevels`, off by default) still holds the older geometry.
- The `mobile/` app and `public/models/` were not rebuilt with model v4.

## Test results

- Full Playwright suite (210 tests): 175 passed, 13 failed and 22 skipped on the first run. The Mac slept during part of that run.
- Rerun of the 13 failures: 10 passed. The 3 that still fail are the loader long-task budget (desktop, tablet, phone).
- `main` fails the same 3 tests with similar timings (desktop: 7216 ms on `main`, 7355 ms here; limit 900 ms). Measured under Playwright's default renderer, not on a real GPU.
- Phone tree detail distances were changed after the full run, to fit the triangle budget. Budget tests then passed on desktop, tablet and phone (phone: about 391,000 of 400,000 triangles). The rest of the suite was not rerun after this two-number change.
- `npm run build` passes.
