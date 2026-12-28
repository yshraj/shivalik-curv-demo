# Implementation notes

Status: built and tested in desktop Chromium with phone viewports. Not tested on a real iPhone or Android phone, and not tested in WebKit. See "Not verified".

## Panorama conventions

- Yaw 0 is north, 90 is east, clockwise seen from above. Pitch is positive up.
- Three.js axes: north = -Z, east = +X, up = +Y. The camera uses rotation order `YXZ`: `rotation.y = -yaw`, `rotation.x = pitch`.
- Each face is a 2 x 2 plane at distance 1 from the viewer, with its normal toward the viewer and its image top along a fixed direction. Right-handed bases are built from explicit vectors (`orientFace` in `viewer.ts`):

| Face | Outward | Image top edge |
|---|---|---|
| front | north | up |
| right | east | up |
| back | south | up |
| left | west | up |
| up | up | south |
| down | down | north |

- Textures use `flipY = false`. Plane UVs are flipped in v instead, so WebP (`ImageBitmap`) and KTX2 (compressed, cannot be flipped) follow the same rule: image row 0 is the top. KTX2 files must be written top row first.
- Verified with calibration faces (`/walk?stop=lobby&debug`, `setView` at yaw 0, 90, 180, 270, pitch 0, +80 and -80): each face shows its label upright and unmirrored where expected.

## Viewer rules (as built)

- Only the current stop and the hop target are resident. Leaving a stop frees its textures, geometry and materials, and closes any queued bitmaps.
- Each stop loads its 256 px preview strip first, then its full faces (two in parallel, nearest the initial view first).
- At most one face is uploaded per frame (`renderer.initTexture`, then `ImageBitmap.close()`).
- A hop turns toward the hotspot (about 450 ms, with a small zoom), then cross-fades the incoming stop over the outgoing one (about 900 ms). Reduced motion uses a 300 ms fade with no turn. Pressing again during a hop commits or drops the target.
- Rendering runs only when something changes: drag, inertia, hop, upload, auto-pan, or gyro. An idle viewer draws no frames (checked in tests).
- Pixel ratio is capped at 2. Field of view is 65 to 85 degrees vertical. Horizontal field of view is capped at 100 degrees on wide screens.
- Pitch limits come from each stop. Drag inertia has no momentum past the limits.
- `webglcontextlost` shows the stills fallback with "Reload view", which rebuilds the viewer from the file URLs.
- Unknown `?stop=` values fall back to the first stop. Hotspots and guided ids that name missing stops are removed.

## Entry and handover

- The Home button's click starts the clip synchronously (`video.play()` inside the tap), grows the button's rectangle into the full frame, and pushes `/walk?stop=lobby`.
- The overlay waits for both the end of the clip and the viewer's first picture, then fades out. Blocked or failed playback shows the lobby still instead. Save-Data skips the clip.
- The clip's end field of view is `entryFov` on the lobby (currently a placeholder value of 75). For a container no narrower than 9:16 the view starts at `entryFov`. For a wider container it starts at `2*atan(tan(entryFov/2) * (9/16) / aspect)`, and eases to 75 over 1.2 s.

## History and exit

- Entering the walkthrough pushes one history entry. Hops use `replaceState`, so Back and Exit leave the walkthrough in one step.
- Each leave stores the scroll position in `history.state.y`. Exit calls `history.back()` when the previous entry is an in-app page, and otherwise goes to `/`.
- `scrollRestoration` is manual, and the router restores scroll on Back.

## Media contract

`public/media/tour/stops.json` (version 1) follows the brief. Differences:

- Stops shipped: arrival, lobby, terrace, office, rooftop. `atrium` is optional and omitted. The app works with any subset.
- `map.x`, `map.y`: 0 to 1 across `floor-plate.svg`, north up, origin top left. `map.floor`: the level number (0 ground, 32 top).
- `size` is 1536 for every shipped stop, as the contract says. The placeholder faces are 1024 px. The app reads each image's real size, and the real renders replace the placeholders.
- Placeholder files are generated: 6 faces per stop, a preview strip, a still, hero layers, stills, and the entry clip (3.5 s of the lobby still, no audio). Real renders overwrite them.
- Save-Data: the clip is skipped and neighbour previews are not prefetched. No smaller panorama set exists in the contract, so none is loaded.
- Neighbour previews are prefetched only after the first picture, and not on slow or Save-Data connections.

## Copy sources

Copy is written for this site. Figures come from `research/project_facts.md` and the parameter file:

- Floors (G+31), the 107 m atrium, column-free floors, the 38 degree total twist (labelled interpreted), RERA CAA12514, the architect and developer names.
- Height is "About 120 m". The sources give 117 to 120 m, and the model uses 121.5 m. 190 m is rejected. No lean figure is shown, because published figures differ.
- "India's first twisted tower" is attributed to the developer on the page.
- Disclaimer (footer and walkthrough notes): concept visualisation by OblivioX, not an official Shivalik Group portal; renders and brand marks belong to their owners; interiors are an artist's interpretation.
- The OSM road map carries "Map data © OpenStreetMap contributors, Open Database Licence".

Gaps in the copy sources:

- No developer amenity text is saved in the repository. The Life page's services list is limited to items backed by the project facts (drop-off, two cores, terrace, rooftop restaurant, daylight, cooling, solar, rainwater). The "Safety" group is omitted. Add it once the developer confirms the list.
- Distances and travel times are not shown, as the UX doc requires.

## Not built (optional or later)

- Turntable drag on the silhouette (UX doc marks it optional for version 1).
- The atrium stop, and the upper gallery.
- Hop clips.

## Accessibility and motion

- Chips, hotspots, minimap dots and tools are real buttons with labels. Stops have text captions and the "Artist's interpretation" tag.
- Reduced motion: the Home opening is replaced by its final frame; hops become fades with no turn; guided play has no auto-pan.
- Touch targets are at least 44 px. Primary buttons are 52 px.
- The shell has no horizontal overflow at 360, 390 or 430 px wide (checked).

## Test results

Run with `npx playwright test` (three Chromium phone profiles: 390 x 844, 360 x 740, 430 x 932; WebKit is not installed here). The config builds, then serves the production build, so every run tests the current code.

Last full run: 54 passed, 0 failed (18 tests x 3 profiles), 4.2 min, no retries.

- Content routes render with no horizontal overflow.
- Home makes no request for three.js, KTX2, the transcoder, tour files, the entry clip, or the walkthrough before the tap.
- Entry tap leads to the walkthrough; the overlay is removed once the viewer is ready.
- A hotspot click hops to the terrace and updates the URL and the place name.
- Repeated hops (two rounds) and a rapid burst keep `renderer.info.memory.textures` at the same value once uploads settle. Pending uploads reach zero.
- A double tap on the same target, then a tap back to the stop being left, ends on the right stop with textures resident.
- Field of view after three marker hops matches the value before the hops (within 0.5 degree).
- Guided tour ends on its last stop (about 53 s per profile) and the button returns to off.
- An idle viewer makes no renders.
- Back and Exit return to the origin page at the same scroll position. A deep link opens its stop. Exit throws no page error.
- Reduced motion shows the final hero frame.
- No WebGL (context stubbed to null) shows the stills fallback with "Reload view".
- Context loss (`WEBGL_lose_context`) shows the fallback; "Reload view" brings the viewer back.
- A blocked clip (route aborted) still enters the walkthrough.
- The Home footnote link scrolls to `#note-claim` in place and does not re-render Home.

Not run yet: screenshot review of Architecture, Life, the plan panel, the menu, the fallback, Home at 0.5 s and after a tap, `/walk` at 844 x 390 and 1280 x 800, and every stop with the new data. The earlier calibration and Home checks were before the latest CSS changes.

## Not verified

- Any real phone (iPhone or Android): memory limits, context loss in the background, heat, frame rate.
- WebKit or Safari. Only Chromium was run.
- iOS gyroscope permission and orientation mapping (the code calls `requestPermission` in the tap; the axis mapping is unverified).
- KTX2 decoding. No KTX2 encoder is installed, so no `.ktx2` file was produced or loaded. The transcoder copy and loader path are wired but untested.
- Real entry clip handover. The placeholder clip is a still, so the match is not a real test.
- Low Power Mode behaviour of the clip (the fallback path is tested with an aborted request, not with Low Power Mode).
- Guided play timing with real stops (the timing is set in code: about 50 s in total).

## Bundle sizes (gzip, production build)

| Asset | Raw | Gzip |
|---|---|---|
| index.html | 0.9 kB | 0.5 kB |
| main CSS (includes the walkthrough CSS) | 19.1 kB | 4.6 kB |
| main JS (router, content pages, entry) | 21.4 kB | 6.8 kB |
| Font CSS | 4.1 kB | 0.7 kB |
| Inter Latin woff2 (loaded on demand by unicode-range) | about 48 kB normal, 52 kB italic | not compressed further |
| Walkthrough page module (`page-*.js`, loaded on /walk only) | 25.8 kB | 9.2 kB |
| Walkthrough three.js chunk | 580.5 kB | 153.2 kB |
| KTX2 transcoder (WASM, emitted, fetched only when used) | 527.3 kB | 244.6 kB |

Home on first load: index.html 0.5 kB, main JS 6.8 kB and main CSS 4.6 kB (about 12 kB gzip together), plus the font CSS (0.7 kB), Inter Latin (about 48 kB, only the subsets a page uses) and the hero images. Home fetches no three.js and no tour files. The walkthrough loads three.js (153.2 kB gzip) and the walk page module on /walk.
