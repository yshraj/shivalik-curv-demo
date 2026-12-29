# Glass variants C and D

Written for: engineers reviewing the glass material in `web/src/tower.ts`.

## Status

- C and D are implemented and selectable with `?glass=c` and `?glass=d`.
- Default stays `d` (`web/src/fx.ts`). Selection reason is below. It is a judgement, not a measured win.
- No tower or exoskeleton geometry changed.
- Not done: independent reviewer comparison, mobile cost check, Cycles-matched colour (the Cycles glass is an assumed material, see `06_cycles_benchmark_before.md`).

## Variant hypotheses

| Variant | Hypothesis |
|---|---|
| a | V8 look: `#2b4670` albedo, ior 1.8, sky-wash on. Reference only. |
| b | Coated low-e. Neutral dark albedo `#1c2a36`, ior 1.5, `specularColor` (3.25, 3.4, 3.55) so effective F0 is about 0.13. |
| c | b with consistent F0 (room term 0.13, was 0.08), no sky-wash (it doubled the IBL sky reflection), and a ring-beam contact occlusion on the reflection. |
| d | c plus per-pane reflectance variation (±6 %, fixed per pane) and 8 % less reflectance at street level (dirt). Mean reflectance unchanged. |

## Parameters changed (c and d relative to b)

| Item | b | c | d | Source |
|---|---|---|---|---|
| Room Fresnel F0 (`fres`) | 0.08 | 0.13 | 0.13 | matches material specular |
| Sky-wash block (V7) | on | off | off | `tower.ts` `facade && GV < 2` |
| Beam occlusion on `specularColor` | none | `0.35 * exp(-(F2F - cvLv) / (0.5 * ringBeamDepth))`, mullions and transoms excluded | same | ring beam depth 1.25 m, outset 0.5 m (`curv_params.json`) |
| Pane reflectance | none | none | `1 + 0.12 * (h - 0.5)` per pane | fixed per pane, not per pixel |
| Street-level dirt | none | none | `mix(0.92, 1, smoothstep(0, 40, y))` | judgement |

Beam occlusion strength is `min(0.5, outset * 0.7) = 0.35`. This is an estimate, not measured.

## Verified in code

- `cvArc` and `vWPos` are in scope in the glass fragment shader (`tower.ts` lines 97 and 218).
- `material.specularColor` and `material.specularF90` are the three.js 0.187 field names (checked in `lights_physical_fragment`).
- `npx tsc --noEmit` passes. `npm run build` passes.

## Comparison

Same cameras (`modeling/benchmark/cameras.json`), same tone map (default ACES), same time-of-day presets. Captured with `web/tools/cams.mjs --set=benchmark --tods=0,1,2 --views=glass_close,exo_close,hero`.

- Contact sheet: `contact_sheet_a_b_c_d.jpg` (rows: view x day/golden/dusk; columns: a, b, c, d, and Cycles day reference).
- Full-resolution crop, golden, glass close-up (top left a, top right b, bottom left c, bottom right d): `crop_golden_a_b_c_d.jpg`.

Observations from my own inspection:

- a reads clearer blue-grey, with more visible sky. b, c and d read darker, with stronger room and tint, and look closer to a coated low-e read.
- c and d differ from b only slightly at this scale. Beam occlusion is hard to see in the crops.
- d shows pane-to-pane variation that reads as structured, not noise. It is the only visible difference between c and d.
- Dusk: b, c and d go near black on the lower floors. This is the main risk, and it is not fixed.
- Cycles day reference is warm and tan in reflection (ground and sky mix). None of the three-js variants reproduce it. Cycles glass is an assumption, so this is not a colour target.

## Selection

Default `d`. Reason: it has the same mean reflectance as b, a consistent F0 with its room term, no double-counted sky reflection, and a structured pane-to-pane variation. c is the same without the variation.

This choice is weak. The visible difference between b, c and d is small. An independent reviewer should check it before final sign-off.

## Not verified

- Mobile cost and stability for c/d (shader change is per-pixel, no extra textures or passes, but not measured).
- `glassEnv` tuning at golden (2.0) for c/d. The brief warns about washout. No washout seen in these captures, but not measured against a histogram.
- Reviewer comparison, as the brief asked.
