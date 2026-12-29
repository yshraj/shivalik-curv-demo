# CURV redesign: results

Branch `redesign-realism`, cut from `mobile-site`. Nothing is pushed, deployed or published.
No physical phone or tablet was used. The plan is in [PLAN.md](PLAN.md).

## What changed for the visitor

| Surface | Before | After | Reason |
|---|---|---|---|
| Desktop controls | Time buttons, time slider, tour, reset and notes always on screen | One "Light & tour" button opens them; "Reset view" appears only when useful | The scene is the subject |
| Desktop first visit | No instruction | One line: scroll, drag, Ctrl + scroll. Goes on first input and does not return | Visitors did not know how to explore |
| Mobile 3D | No 3D model; panoramas only | `/explore`: real-time tower, drag and pinch, dots on the building, one bottom panel | The brief asked for the actual model |
| Mobile walkthrough | Chip row, tool row, plan button, notes | One collapsed panel with place name; everything else under "More" | Too many buttons |
| Mobile labels and map credit | "Enter 3D Walkthrough" for panoramas; white credit text | "Photo walkthrough"; credit on its own backing | Two things called 3D; credit unreadable on a pale sky |
| Mobile failure states | - | Loading bar, retry, link to the photo walkthrough, context-loss message | Phones lose WebGL under memory pressure |

The disclaimer, the OpenStreetMap credit and the "artist's interpretation", "interpreted" and
"architect-stated" labels are kept. No architectural feature was added or changed.

## Rendering changes

- Ambient light was counted twice (hemisphere light and sky environment). The hemisphere light is
  lower and the sun stronger for day and golden hour, so curved faces show their form.
- Foliage moved from lime to khaki olive.
- Bloom is off. Sun shaft strength is halved.
- Ambient occlusion and bloom were sized wrongly after a pixel-ratio change. Fixed.
- After comparison with the architect's renders: cloud is finer and thinner (`?fx=-softsky` to
  compare), neighbouring blocks read as blue-grey glass (`?fx=-cityglass`; a subtle change), and the
  tower glass reflects more sky (`?fx=-sheen`; mean difference 1.5 to 2.8 on desktop views and 2.4 to
  6.5 on phone-layout views, day and golden hour). A first, weaker version of the last one made no
  visible difference and was strengthened.
- On the mobile 3D view the sky and far skyline skipped tone mapping and sRGB output, which made the
  sky far too saturated. Fixed; desktop pixels are unchanged.
- On the mobile 3D view the tower glass ignored the per-time-of-day reflection strength. Fixed.

This is an incremental gain. The glass still reads as horizontal stripes, and ground, vegetation and
neighbouring buildings still look synthetic. The ground stays dry and sandy on purpose: the source
comments describe the GIFT City site that way. No Blender geometry, UV or texture work was done.

## The 12 techniques

Method: each token switched off, same camera, time and browser, on an Apple M4 Pro with vsync
lifted. "Difference" is the mean per-channel pixel change (0 to 255) over sampled desktop views; two
identical runs differ by about 0.3. These technique differences were measured on desktop views only;
no per-technique phone captures were made. Frame time noise is about 0.1 ms median. The phone figures are a
390 x 844 emulation on the same Mac, not a phone.

| # | Technique | Result | Evidence and cost |
|---|---|---|---|
| 1 | Procedural noise (concrete, wear) | Kept, existing | Difference 1.5 to 1.7. No measurable cost |
| 2 | Normal mapping | Kept as procedural pane tilt and waviness; no texture maps | Pane token alone 0.5 to 0.7: small |
| 3 | Roughness maps | Kept as procedural variation; no texture maps | Not isolated from the facade token |
| 4 | Ambient occlusion | Baked kept. Real-time GTAO kept on desktop only | Baked 1.1 to 1.6, no measurable cost. GTAO 1.3 to 2.1 for about 2.1 of 6.0 ms, 79 draw calls and 715k triangles; the performance monitor drops it on slow machines |
| 5 | Soft shadows | Kept, existing | 0.4 to 1.0. Cost within noise |
| 6 | Subsurface scattering (foliage only) | Kept, existing | 1.8 to 3.5. About 8k triangles |
| 7 | Planar reflections | Rejected. Sky and city environment probe kept | Probe 1.9 to 2.7. The glass is curved, so a planar mirror does not fit; screen-space reflection cannot see the sky and city that are off screen |
| 8 | Water caustics | Deferred | No water near the tower in the site data |
| 9 | Fresnel rim | Rejected as a rim effect | The glass material already has physical Fresnel |
| 10 | Volumetric fog | Height fog kept; sun shafts halved; no true volume | Shafts washed out the facade near the sun |
| 11 | Emissive bloom | Rejected (off by default, `?fx=bloom`) | No visible change at night (0.08); hazed the sky at golden hour (4.2). Saves 13 draw calls |
| 12 | ACES tone mapping | Kept | AgX looked flat; Neutral turned golden hour pink and night blue (`?tm=agx`, `?tm=neutral`) |

## Performance

| Measure | Before | After |
|---|---|---|
| Desktop frame time, median / 95th percentile | 6.03 / 6.99 ms | 5.14 / 6.12 ms |
| Phone tier frame time on the Mac, median / 95th percentile | 2.54 / 3.29 ms | 2.23 / 3.07 ms |
| Desktop draw calls | 162 to 170 | 149 to 157 |
| Desktop triangles (maximum) | about 1.46M | about 1.46M |
| Phone tier draw calls | 87 to 89 | 74 to 76 on the web site; 69 on `/explore` |
| Desktop web code, gzip | 601 KB | 601 KB |
| Mobile code in `dist`, gzip | 200 KB | 594 KB, the difference loads only on `/explore` |

Frame times are uncapped, on the same Apple M4 Pro, with the original build and the final build
measured alternately over the same 9 desktop and 9 phone-layout views, two runs each. "The final build"
here means the build before the last tower-glass constant change. The cause of
the gain was not isolated: switching bloom off accounts for only about 0.2 ms in the technique runs.
These timings were taken before the final tower-glass change, which alters constants only.

Mobile, cold load, Chromium emulation: Home 672 KB, `/walk` 1144 KB, `/explore` 1236 KB. On a
throttled connection (1.6 Mbit/s, 150 ms) with a 4x slower CPU, the tower appears after 6.1 s.
Dragging `/explore` continuously for 60 s held 16.7 ms median and 95th percentile (display rate).
Over eight visits to `/explore`, heap after garbage collection stayed between 8.7 and 9.5 MB, with 73
geometries and 15 to 16 textures each time. GPU memory in bytes was not measured: the browser does not
report it. KTX2/Basis was not evaluated for the tower: its only texture is a 98 KB lightmap.

## Test results

### Automated

| Suite | Result |
|---|---|
| `web`, desktop, tablet and mobile projects (210 cases, SwiftShader) | 184 passed, 22 skipped by design, 4 failed |
| `mobile`, three Chromium phone sizes and one WebKit project (92 cases) | 92 passed |

Three of the four `web` failures are the long-task test (below). The fourth was a layout assertion
added in this work that was wrong for tablet width; it was corrected and then passed on all three
projects.

The full `web` suite ran before the last tower glass change (`4cc36f8`) and was not run again in
full. After that change, `tests/curv.spec.ts` ran on desktop, tablet and mobile: 6 passed, and its
tablet-mobile check is skipped by design. The interior test (`tests/interior.spec.ts:46`) passed on
desktop; its tablet and phone variants are skipped by design. An earlier full run, stopped part way,
had one failure in that interior test. It passed on this rerun. The cause of the failure was not
investigated.

- WebKit (Playwright build 2388) and Chromium script: desktop load, control panel, `/explore` in
  portrait, landscape and reduced motion, context loss and recovery, repeated visits, an aborted
  model download and retry. All passed. The script is not part of the repository. WebKit does not
  report heap size, so the memory figures are Chromium only.
- The long-task test in `web/tests/loader.spec.ts` fails under software rendering. It also fails on
  the unchanged starting commit (8047 ms desktop, 6109 ms mobile). The tablet project was not
  compared with the starting commit.
- `/explore` scripted checks: touch drag, pinch, tapping a dot, all four times of day, and the
  guided tour starting and stopping.
- The mobile footnote test failed in full runs because it clicked a small mark while the cloud intro
  was still moving the text. The test now waits for the intro to end.

### Physical devices

None. Nothing here proves behaviour on a real iPhone or Android phone: touch feel, frame rate,
heat, memory pressure and Safari toolbar behaviour are unverified. Desktop Safari was not tested
because "Allow remote automation" is off in Safari's Developer settings.

## Repositories reviewed

Checked from public web pages; not installed or run.

| Repository | Licence | Decision |
|---|---|---|
| Blockify0/realism-effects | MIT | Rejected: not updated since March 2025, heavy, needs another post-processing library |
| norio/three-gtvbao | Unclear (reported MIT) | Rejected: needs `WebGPURenderer` |
| martinRenou/threejs-caustics | BSD-3 | Rejected: stale, and there is no water |
| achrefelouafi/WaterThreeJS | MIT | Rejected: no water |
| davidllona/Threejs-hdr-lighting-lab | None found | Reference only; nothing copied |
| pmndrs/postprocessing | Zlib | Not worth a migration |
| N8python/n8ao | CC0 | Rejected: overlaps GTAO; r187 compatibility unconfirmed |
| gkjohnson/three-gpu-pathtracer | MIT | Rejected for real time |

No third-party repository code was added. `/explore` ships the Draco decoder that comes with three.js
(Apache 2.0).

## Skills used

`design-taste-frontend`, `impeccable`, `ui-ux-pro-max`, `web-perf`, `performance`,
`curv-architectural-modeling`, `threejs-materials`, `threejs-lighting`, `threejs-shaders`,
`threejs-postprocessing` and `playwright-best-practices`. The Blender, UV and texture-baking skills
were not loaded because no model or texture asset changed. Some skills were loaded late, during the
final realism and testing pass.

## Open items

- Test on a real iPhone and Android phone.
- Improve glass, vegetation, ground and neighbouring buildings. This probably needs texture work and
  reference photographs.
- The mobile 3D view has no sun shafts, ambient occlusion pass or colour grade.
- Fix or re-scope the long-task test.
- Approvals before any public release: see
  [ASSETS_AND_APPROVALS.md](../../mobile/docs/ASSETS_AND_APPROVALS.md), which now includes the
  `/explore` model.

## Run locally

```bash
cd web && npm run dev                                   # desktop site
cd mobile && npm run dev                                # mobile site, /explore and /walk
cd web && npm run build && npx playwright test --project=desktop --project=tablet --project=mobile
cd mobile && npx playwright test                        # WebKit: see below
cd web && node tools/capture.mjs http://127.0.0.1:4173/ /tmp/shots --uncapped   # with `npm run preview` running
```

Both Playwright configs serve on port 4173. Run them one after the other, not at the same time.

WebKit project (opt-in): `WEBKIT=/absolute/path/to/pw_run.sh npx playwright test`. This was run with
the Playwright WebKit build 2388 wrapper at `$HOME/Library/Caches/ms-playwright/webkit-2388/pw_run.sh`
(92 passed). `WEBKIT=1` does not work on this machine: it looks for WebKit build 2413, which is not
installed. Run `npx playwright install webkit` first if you want that form.

Compare looks with `?fx=-balance,-foliage`, `?fx=-softsky,-cityglass,-sheen`, `?fx=bloom` or `?fx=-gtao`.

Screenshots are in `deliverables/redesign/` (not tracked by Git). The `techniques-*` and
`glare-shafts-bloom` sheets were made before the sky change.

## Commits

- `c4eacfc` Docs: plan for UX redesign and realism work
- `373842f` Desktop UX: hide secondary controls behind one button, add first-use hint, extract lighting
- `1ec228b` Mobile: add a real-time 3D model view at /explore
- `3a83340` Mobile: collapse walkthrough controls into one expandable panel
- `028d47e` Rendering: rebalance ambient and sun, quieter foliage, restrained glare
- `9c5c8fa` Mobile: clear the 3D failure screen and make Try again visible
- `978c701` Rendering: finer sky, bluer neighbour glass, and correct output colour on the mobile 3D view
- `e18fd78` Tests: tablet disclaimer layout check; report geometry and texture counts on the mobile 3D view
- `e7cc870` Docs: results of the redesign, and mobile notes for the 3D view
- `4cc36f8` Rendering: stronger sky sheen on the tower glass; mobile: readable map credit and clearer walkthrough labels

This update to the document is committed after these.
