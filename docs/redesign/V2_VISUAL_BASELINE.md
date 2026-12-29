# V2 visual baseline and glass investigation

Scope: visual evidence only. No geometry, UV, texture or lightmap change. Production model unchanged.

## Method

- Fixed cameras: `web/tools/cams.mjs` (needs `?debug=1`). Seven views: hero, glass close (~60 m), glass mid (~170 m), concrete base, ground with trees, road and ground, neighbours (wide). Day (`tod=0`) and golden (`tod=1`), desktop 1440×900.
- Mobile `/explore`: 390×844 and 430×932 at 2× DPR, day and golden, Chromium emulation on an Apple M4 Pro. Not a phone.
- Images in `deliverables/redesign/v2/` (git-ignored). Dusk and night were not captured in this round.

## Glass: what the evidence shows

Variants, same cameras (`glass/glass-variants-desktop.png`):

| Variant | Toggle | Visual result |
|---|---|---|
| Production | default | Cream members and ring beams at floor pitch over blue glass. Stripes read strongly at close range. |
| No bake (reference for C) | `?fx=-bake` | Same as production, slightly flatter lighting. |
| Experimental material B | `?fx=exomat` (`#d9d5cc`, roughness 0.6) | Barely different at 60 m or 170 m. Not kept as default. |
| No spandrel | `?fx=-spandrel` | Dark per-floor lines under panes removed. Glass reads smoother. Stripes remain from the members. |
| No sheen | `?fx=-sheen` | Little change. |
| No exoskeleton (diagnostic) | `?fx=-exo` | Glass reads as continuous curved glass. Stripes disappear, but so do all columns and beams. Not a design option. |
| Thin, recessed beams (C) | separate GLB, unverified | Small change. Not applied. |

What this supports:
- The stripe read comes from the interaction of cream members/ring beams against dark glass, plus per-floor spandrel lines. Neither alone explains it.
- Material B (warmer, darker, rougher white) does not produce a visible improvement. Kept behind `?fx=exomat`, default off.
- Thinner beams (C) do not visibly change the read. Geometry is not confirmed as the cause and is not changed.
- The crude luminance metric in the earlier round did not agree with the visual read. Decisions here rest on the images.

Not established: a single root cause. Next test is lighting and reflection on the frame, not geometry.

## Vegetation, ground, roads, neighbours

- Trees (`road_ground_day.png`): rounded canopies with uniform silhouettes, stylised trunks, and few leaf breaks. Likely causes: silhouette and geometry, flat colour without leaf-scale detail, and repeated instances.
- Ground and roads (`ground_trees_day.png`, `road_ground_day.png`): flat ground colour, pavers repeat at visible scale, no wear or colour variation. Likely causes: texture scale and missing material detail. Contact shadows at tree bases are weak.
- Neighbours (`neighbours_day.png`): generic box blocks with little façade detail, washed out by haze. Acceptable as secondary context; they need depth variation, not detail.
- Lighting: golden hour gives warm haze and believable sun direction. Shadows on the ground are soft and short.

## Mobile /explore

- `baseline-mobile-explore.png`: real-time tower at 390 and 430 width, day and golden. Labels, dots and bottom panel in place. Ground and sky are as on desktop.

## Limitations

- No dusk or night baseline in this round.
- No physical phone testing.
- Fixed cameras are chosen by eye, not from reference photographs.
- The tower silhouette is unchanged by every variant.

## Next

1. Test lighting and reflection on the frame material, not geometry.
2. Ground and vegetation: texture scale, leaf-scale detail, contact shadows (asset work, separate milestone).
3. Decide on C only with verified dimensions from the INI CAD pack.
