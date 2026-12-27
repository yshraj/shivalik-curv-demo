# CURV V8: exterior realism

## What changed

| Area | Change | `?fx=` token |
|---|---|---|
| Baked light | Cycles occlusion, sky and ground-bounce bake on a second UV set; white frame baked per vertex. Geometry unchanged. | `bake` |
| Glass | Per-pane tint, reflection and interior variation; slabs, ceilings and blinds read through the glass. | `glazing` |
| Shadows | Shadow map fitted to the tower. | `fitshadow` |
| Ground | Instanced scrub and ground cover placed from OSM land use. | `scrub` |
| Sky | Two cumulus layers with parallax; fixed horizon step, night cloud outlines and golden-hour washout. | `cumulus` |
| Traffic | Larger, more varied fleet, denser near the tower. | `fleet` |
| Interior | Less flat materials and softer sun patches. | none |

`?fx=-token` turns one change off. `?fx=none` loads the original `curv.glb`.

## Rebuilding the bake

```bash
npm install
npm run bake              # writes web/public/models/curv_lm.glb and curv_lm_b.webp
npm run bake -- /tmp/out  # write elsewhere to compare first
```

Needs Blender 5.x (`BLENDER=` overrides the path). Takes about two minutes on the machine used. Output is not byte-identical between runs; the script checks triangle counts, bounds and attributes against `curv.glb`.

## Performance

Headless capture of all six stops and four times of day:

| | Draw calls (max) | Triangles (max) | JS heap (max) | Budget |
|---|---|---|---|---|
| Desktop | 170 | 1,459,001 | 185 MB | 200 calls, 1.5 M triangles |
| Phone | 89 | 384,258 | 127 MB | 90 calls, 400 k triangles |

For scale, `?fx=none` at the first stop draws about 150 calls and 1.12 M triangles on desktop. Both budgets have very little headroom left.

Frame time sat at the 16.7 ms vsync cap, so the real cost per frame is not measured.

## Verification

- `npm run build` passes.
- Smoke capture of the production build, default and `?fx=none`: no console errors.
- `loader.spec.ts` plus the model-retry test, desktop: 14 passed, 1 failed (see below).
- Traffic spatial tests passed before the final spawn change, and were not rerun after it.
- The full Playwright suite was **not** completed (stopped after 20 of 210 tests).

## Pending

1. **Long task at start-up.** `loader.spec.ts` "long tasks outside the declared blocking steps" fails: 6.3 s against a 900 ms limit. Under software GL (SwiftShader) the default build has long tasks of about 8.1, 7.1 and 4.7 s; `?fx=none` has 12.9 and 1.1 s. Turning off `scrub`, `bake`, `cumulus` or `fleet` alone does not remove it. `glazing` and `fitshadow` were not tried. Not measured on a real GPU or against V7, so it is unknown whether V8 introduced it.
2. Run the full Playwright suite (desktop, tablet, phone).
3. Measure uncapped frame time, V8 against `?fx=none`.
4. Test on a physical phone. Phone interior was not measured.

## Visual limitations

- Golden-hour glass change is subtle.
- Interior furniture is still boxy, with some hard-edged patches.
- Ground tufts are faint and phones get no gravel.
- Glass, louvres and parapet are not baked; bounce colour is a fixed warm tone.
- Vehicles are morphed boxes. The density near the tower is an initial placement and drifts with routing.
