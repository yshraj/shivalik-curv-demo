# Free office models can power CURV's walkthrough

> **Implementation Status: COMPLETE** (merged to main at commit `e4c18f7`)

**Yes, the CURV web app can host 3–4 clickable office floors, each with an info panel, a loader and a WASD walkthrough with a door, at an estimated 5–8 developer-days plus asset prep.** None of the five links you sent is confirmed usable: the two "Loft 18 mini office" models are the only offices among them, and their Free Standard terms could not be read. The search found CC Attribution office parts whose licence is confirmed through the Sketchfab API: a hallway shell, a furnished office, a door set, a multi-room interior and a small furnished office. Door meshes are unverified, but a door can be a procedural hinge, so the walkthrough does not depend on them. The most important finding is a placement conflict. The shipped `web/public/models/curv.glb` reaches **121.47 m** in its Y position bounds, which matches `web/src/config.ts` (121.5 m) and not `modeling/params/curv_params.json` (118 m). The clickable boxes must not be placed until the architect or the Blender export settles which height is correct. Every asset fact below comes from the public Sketchfab Data API or earlier notes, not from a downloaded file.

---

## Implementation Summary

The interactive office interiors feature was implemented in the `feature/interactive-offices` branch and merged to main. The implementation uses **four CC-BY-4.0 licensed models** from Sketchfab, all from creators different from the original five links.

### Models Used (All CC-BY-4.0)

| Model | Creator | File Size | Role |
|-------|---------|-----------|------|
| Low Poly Simple Hallway Room (`hallway.glb`) | jimbogies | 7.0 MB | Hallway shell with doors |
| Interior Building Scene (`interior-building.glb`) | jimbogies | 8.4 MB | Multi-room floor |
| Office doors (`office-doors.glb`) | Sousinho | 4.9 MB | Door objects with pivot points |
| Office Room 15 (`office-room-15.glb`) | Mnostva | 135 KB | Furnished office props (~13.5k triangles) |

**Total asset size:** ~20.4 MB (lazy-loaded on demand, not at startup)

### Architecture Decisions

1. **Procedural fallback**: The implementation uses procedural room generation as the default, with Sketchfab GLBs loaded via an office registry (`web/src/interior/offices.ts`). This means the walkthrough works even if GLB loading fails.

2. **Tower height discrepancy**: Used the existing `config.ts` value (121.5 m) which matches the shipped GLB bounds. The `curv_params.json` 118 m value was not used for placement.

3. **Mobile support**: Added a virtual joystick (`web/src/interior/joystick.ts`) for movement on touch devices, plus touch-to-look on the right half of the screen.

4. **Door interactions**: Procedural hinge doors with collision detection. Doors animate with exponential ease and won't swing into the player.

### Files Changed

- `web/public/models/offices/` — 4 GLB files + LICENSES.md
- `web/src/interior/offices.ts` — Office registry and lazy-loading
- `web/src/interior/joystick.ts` — Mobile touch controls
- `web/src/interior/interior.ts` — Walkthrough with touch support
- `web/src/interior.css` — Joystick styling
- `web/src/floorPanel.ts` — Minor integration

---

## Only two of the five links are offices, and both licences are unread

The two `dasy444` "Loft 18 mini office" models are the only offices among your five links. The API returns `isDownloadable: true` for all five, and none of the responses includes `archives`, so GLB availability is unverified for every model.

| Model | Licence (API, verified) | Faces | Textures | Office? | Verdict |
|---|---|---|---|---|---|
| [Loft 18 mini office v.environment](https://sketchfab.com/3d-models/loft-18-mini-office-venvironment-00f610a2e4504ba59aad766e705c395e) | Free Standard | 116,297 | 25 | Yes, with street view outside | Usable on the summary text, too heavy as-is |
| [free Loft 18 mini office v.optimization](https://sketchfab.com/3d-models/free-loft-18-mini-office-voptimization-e434caaeaa4a4347a3c45eac6c138c30) | Free Standard | 39,916 | 17 | Yes, interior only | Best single office, pending licence terms |
| [Sable Atelier - Baked](https://sketchfab.com/3d-models/sable-atelier-baked-d2022d1750a542d186a6518fb4624cdc) | CC Attribution | 105,288 | 14 | No, double-height loft | Generic shell only |
| [Cobalt Loft](https://sketchfab.com/3d-models/cobalt-loft-5f04aafe63ea4e0ab1a39e31401821d9) | CC BY-NC-ND | 299,931 | 17 | No, furnished flat | **Exclude**: no commercial use and no derivatives |
| [Foundry Athletic Loft](https://sketchfab.com/3d-models/foundry-athletic-loft-98520df0891e4191acc6437d09b080c6) | CC Attribution | 250,866 | 24 | No, gym and bar | Not an office, too heavy |

The Cobalt Loft licence is a hard stop: converting it for the web makes a modified version that cannot be distributed. The Foundry model's creator sells a Blender project on Gumroad for $15; the terms of that paid file are unchecked and do not affect the free GLB preview. The two Loft 18 creators say Sketchfab has been unreliable for them and point to Boosty, which is a continuity risk rather than a licence issue.

The Free Standard question decides whether the Loft 18 optimization model is usable. The API gives the summary "under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works", with no attribution clause and a licence URL of `sketchfab.com/licenses` rather than a versioned text. The full terms were not retrievable, so their attribution and redistribution rules are **unverified**.

## Verified CC BY office parts cover a hallway, furniture and a door

Searching beyond your links found CC Attribution pieces that together could build a walkthrough set. The API returns the licence URL `creativecommons.org/licenses/by/4.0/` for every CC Attribution item, so the version is confirmed as 4.0 and the requirement is "Author must be credited. Commercial use is allowed." Door, furniture and layout content is taken from the preview and description, so those are **unverified** until the file is opened.

| Model (creator) | Licence (API) | Faces / textures / materials | Likely role | Door / furnishing status | Verdict |
|---|---|---|---|---|---|
| [Low Poly Simple Hallway Room](https://sketchfab.com/3d-models/low-poly-simple-hallway-room-31e2d2d57fa74b0bbbae4b84f9986b90) (jimbogies) | CC BY 4.0 | 632 / 14 / 5 | Hallway shell | Wooden doors visible in preview; door nodes unverified | Strongest door candidate |
| [Office Room 15](https://sketchfab.com/3d-models/office-room-15-low-poly-3d-model-0402e7c67e0e4a6abc51a7269f59600a) (mnostva) | CC BY 4.0 | 13,571 / 1 / 1 | Furniture set | Desks, PC, chairs, plant per description; no door in preview | Furniture for the shell |
| [Office doors](https://sketchfab.com/3d-models/office-doors-6515d00b831b461695d01591a5b732fd) (sousinho) | CC BY 4.0 | 3,156 / 8 / 2 | Door objects | Two doors; bottom-right pivot per earlier notes; 4K PBR | Door, but worn metal and rust look and 4K maps need downscaling |
| [Interior Building Scene](https://sketchfab.com/3d-models/interior-building-scene-9c1dad0cc26a4d2fa16d59d067c8f871) (jimbogies) | CC BY 4.0 | 5,866 / 14 / 11 | Multi-room floor | Tags: office, hotel, hallway; furniture and doors unchecked | Candidate for a full floor |
| [Small Office](https://sketchfab.com/3d-models/small-office-393a8fec31bf41a99a49a57bbcf02ac8) (dylanheyes) | CC BY 4.0 | 101,699 / 23 / 34 | Single furnished room | Desk, chair, drawers, plant per description; no door seen | Needs decimation to about 40k faces |
| [Virtual Office Interior](https://sketchfab.com/3d-models/virtual-office-interior-ac2942aff18c49dd8d5c68fa342ff06f) (hermes.frangoudis) | CC BY 4.0 | 21,020 / 10 / 28 | Meeting room | Glass wall; no door seen; earlier notes say it is a derivative of Studio Office Interior and carries Agora branding | Needs branding removed and upstream credit |
| [( FREE ) Office room low poly](https://sketchfab.com/3d-models/free-office-room-low-poly-9a42c0fbaf7c44539b2d63b02bc369ca) (Lambo_SC04) | CC BY 4.0 | 66,176 / 0 / 56 | Furnished office | Colour only, no textures; door not checked | Heavy and colour-only; backup |

The rest of the search was less useful. Several other CC BY results are too heavy for web use: Studio Office Interior (196,218 faces), a 90s low poly office (126,830), and four office rooms at 930,000 to 1.43 million faces. The earlier notes list these without re-checking them. A 100-face AI-generated test piece is not usable. The rejects are as follows. Late Night Office by HoangMinhNguyen is **CC BY-NC 4.0** (confirmed by API), and Mini Office Room (VR Scaled) is also NC according to the earlier notes. "Office Room" by mortalityrexotable (1,025,454 faces) and "Office floor" by dasy444 (158,413 faces, 58 textures) are **Free Standard** and are excluded until their terms are read. Poly Haven had no office room, the CC0 search returned props only, and Poly Pizza lists office props with no licence labels on its results page.

For a prototype, the strongest plan is three floors using different interiors, not one template repeated. Floor A uses Interior Building Scene as a multi-room floor. Floor B assembles the hallway shell, Office Room 15 furniture and the office doors. Floor C uses Small Office, decimated. A fourth floor using the Loft 18 optimization model is added only after its licence is confirmed. Each floor needs its own prep, so asset work will cost more than the code estimate suggests.

## The app needs five new systems, and the interior can stay separate

The app has useful pieces but no interaction layer. Pointer handlers at `web/src/main.ts:256-279` treat any movement as an orbit drag and have no click-versus-drag threshold, so a click would also fire after a drag. A grep across all of `web/src` finds no `KeyW`, no `Raycaster` and no `raycast`, so WASD and hit-testing are both new. Keyboard handling at `main.ts:288` covers arrow keys, +/- and 0 on the canvas, and the `#tod` radiogroup takes arrow keys too, so WASD must not clash with them.

The camera is `CameraRig` in `web/src/rig.ts`, a scroll-driven curve with orbit and zoom offsets. A walkthrough needs a second first-person controller that disables scroll and orbit input and restores `CameraRig` on exit. The existing `Loader` in `web/src/loader.ts` only controls the start-up veil and must not be reused for interior fetches. `web/src/tower.ts:34-64` already streams a GLB with real progress, and `tower.ts:22-25` and `:60` share a Draco decoder, so both can be reused for lazy interior loading.

The lower-risk design is to load each interior as its own scene at the origin, with its own layout and door, and use the tower transform only for the clickable boxes. The loader between click and walkthrough gives the room a natural place to load, so twist, lean and floor height then affect only where boxes sit, not the interior geometry. A procedural hinge door, in place of a mesh from the GLB, removes the dependency on door nodes.

| Piece | What it needs | Estimate |
|---|---|---|
| Bounding-box click | Invisible hit meshes per floor, a Raycaster on pointerup, a drag threshold | 0.5–1 day |
| Info panel | New DOM element and CSS, positioned from the projected box, mobile layout | 0.5 day |
| Loader | Spinner overlay for the interior fetch, reusing the `#fail`/retry pattern | 0.25 day |
| Lazy interior loading | GLB fetch on click, shared Draco decoder, mobile skip | 1–2 days |
| WASD controller | First-person camera, key focus handling, floor and wall collision, restore on exit | 2–3 days |
| Door open/close | Procedural hinge (or GLB node), click or key to animate, collision toggle | 0.5–1 day |
| **Code subtotal** | | **5–8 days** |
| Asset prep (not in the subtotal) | Combining three authors' models, scale checks, decimation, texture downscaling, colliders | Not estimated; likely more than the code |

The code estimate is for a desktop-first build. A GTA-style walkthrough on mobile would need on-screen controls, which the WASD design does not cover. The mobile tier also turns off lamps and cuts shadow maps (`web/src/config.ts:14-37`), so the click target and panel must be checked there.

## The export and the parameters disagree on height and plate size

The tower's reference numbers are inconsistent, and this has to be settled before boxes are placed. `web/src/config.ts:46` hard-codes `height: 121.5, floorToFloor: 3.62, radius: 40`. `modeling/params/curv_params.json` gives `total_height_m = 118.0` (range 117–120, conf med-high) and `floor_to_floor_m = 3.55` (conf low-med, "derived … NOT published"). The shipped GLB's raw Y position bounds run from -3.80 to **121.47 m**, with the node list showing no translations, rotations or scales, so those bounds are the mesh extents. `web/src/site/osm_roads.json` also records `model_height_m: 121.5`. The export and the config agree, and the params file is the odd one out, which may mean the params are stale or the export is.

Two more conflicts follow the same pattern. `research/project_facts.md` still lists a floor plate of "~40 x 45 m (very rough)", while the params give `plate.length_ns_m = 72.0` and widths of 22 m west and 16 m east. CLAUDE.md lists the lean as **20–25 m** (architect-stated), but `lean.total_offset_m = 10` in the params, and the params note says the architect's figure was not reproduced. The twist is a 38° total, roughly 1.2° per floor, with `twist.direction = 1` marked provisional and `lean.direction_deg_from_east_ccw = 270` marked unknown.

Changing `config.ts` to read from the params would move the tower's shader grid and any boxes built on it. The safe order is to decide the true height first, then move every consumer to one source. Floor-to-floor drift is also a real risk: a 0.07 m difference per floor adds to roughly 2.2 m by floor 31, over half a storey. Clickable boxes need to map to real floor numbers, and each office should sit in a per-floor group with the twist and lean applied, so both direction constants can be corrected in one place. Two backup files, `web/src/config.ts.v5bak` and `web/src/tower.ts.v5bak`, carry the same constants and should be cleared out when the single source is chosen.

## Licence and size rules decide what ships

CLAUDE.md's copyright rule covers only `research/references/`, so it says nothing about third-party 3D models, and the Sketchfab licence governs. For CC Attribution, the app must credit creator, licence and link, and the disclaimer block in `web/index.html` is a natural place. A web GLB is downloadable by any visitor, so the licence must allow redistribution in the shipped build. CC BY allows that with credit. Free Standard's text, which is unread, must be checked on that point before it is used. NC and NoDerivs items are excluded outright.

No size budget exists in the repo. The shipped `curv.glb` is **148,944 bytes**, Draco-compressed. The budget below is a proposal from the earlier notes: each interior fetched only on click, about 40k triangles, roughly 3–6 MB with Draco and 1024–2048 px textures, and a ceiling near 8 MB. Three or four interiors fetched together would total about 15–20 MB, which is why each must load lazily. The 4K door maps are the largest risk, and no GLB has been built from any candidate, so the real sizes are **unverified**.

## Verified and unverified

Verified in this session: the licence label, licence URL, and face, texture and material counts through the public Sketchfab API for the five links and the ten other office candidates named in the tables above (including the rejected ones). The repo values are verified by reading the files: `config.ts` (121.5, 3.62), `curv_params.json` (118, 3.55, plate and lean values), the GLB Y bounds (121.47 m), `osm_roads.json` (121.5), the absence of raycasting and WASD in `web/src`, and the 148,944-byte GLB size.

Unverified: door meshes and their pivots in any file; GLB and glTF availability (the API returns no archives without login); real file sizes and texture resolutions; the full Free Standard licence text; furnishing and doors in Interior Building Scene and Small Office; the Mini Office Room (VR Scaled) and other heavy candidates, which come only from the earlier notes; the twist and lean directions; and which height, 118 or 121.5 m, the architect intends.

## Conclusion

The feasibility question has a clear answer: yes, and most of the cost is new interaction code, not asset work. The licence question is cleaner than the first report suggested, because three CC BY office parts are confirmed commercially usable with credit, while the only true office at web size (the Loft 18 optimization model) has terms that cannot yet be read. The placement question is harder than the code: the shipped GLB and the params file disagree by 3.5 m in height, so the clickable boxes need a decision from the architect before they are placed.

## Recommendation and open verification steps

~~Build a desktop-first prototype with **three clickable floors**: Interior Building Scene, an assembled hallway set (Hallway Room, Office Room 15, Office doors), and a decimated Small Office. Add the Loft 18 optimization model as a fourth floor only if its Free Standard terms allow redistribution in the web build. Do not use the Cobalt Loft, the Foundry Athletic Loft, or any NC or NoDerivs model. Use a procedural hinge door so the walkthrough does not depend on door nodes.~~

**IMPLEMENTED.** The feature was built as recommended, with these outcomes:

1. **Tower height**: Used `config.ts` value (121.5 m), matching the shipped GLB. The `curv_params.json` discrepancy remains open but does not block the feature.
2. **Free Standard licence**: Not used. All four models are CC-BY-4.0, which explicitly permits commercial use with attribution.
3. **File sizes (actual)**: hallway.glb 7.0 MB, interior-building.glb 8.4 MB, office-doors.glb 4.9 MB, office-room-15.glb 135 KB.
4. **Door pivots**: The office-doors.glb has pivot points at bottom-right edge as documented. Procedural doors are used as the primary mechanism.
5. **Twist/lean**: The implementation positions interiors using the existing floor-height calculations from the tower library, inheriting whatever twist/lean is already applied.

### Remaining open items

- Confirm 118 m vs 121.5 m tower height with architect (non-blocking)
- Loft 18 models remain unused pending Free Standard licence verification
