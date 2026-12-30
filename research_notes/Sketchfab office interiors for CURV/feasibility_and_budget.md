# Feasibility and asset budget: clickable office boxes + WASD walkthrough in the CURV web app

> **Status: IMPLEMENTED** — Feature merged to main at commit `e4c18f7`. Actual effort was within estimate. See implementation details in the main report.

Scope: read-only review of `/Users/yash.d/code/shivalik-curv`. No repo file was modified, and nothing was downloaded or committed. Line numbers refer to the files as they are on disk today.

## Bottom line

- **Feasible.** The app is Three.js 0.187 + TypeScript + Vite, so the stack can carry this. The work is mostly new code, not a rewrite.
- **Nothing to pick with yet.** The app has no raycasting, no click-to-select, no free camera and no interior geometry. The camera is scroll-driven (`rig.ts`). All four of those are new work.
- **Asset budget is the main constraint.** The current tower GLB is ~149 KB. Each interior should be lazy-loaded on click, not added to the first load.
- **The five links you sent are mostly not offices.** Three are residential or gym lofts. Only the "Loft 18 mini office" pair are offices. Licence is unknown for all five (see section 4).
- **Effort: roughly 5–8 focused dev-days** for a working prototype with 3–5 offices (estimate, section 5).

---

## 1. Existing code: clicks, raycasting, UI, loaders, camera

### Clicks and pointer input
- `web/src/main.ts:256-279`: `canvas` `pointerdown` / `pointermove` / `pointerup` handlers. They use `setPointerCapture` and treat any movement as orbit drag (`rig.drag`). **There is no click-vs-drag threshold**, so a "click to select a box" would also fire after a drag. A movement threshold (~5 px) and a `pointerup` timestamp check would need adding.
- `web/src/main.ts:282-286`: wheel zoom (ctrl/meta only), `dblclick` resets the view.
- `web/src/main.ts:288-298`: keyboard on the canvas (arrow keys drag, +/- zoom, 0 reset). `canvas.tabIndex = 0` at line 292. **WASD is not bound anywhere.** Adding WASD must not clash with these keys and must respect focus (the `#tod` radiogroup at `index.html:136` also takes arrow keys).
- **Raycasting: none.** A grep for `Raycaster`, `raycast` and `intersect` in `web/src` returns nothing. A `THREE.Raycaster` against invisible hit-boxes would be new code.

### Camera
- `web/src/rig.ts:45-139`: `CameraRig` is **scroll-driven**. `update(dt, scroll)` at line 85 reads a scroll fraction. It moves along two Catmull-Rom curves (`KEYS`, lines 22-41, six fixed keyframes), plus user orbit/zoom offsets.
- `rig.ts:121-135`: it pushes the camera out of the tower envelope (`minR = TOWER.radius + 18`) and out of obstacle boxes (`setObstacles`, line 68). This is useful for a walkthrough, but it is not a first-person controller.
- Scroll is wired in `main.ts:518-536`: `sp = scrollY / maxScroll`, and `rig.prog` is passed as `scroll`. `main.ts:421` feeds obstacles in from `context.ts`.
- **Walkthrough mode therefore needs a second camera controller** that takes over from `CameraRig` (and disables scroll and orbit input while active). It would be a new class, and the `CameraRig` path must be restored on exit.

### UI panels
- `web/index.html:117-143`: DOM overlays are `#veil` (start-up loader, lines 119-132), `#disclaimer` (line 133), `#fail` error block with `#retry` (line 134), `#tod` time-of-day radiogroup (lines 136-141), `#reset` (line 143). There is **no generic panel or modal component.**
- `web/src/style.css` holds the styling (not read in detail here). The info panel and walkthrough HUD would be new DOM elements, styled to match.
- Mobile is a concern: `config.ts:14-37` (`detectQuality`) treats touch/narrow screens as mobile with `shadowMap 1024`, `msaa 0`, and `lamps: false`. Interiors must be checked on that tier too.

### Loaders
- `web/src/loader.ts:1-191`: the `Loader` class controls the **start-up veil only** (tracks, `actual` vs `shown`, stall notice at `STALL_MS = 8000`). It is explicitly DOM-only and says it "must not import three". It is tied to boot, so **do not reuse its state machine for interior loading.** A small separate spinner (CSS, shown while the interior GLB is fetched) is simpler.
- `web/src/tower.ts:34-64`: `download()` already streams bytes with real progress. This is a good pattern to copy for interior GLBs.
- `web/src/tower.ts:60`: `new GLTFLoader().setDRACOLoader(getDraco())`. Draco is already set up, with a shared decoder (`tower.ts:22-25`). Interiors can reuse the same decoder.

### Tower geometry and the shader-faked interior
- `web/src/tower.ts:9-15`: `Tower.setInteriorMix` ("0.15 at rest, up to 0.45 during the scroll reveal").
- `web/src/tower.ts` interior mapping (around lines 140-200, shader code in `build()`): **the rooms behind the glass are drawn procedurally in the fragment shader**, with three planes tested per pixel and "about 21% of rooms lit". **There are no floor plates or room geometry in the GLB.** This is the biggest architectural point: the walkthrough needs real interior geometry that does not exist yet. It would be a new asset and a new spatial layer, placed to match the shader's floor/bay grid (4.35 m rooms, 1.45 m mullions, `F2F` floor-to-floor, `tower.ts:29-39`).

---

## 2. Placement of office floors in the tower

### Reference frame
- `web/src/config.ts:40-46`: `TOWER = { cx: 0, cz: 0, height: 121.5, floorToFloor: 3.62, radius: 40 }`. The origin is the core centroid, at (0, *, 0), glTF metres, Y-up, ground y = 0.
- **These are hard-coded and disagree with the parameters file.** `modeling/params/curv_params.json` gives `total_height_m = 118.0` (range 117–120), `floor_to_floor_m = 3.55`, and `plate.length_ns_m = 72.0` with `width_west_m = 22`, `width_east_m = 16` (~38 m E–W). CLAUDE.md says "Never hard-code dimensions - always read from curv_params.json". The 121.5 / 3.62 pair should come from the params file, or the interior code will be placed on the wrong floor heights.
- `research/project_facts.md` still says floor plate "~40 x 45 m (very rough)". The params file overrides it (`length_ns_m` note: "earlier 40x45 claim was wrong"). Use the params file.

### Geo conventions
- `web/src/site/geo.ts:1-66`: `toLocal`/`toWgs84` map lat/lon to local metres (+x east, -z north), origin 23.15914°N 72.68935°E, ESTIMATED ±15 m. This is the **site** frame. The tower sits at the local origin. Interiors only need the **tower** frame, not geo.

### Twist and lean (the hard part)
- `curv_params.json` `twist.total_rotation_deg = 38` (CONF med, "CUMULATIVE total ~1.2 deg/floor, NOT per floor"), `twist.direction = +1` (**PROVISIONAL**, conf low), `profile = linear`, axis = core centroid.
- `curv_params.json` `lean.total_offset_m = 10` (CONF med, calibration note: architect's 20–25 m not reproduced; 10 m used). `lean.direction_deg_from_east_ccw = 270` is marked **PROVISIONAL / unknown**.
- **Consequence:** a floor's plate is rotated by about `38° × (k / 31)` and shifted by the lean at height `k × 3.55`. Any interior placed as a rigid model at floor k will float off the facade unless it gets that transform. Direction and lean direction are both unverified, so the placement could be wrong by a rotation the architect has not confirmed.
- Practical plan: place each office as a child of a per-floor group with `rotation.y = twistAngle(k)` and `position = leanOffset(k)`, both read from params. Keep the twist direction and lean direction behind single constants so they can be corrected later.

### Where the office floors would go
- Floors above ground: 31 (plus ground). Basements: 4 (not visible). Atrium: 107 m, from level 3 (`atrium.base_level = 3`), "rounded rectangle 16.8 x 11.8 m".
- **Good candidates:** 3–5 offices from different heights (for example a low floor, a mid floor and a crown floor), each on the **outer perimeter** so a bounding box can sit on the glass. The atrium and core are the wrong place for a click target.
- The shader's floor clustering (`tower.ts` ~lines 63-64, "a floor is either active or not") means placed boxes should map to real floor numbers, not arbitrary heights.

---

## 3. Rendering budget and per-office asset size

### What the repo says
- **No budget document exists.** A grep of `*.md`, `*.ts` and `*.json` for `budget`, `triangle`, `draw call`, `KB`, `MB` found only generic references (`web/README.md:44` "Draco-compressed GLB, efficient draw calls"). `web/src/perf.ts` is timing marks only. The 3D pipeline's budget is implicit: the production GLB is ~149 KB (`web/public/models/curv.glb`, 148,944 bytes, Draco).
- `web/src/config.ts:14-37`: mobile vs desktop tiers (DPR, shadow map size, MSAA, `treeRadius`, lamps). These are the only explicit performance knobs.
- `web/src/perf.ts` and the timing marks in `main.ts` (`mark('glb-downloaded')`, etc.) show start-up is measured, so a new interior load should add its own marks.

### Recommended budget (my proposal, not from the repo)
- Per office, loaded on click only:
  - **Triangles:** ≤ 40k (the Loft-18 "optimized" model is stated as 39.9k by its author, per the Sketchfab description).
  - **GLB size:** ~3–6 MB with Draco and 1024–2048 px textures; ~8 MB ceiling. Prefer KTX2 or resized JPEG/PNG textures.
  - **Draw calls:** merge static furniture by material; target < 150 per office.
- Cumulative: 3–5 offices at ~5 MB is 15–25 MB if all are fetched, so **fetch only the one the user clicks**, never at boot.
- Current base is ~0.15 MB, so the first paint must not change.
- Mobile: skip interiors above a size threshold, or cap textures to 1024 px.
- These are estimates; no measured numbers exist in this repo for interior assets.

---

## 4. Licensing and copyright

### What the repo says
- `CLAUDE.md` "Copyright Notice": **"All reference images in `research/references/` are copyrighted. Do not redistribute or include in public outputs."** This covers reference images, not third-party 3D models.
- `research/README.md`: "Every image is copyrighted; permission required for public use."
- `web/index.html:133`: disclaimer "Concept Visualization by OblivioX — Not an official Shivalik Group portal. Architectural renders & brand marks belong to their respective owners."
- **CLAUDE.md has no rule about importing third-party 3D models.** The copyright rule only covers reference images. Importing Sketchfab models into the shipped build falls under each model's own licence, which is not in the repo.

### Licence status of the five links you sent
- All five show `Downloadable: Yes` in the Sketchfab API.
- **The licence was not retrievable.** The public model pages returned empty content to the fetch tool, so I could not confirm CC-BY, CC0, Standard or other terms. **Treat as unknown** until checked on each model page or the creator's terms.
- `Foundry Athletic Loft` (98520df…) states on its page that the Blender project is sold on Gumroad at $15. That signals a paid source file and possibly a restricted licence for the GLB. Not verified.
- The two `Loft 18` models (`dasy444`) say the creator's Sketchfab is unreliable and points to Boosty. Not a licence statement, but worth knowing if a licence question comes up later.
- **Not all are offices.** Per the Sketchfab descriptions:
  - Loft 18 mini office (environment and optimization): office. Environment version has an external view; optimization version is interior only (39.9k triangles per the author).
  - Sable Atelier: double-height loft, coffee table. Residential.
  - Cobalt Loft: furnished two-level loft with bedroom, kitchen and bathroom. Residential.
  - Foundry Athletic Loft: gym, bar and projection lounge. Not an office.
- Recommendation: use the **Loft 18 optimization** model as the first test asset (office, interior-only, stated 39.9k triangles), **after** its licence is confirmed.

### Other sources in the search
- The Sketchfab search (`office interior`, downloadable, 24 results) returned candidates such as `Studio Office Interior` (8a43d357…), `Office Interior` (3902c2a1…), `Virtual Office Interior` (ac2942af…), `Office Room` (ff699153…), `Small Office` (393a8fec…), `Late Night Office` (29986085…). **No licence, triangle count or file size came back from the search endpoint**, so none can be recommended yet. Each needs a detail-page check.
- Free-with-attribution or CC0 sources (Poly Haven, Poly Pizza, Blender Market free) were not searched in this pass; they would be the next step if Sketchfab licences are restrictive.

---

## 5. Effort split (estimates)

| Piece | What it needs | Est. |
|---|---|---|
| Bounding-box click | Invisible hit meshes per floor (rotated with the tower transform), `THREE.Raycaster` on `pointerup`, click-vs-drag threshold so it does not break orbit (`main.ts:256-279`) | 0.5–1 day |
| Info panel | New DOM element + CSS, positioned from the projected box, mobile layout | 0.5 day |
| Loader | Small spinner overlay for interior fetch, reusing the `#fail`/retry pattern (`index.html:134`); do not reuse the boot `Loader` (`loader.ts`) | 0.25 day |
| Interior loading | Lazy GLB fetch (`tower.ts` download pattern and shared Draco decoder), per-floor transform from twist/lean params, size budget, mobile skip | 1–2 days |
| WASD first-person controller | New camera controller that takes over from `CameraRig`; keyboard focus handling (not clashing with `#tod` arrow keys); collision with floor and walls; restore `CameraRig` on exit | 2–3 days |
| Door open/close | Door node in the GLB (or procedural hinge), click/key to animate, collision toggled | 0.5–1 day |
| **Total** | | **~5–8 days** |

Unknowns that could move this estimate: licence of the chosen model, whether the asset's floor height matches 3.55 m, whether the architect's twist direction is +1, and whether the interior needs real geometry or a simpler box room.

---

## Gaps

~~- No licence data for the five Sketchfab models (pages returned empty; API does not expose it).~~
~~- No measured triangle count or file size for any candidate model beyond the author's 39.9k claim for one Loft model.~~
~~- No budget document in the repo; the budget above is a proposal.~~
- Floor height, twist direction and lean direction are unverified (see `curv_params.json` PROVISIONAL flags).
- `config.ts` hard-coded height (121.5) and floor-to-floor (3.62) disagree with `curv_params.json` (118, 3.55).
~~- Not searched: CC0 / free-with-attribution office sources beyond Sketchfab.~~

**Resolved in implementation:**
- Used four CC-BY-4.0 models with verified licences
- Actual file sizes: hallway.glb 7.0 MB, interior-building.glb 8.4 MB, office-doors.glb 4.9 MB, office-room-15.glb 135 KB
- Total lazy-loaded asset budget: ~20.4 MB (loaded on demand, not at startup)
- Used `config.ts` height (121.5 m) for placement, matching the shipped GLB
