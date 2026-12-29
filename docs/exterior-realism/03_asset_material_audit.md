# 03. Asset and material audit: why CURV looks synthetic

Scope: read-only audit of the current `exterior-realism` checkout (HEAD `3fc619b`). No source, model or test was changed. Experiments ran on a dev server on port 4211 and wrote only to the scratch directory.

Evidence sources: GLB JSON chunks (parsed directly), `web/src/*.ts` with line references, fixed-camera captures from `web/tools/cams.mjs` with toggles, and the docs in `V8_REPORT.md`, `docs/redesign/*`, `deliverables/redesign/v2/*`.

---

## 1. GLB audit

### 1.1 Files

| File | Bytes | Codec | UVs | Notes |
|---|---|---|---|---|
| `web/public/models/curv.glb` | 148,944 | Draco | none | Byte-identical to `modeling/exports/shivalik_curv_v3_web.glb` (md5 `a88bbc…`). |
| `web/public/models/curv_lm.glb` | 399,316 | Draco | `TEXCOORD_1` on all 9 prims | Lightmap build. `_BAKE` per-vertex attribute on `Frame_Members`. |
| `mobile/public/models/curv_lm.glb` | 399,316 | Draco | same | Byte-identical to the web `_lm` file (md5 `07a638…`). |
| `web/public/models/curv_lm_b.webp` | 98,400 | WebP, RGB | n/a | 1024×1024 atlas B (AO / sky visibility / ground irradiance, gamma 2.2). Mobile copy identical (md5 `1ff9c7…`). |

Gzip sizes in `web/dist`: `curv.glb` 121.9 KB, `curv_lm.glb` 361.8 KB. The Draco wasm and JS are 192 KB and 512 KB raw (108 KB gzip for the JS).

### 1.2 Claim check: "nine meshes, no TEXCOORD_0, only TEXCOORD_1"

**Confirmed, with one correction.** There are nine primitives, one per node, all `mode=4`, all Draco-compressed. `curv.glb` has **no UV set at all** (no `TEXCOORD_0`, no `TEXCOORD_1`). `curv_lm.glb` has only `TEXCOORD_1`. The correction: the baked UV layer is not a material UV. It is a lightmap layout that `make_lm_glb.mjs` renames from `TEXCOORD_0` to `TEXCOORD_1` (`modeling/scripts/make_lm_glb.mjs:3,54`). The source Blender export does carry one UV layer (`bake_lightmaps.py:22-24`), but that layer does not reach the web GLB.

### 1.3 Per mesh (curv.glb, identical in v3_web)

Triangles come from the index accessor count. Vertices come from the POSITION accessor. Bounds are in glTF metres (Y up).

| Node / mesh | Material (runtime) | Tris | Verts | Y range (m) | Attributes (web) | Attributes (lm) | Real name vs content |
|---|---|---|---|---|---|---|---|
| `CURV_Atrium_Floor` | `CURV_Slab` | 17,268 | 25,548 | −0.4 … 116.4 | POSITION, NORMAL | + TEXCOORD_1 | **Misnamed.** Covers the full height: it is the floor-slab stack, not an atrium floor. |
| `CURV_Atrium_Shaft` | `CURV_Glass` | 5,884 | 5,884 | 0 … 118.4 | POSITION, NORMAL | + TEXCOORD_1 | **The whole glass envelope**: one mesh, no pane geometry. |
| `CURV_Core_N` | `CURV_Core` | 16 | 36 | 0 … 120 | POSITION, NORMAL | + TEXCOORD_1 | **Misnamed.** Holds both cores: 16 tris is two triangular prisms, and z spans ±18.9 m. |
| `CURV_Frame_Members_000` | `CURV_Frame_White` | 25,332 | 42,686 | −1.2 … 116.4 | POSITION, NORMAL | + TEXCOORD_1, `_BAKE` | Exoskeleton members and ring beams (cream). Largest mesh. |
| `CURV_Frame_RefugeBand_020` | `CURV_Frame_DarkMetal` | 1,756 | 2,008 | 0 … 121.5 | POSITION, NORMAL | + TEXCOORD_1 | Dark louvre band at about floor 20 plus the top ring. |
| `CURV_Podium_Portal` | `CURV_Accent_Warm` | 36 | 72 | 0 … 3.4 | POSITION, NORMAL | + TEXCOORD_1 | Entrance portal. |
| `CURV_Podium_Ramp` | `CURV_Paving` | 12 | 24 | −3.8 … −0.1 | POSITION, NORMAL | + TEXCOORD_1 | Ramp. |
| `CURV_Roof_Parapet` | `CURV_Roof` | 752 | 1,174 | 116.4 … 117.6 | POSITION, NORMAL | + TEXCOORD_1 | Parapet. |
| `CURV_Sculpture` | `CURV_Sculpture` | 96 | 98 | −0.3 … 7.6 | POSITION, NORMAL | + TEXCOORD_1 | Silver entrance sculpture (metal, env reflection). |
| **Total** | 9 materials | **51,152** | 77,530 (web) / 79,914 (lm) | | | | **9 draw calls**. |

Notes:
- The `_lm` files are Draco, and their vertex counts are higher (+2,384 in total) because the lightmap UV seams split vertices.
- Every material in the GLB (including its `KHR_materials_specular` on four materials) is **overwritten by name** in `web/src/tower.ts:360-386`. The GLB material data is therefore dead weight. In `curv_lm.glb` every material is a flat 0.8 grey, roughness 0.5 (`lm` build, no extensions), so nothing in the file describes the look.
- The `_lm` GLB materials carry no textures. The GLB contains **zero images**.
- Within the GLB there is no texture map, no KTX2, no lightmap image, and no normal map. The only image in the whole runtime path is `curv_lm_b.webp`.

### 1.4 Which meshes need real UVs

Current runtime shading is procedural (`tower.ts:135-175`, `glazing.ts`, `bake.ts`). It uses world-space position, so it does not need UVs at all. Real PBR maps (albedo, normal, ORM) need a UV set on the mesh. The table lists what each mesh needs.

| Mesh | Tris | Current shading | Needs real UVs for maps? | Recommendation |
|---|---|---|---|---|
| Atrium_Floor (slab) | 17,268 | Flat colour + shader mottling (`tower.ts:147-155`), lightmap | Yes, if a concrete map is wanted | Triplanar in shader first (no UV work). Add a cylindrical unwrap (u = arc length in m, v = height) only if a baked map is needed. |
| Frame_Members (exo white) | 25,332 | Flat colour, roughness 0.48, per-vertex bake, shader cast texture (`tower.ts:139-173`) | Yes, for a paint/roughness map | Cylindrical unwrap generated by a gltf-transform script (no geometry change). Triplanar is the fallback. |
| Atrium_Shaft (glass) | 5,884 | Shader pane/mullion pattern on `cvArc` and `vWPos.y` (`tower.ts:209-243`, `glazing.ts`) | No | Keep shader. The pane grid is already a de facto UV (`cvArc` in metres, `y` in metres). |
| Core_N | 16 | Flat colour | No | Triplanar (16 tris, cheap). |
| RefugeBand (DarkMetal) | 1,756 | Shader louvres from world Y (`tower.ts:342-358`) | No | Keep shader. |
| Roof_Parapet | 752 | Flat colour | Optional | Triplanar. |
| Podium Ramp / Portal | 48 | Flat colour | Optional | Add planar xz UVs (24 verts, trivial). |
| Sculpture | 96 | Env-reflective metal | No | Keep. Env quality matters more than maps. |
| Ground planes | n/a (PlaneGeometry) | Painted canvas (`ground.ts:486-530`) | Already have 0..1 UVs | Replace canvas with tiling albedo + normal, UV scaled in metres. |
| Roads | n/a (per-tri UVs) | Vertex colour + shader pavers (`roads.ts:121-130`, `335`) | Has UVs | Tiling asphalt / paver textures in world units. |
| Trees (cylinder trunks) | CylinderGeometry | Flat vertex colour | Trunk only | Bark map on trunk UVs (Cylinder has default UVs). |
| Tree lobes (icosahedron) | 80 faces at LOD0 | Vertex colour, `deleteAttribute('uv')` (`trees.ts:105-119`) | No | Leaf-card alpha atlas, several leaf shapes (fringe cards already have UVs). |
| Neighbour boxes | 12 tris each, instanced | Shader windows from `aSize` (`buildings.ts:156-200`) | Box UVs exist (0..1 per face) | Facade albedo/normal atlas mapped through `uv × aSize`. |

Conclusion: **only the tower's slab and exoskeleton, and possibly the neighbour boxes, need new UVs for PBR maps.** Everything else can be triplanar, shader-driven or a tiling texture in world units.

---

## 2. Tower rendering: what each surface is, and the banding

### 2.1 Material by material

**Exoskeleton (`CURV_Frame_White`), `web/src/tower.ts:135-173`**
- `MeshStandardMaterial`, colour `#eeece6`, roughness 0.48, metalness 0.02 (line 137). Test-only variant `?fx=exomat` changes it to `#d9d5cc`, roughness 0.6 (line 136).
- Night glow is applied in the emissive chunk (line 172). Concrete cast texture is shader code (lines 147-155, behind `fx('facade')`). Its normal is a fake bump from a value-noise derivative (lines 158-165).
- The per-vertex bake attribute `_BAKE` drives it (`bake.ts:33`). There is no texture.

**Glass (`CURV_Glass`), `tower.ts:187-338`**
- `MeshPhysicalMaterial`, colour `#2b4670` (or `#3c4e66` with `panes`), roughness 0.05, `ior` 1.8, `specularIntensity` 1, `specularColor` `#c4d6ea`, `envMapIntensity` 2.3, opaque (`transparent: false`). Lines 187-191.
- Mullions every 1.45 m around the curve (`cvMull`, line 213) and a transom line at each floor pitch `F2F` (`cvTran`, line 214). These are **analytic lines in the fragment shader**; there is no pane or mullion geometry.
- Spandrel: opaque dark band across the bottom 0.8 m and top 0.45 m of each floor (`cvSpan`, line 224).
- Room behind the glass: interior mapping in three planes (`tower.ts:268-303`), per-floor and per-bay occupancy hashes, a daylight term, and a fake column (`glazing.ts:83-89`).
- Reflection: Schlick Fresnel `fres` (line 310). Environment comes from `glass.envMap = sky` (line 413) and a PMREM of the sky shader with a 400 m floor plane (`lighting.ts:52-61`). The city probe (`probe.ts`, wired at `main.ts:123`) is **desktop only** (`!q.mobile`). Mobile has sky-only reflections.
- Sky wash: a vertical gradient by height (`tower.ts:312-326`).
- Per-pane variation: tint from hash per pane (`glazing.ts:15-20`), tilt normals (`tower.ts:245-254`), and an oil-canning waviness term (`tower.ts:256-265`).

**Core (`CURV_Core`), `tower.ts:362`.** Flat MeshStandard `#5e5d57`, roughness 0.9, no maps.

**Slab (`CURV_Slab`), `tower.ts:361`.** Flat MeshStandard `#8f8c84`, roughness 0.84, plus the bake atlas on indirect light (`bake.ts:80-105`). Cast mottling is shader-only.

**Roof (`CURV_Roof`) and paving (`CURV_Paving`).** Flat colours (`tower.ts:365,367`).

**Louvre band (`CURV_Frame_DarkMetal`), `tower.ts:341-358`.** Shader stripes from world Y: `cvSlat = gridLine(vWPos.y, pitch, 0.11)`.

### 2.2 Horizontal banding: sources ranked, with evidence

**Experiment.** I ran `web/tools/cams.mjs` at day, against the dev server on 4211, with `glass_close`, `glass_mid` and `neighbours` views, and four variants: default, `?fx=-spandrel`, `?fx=-exo`, `?fx=-glazing`. Output is in `/private/tmp/claude-502/s/054840307927/scratchpad/audit/cams-*/`, downsampled copies in `.../audit/small/`.

Observations, at `glass_close_day`:
1. **Default:** the cream horizontal bands (members and ring beams) dominate. The glass between them reads as a cream and blue grid. This is the stripe read the brief describes.
2. **`-exo` (exoskeleton hidden):** the cream bands disappear. The curtain wall reads as continuous curved glass with fine verticals. **Dark horizontal floor lines remain** at every floor pitch. They come from the glass shader (`cvTran` at `tower.ts:214` and spandrel at `tower.ts:224`), not from geometry.
3. **`-spandrel`:** changes the default image very little. The cream members and ring beams hide the spandrel bands.

Ranked causes:

| Rank | Source | Type | Evidence |
|---|---|---|---|
| 1 | **Exoskeleton members and ring beams** (`CURV_Frame_Members_000`, cream, rough 0.48) | GLB geometry, flat untextured material | `-exo` removes the cream bands. v2 baseline records the same. |
| 2 | **Transom line at each floor pitch and spandrel band** (`tower.ts:214,224`) | World-Y shader pattern on the glass | Dark floor lines persist with `-exo`. Both are keyed to `F2F`. |
| 3 | **Louvre band** (`CURV_Frame_DarkMetal`, shader stripes at `tower.ts:352-353`) | Shader + GLB | Appears only at about floor 20 (`curv_params.json:feature_band`). |
| 4 | Sky reflection gradient (`tower.ts:312-326`) | Vertical gradient | Does not produce horizontal rhythm; it varies with height only. Not a cause of banding. |
| 5 | Glass GLB strips | **Not a cause.** `CURV_Atrium_Shaft` is one 5,884-tri mesh with no per-floor strips. | GLB audit above. |

So the banding is **not** GLB glass strips. It is the cream exoskeleton's geometry, read against a shader pattern of dark floor lines keyed to floor-to-floor height. The v2 investigation (`deliverables/redesign/v2/glass`) reached the same conclusion from visual evidence.

### 2.3 Other tower defects (evidence in the capture)
- The glass has no pane edge, reveal or frame geometry. The mullion lines have a 3 cm half-width (`gridLine` takes a half-width, `glazing.ts`/`tower.ts:213`), so they are about 6 cm wide and alias at distance.
- The reflection is one PMREM of a flat floor plus a sky shader (`lighting.ts:57-61`). Nothing above horizon except sky. That is why the lower curtain wall has no city reflection on mobile.

---

## 3. Neighbourhood, ground, vegetation and context

### 3.1 Data source
- Site data: `web/src/site/site_data.json` (406 KB). Built by `web/tools/osm_extract.py` from OpenStreetMap. Content: 496 nodes, 229 roads, 41 buildings, 65 areas (`meta` plus those lists). This is the only real-world data path.
- Parameters: `modeling/params/curv_params.json` (source of truth for the tower).
- `web/src/site/network.ts` builds the road graph.
- No image, texture, HDRI or PBR asset is loaded by the web app. Everything else is generated in code.

### 3.2 Ground (`ground.ts`)
- Three planes at 3,800 m, 1,000 m and 280 m (`ground.ts:685-715`), each with a painted `CanvasTexture`. Desktop texture 2,048 px, mobile 1,024 px (`config.ts:25-33`).
- The paint routine (`ground.ts:486-530`) fills OSM land-use polygons with flat colours. It has a legacy grid mode (`?site=legacy`).
- Material: `MeshStandardMaterial`, roughness 0.93, no normal map, no albedo detail beyond the painted polygons. The ground is dry sand by design (`RESULTS.md`).
- Texel density: the far layer is 1.9 m per texel and the near layer 0.14 m per texel. Only the near layer is sharp.
- Realism problems: flat colour fields, no wear, no tyre or pedestrian paths in texture, no contact darkening at kerbs and base of trees. Canvas textures are blurry at mid distance.

### 3.3 Roads (`roads.ts`)
- Four `BufferGeometry` ribbons (`roads.ts:121-130`): road surface, sidewalks/kerbs, markings, footways. Per-triangle vertex colours, one `uv` per vertex.
- Layering at grade (`roads.ts:8-12`): footway 0.03, road 0.06, pad 0.062, markings 0.075, sidewalk 0.17. Kerbs are raised slabs.
- Road material: `roughness 0.9`, vertex colour, and a shader paver pattern `wh(floor(w))` with joint darkening (`roads.ts:~360-383`). Cracks only with `FX_WEAR` (desktop).
- Markings: `MeshStandardMaterial` with polygon offset, flat colour, drawn within `MARK_R` = 900 m (`roads.ts:17-18`).
- Realism problems: flat asphalt colour, paver grid visible at distance, markings with no wear or dirt, no kerb shadow.

### 3.4 Trees (`trees.ts`)
- Trunk: `CylinderGeometry` open-ended, 5 to 7 sides (`trees.ts:125`).
- Canopy: each cluster is `IcosahedronGeometry(1, detail)`. Detail is 1 (80 faces) at LOD0 and 0 (20 faces) at LOD1 and LOD2 (`trees.ts:83,213`).
- Shape: each vertex is pushed out by `bump = 0.72 + 0.5·lo + 0.2·hi`. Two octaves of value noise (`trees.ts:95-98`). That makes a lumpy sphere, which reads as a **rounded ball**. The core sits inside its leaf cards (`core = 0.5 to 1`).
- Normals are faked to point up (`trees.ts:101-104`): `(0.55, 0.62+0.5, 0.55)` weighting. This removes shadow pockets, so clusters read as smooth balls.
- Colour: three-stop palette by height, no texture (`trees.ts:105-110`).
- Leaves: `fringeGeo` places `PlaneGeometry` cards on each lobe (`trees.ts:313-351`) with an alpha mask from a procedural 256 px canvas of 320 (desktop 480 with `FX_TREES`) ellipses (`trees.ts:286-312`). The mask is the same for every tree.
- Instancing: `InstancedMesh` per kind and LOD (`trees.ts:680-697`). Desktop: 3 LODs × 5 kinds (rain, neem, column, palm×2 weights). Mobile uses `mobile = true` (`trees.ts:205`).
- Scrub: `InstancedMesh` of icosahedrons (`trees.ts:726-768`) and alpha-tested cards (`trees.ts:784-801`).
- Realism problems: spherical canopy silhouette, no branch or trunk shape, one leaf mask for all trees, no leaf-scale colour variation, faked normals, little contact shadow.

### 3.5 Ground cover (`groundcover.ts`, `?fx=scrub`)
- Tufts: `IcosahedronGeometry(1, 0)` domes (`groundcover.ts:68-112`), placed from OSM `grass` and `park` polygons. Gravel: `IcosahedronGeometry`, `MeshStandardMaterial` roughness 0.92 (`groundcover.ts:242-251`). Instanced.
- Realism problems: tufts are faint at distance, and phones get no gravel (`V2_VISUAL_BASELINE.md`).

### 3.6 Neighbouring buildings (`buildings.ts`)
- One `InstancedMesh` of a 1×1×1 `BoxGeometry` for all buildings, 12 triangles each, one draw call (`buildings.ts:156-170`). Stats: `proceduralTris = count × 12`.
- Footprints from OSM (`buildings.ts:101-123`). Heights from tags, with a storey-based fallback (`buildings.ts:44`). Illustrative infill only inside `landuse=construction` parcels (`buildings.ts:63-67,127`).
- Material: `MeshStandardMaterial`, colour white × per-instance tint (`aTint`), roughness 0.72. Windows are a fragment-shader grid from `aSize` (`buildings.ts:176-200`).
- Skyline: `skyline.ts:32-36` defines three rings of seeded silhouettes at 800 m, 1,200 m and 1,800 m. Geometry is random boxes with setbacks, drawn with a `ShaderMaterial` and fog disabled (`skyline.ts:240-262`).
- Realism problems: boxes with uniform windows, no balconies, no mullion or spandrel detail, no roof plant, washed out by haze. Silhouettes are random, so they do not read as real towers.

### 3.7 Props and people
- `props.ts`: cars are `BoxGeometry` bodies with vertex colour (`props.ts:40-47,140`), benches and bollards are cylinders or boxes, hedges are `BoxGeometry` with 6×2×2 segments (`props.ts:204-233`), blob shadows are a shared canvas texture (`props.ts:246-263`).
- `people.ts`: low-poly figures from `IcosahedronGeometry(…, 0)` and cylinders (`people.ts:58-87`), instanced per kind (`people.ts:203-212`), blob shadows (`people.ts:190-192`). The CLAUDE.md "visual regression" lacks any screenshot assertion (see §5).
- `context.ts`: street lamps as `InstancedMesh` poles and heads, with 21 m pools (`context.ts:163-183`).
- Traffic: `traffic.ts` (913 lines) builds morphed boxes (`V8_REPORT.md`).

### 3.8 Sky, light and environment
- Sky: procedural shader in `sky.ts`. Cloud noise is a 256 px `DataTexture` (`sky.ts:390-414`), with cumulus layers. No photographic sky.
- Light: `DirectionalLight` (intensity 3, 4096 shadow on desktop, 1024 on phone) + `HemisphereLight` (`lighting.ts:29-42`). Fog is `FogExp2` (`lighting.ts:22`).
- Environment: `PMREMGenerator.fromScene` of the sky shader + 400 m floor plane (`lighting.ts:51-72`), size 128 (phone) or 256 (desktop) (`config.ts:27,33`). **No HDRI is loaded anywhere in the web or mobile source.** (`grep` for `hdri` in `web/src` and `mobile/src` returns nothing.)
- Tone mapping: ACES by default, `?tm=agx` and `?tm=neutral` available (`main.ts:53,97`).
- No post-process AO on the environment except desktop GTAO (`RESULTS.md`).

---

## 4. Draw calls and triangles

Measured runtime figures come from `V8_REPORT.md` (headless capture, all six stops, four times of day). I did not re-measure them here.

| Surface | Desktop max | Phone max | Budget (desktop / phone) |
|---|---|---|---|
| Draw calls | 170 | 89 | 200 / 90 |
| Triangles | 1,459,001 | 384,258 | 1.5 M / 400 k |
| JS heap | 185 MB | 127 MB | n/a |

Static tower: 9 draw calls, 51,152 triangles (§1.3). Everything else is instancing and vegetation. Both budgets have little headroom, so realism gains must come from materials and maps, not extra passes or geometry.

Shadow: `fitshadow` (`towershadow.ts`) fits the shadow frustum to the tower and is re-rendered only on time-of-day change (`lighting.ts:31-33`).

---

## 5. Test configurations

### 5.1 Web (`web/playwright.config.ts`)
- `testDir: tests`, `testMatch: *.spec.ts`. Timeout 180 s per test, `expect` 30 s, `retries: 0`, `workers: 1`.
- Server: `npm run build && npm run preview` on port 4173, `reuseExistingServer: true`.
- Launch: `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` (SwiftShader, software GL).
- Projects: `desktop` (1440×900), `tablet` (iPad gen 7, Chromium, 820×1180), `mobile` (iPhone 13 descriptor, Chromium).
- Spec counts (`test(` occurrences): `curv.spec.ts` 11, `interior.spec.ts` 14, `loader.spec.ts` 20, `spatial.spec.ts` 6, `story.spec.ts` 7. Unit specs under `tests/unit/`. Projects multiply these: `V8_REPORT.md` and `RESULTS.md` report 210 cases across three projects.
- Full run time: not measured (I did not run the suites). Not run in full since the last glass change (`RESULTS.md`).

### 5.2 Mobile (`mobile/playwright.config.ts`)
- `testDir: tests` (one file, `app.spec.ts`, 26 `test(` calls). Timeout 150 s, `workers: 2`, `fullyParallel`.
- Server: `npx vite build && npx vite preview --port 4173 --strictPort`, `reuseExistingServer: false`.
- Projects: `iphone-390`, `android-360`, `iphone-430` (all Chromium emulation with `Pixel 5` descriptor, `isMobile`, `hasTouch`, DPR 1). WebKit only with `WEBKIT=1` or `WEBKIT=/path/to/pw_run.sh`. The 92-case mobile result in `RESULTS.md` uses the local WebKit build 2388 wrapper.

### 5.3 Screenshots and visual testing
- **No Playwright screenshot assertions** (`toHaveScreenshot`/`toMatchSnapshot` not used in either project). CLAUDE.md says "Playwright visual regression". That is not implemented. Captures are written by standalone scripts (`web/tools/cams.mjs`, `web/tools/capture.mjs`, `web/tests/audit/*.mjs`, `web/tests/loader/shots.mjs`) and reviewed by eye.
- `test-results/` directories are empty.

### 5.4 Known flaky or failing tests (from the docs, not re-run)
1. `web/tests/loader.spec.ts:124` "long tasks outside the declared blocking steps stay inside the responsiveness budget": 6.3 s against 900 ms under SwiftShader. Also fails on the starting commit (8,047 ms desktop, 6,109 ms mobile). A pre-existing software-GL problem, not caused by V8.
2. `tests/interior.spec.ts:46`: one failure in an earlier partial run, passed on rerun. Cause not investigated (`RESULTS.md`).
3. Mobile footnote test: failed in full runs while the cloud intro was still moving the text. Fixed by waiting for the intro (`RESULTS.md`).
4. A tablet layout assertion was wrong for tablet width. Corrected and passing.

Interior tests and spatial tests are out of scope for this milestone, as the brief requires.

---

## 6. Assets on disk

| Location | Contents | Used by runtime? |
|---|---|---|
| `web/public/models/` | `curv.glb` (149 KB), `curv_lm.glb` (399 KB), `curv_lm_b.webp` (1024², 98 KB) | Yes |
| `web/public/` | 1.4 MB total (models plus `draco/`) | Yes |
| `mobile/public/models/` | `curv_lm.glb`, `curv_lm_b.webp` (identical to web) | Yes |
| `mobile/public/media/` | 55 WebP files, 7.9 MB (hero, stills, tour panoramas, entry poster) | Yes (mobile walk) |
| `modeling/exports/` | GLB exports v1 to v3 (`shivalik_curv_v3_web.glb` is the shipped source) | No (source) |
| `modeling/renders/` (PNG) | 249 calibration and comparison renders | No |
| `modeling/renders/mobile/` | **748 MB, gitignored (`.gitignore:58`)**: three PureSky HDRIs (about 17 MB each, `assets/hdri/*.hdr`), PBR tree and furniture models with EXR normal and roughness maps (`assets/models/*`), entry and stills renders | **No.** No reference in `web/src` or `mobile/src`. |
| `research/references/` | 30 reference files (copyrighted, do not publish) | No |
| `web/src/*.ts.v5bak` | 11 old backups (gitignored by `*.v[0-9]bak`, `.gitignore:38`) | No |

KTX2 and Basis: none in use. The Basis transcoder ships in `mobile/dist/vendor/basis/` (15 KB JS, 527 KB wasm) but no `.ktx2` file exists in the repo.

### 6.1 Bundle and transfer sizes (from `dist`)

Web (`web/dist`, gzip):
- `three-*.js` 216 KB, `context-*.js` 169 KB, `index-*.js` 38 KB, `index-*.css` 4 KB.
- `models/curv.glb` 122 KB, `models/curv_lm.glb` 362 KB (what the desktop loads by default with `bake`).
- `draco/draco_decoder.js` 108 KB gzip, `draco_decoder.wasm` 192 KB raw.

Mobile (`mobile/dist`, gzip):
- `three-*.js` 188 KB, `context-*.js` 172 KB, `draco_decoder-*.js` 150 KB. Three Draco decoder copies are present (`draco/`, `assets/draco_decoder-*`, `assets/draco_wasm_wrapper-*`).
- `models/curv_lm.glb` 362 KB, `vendor/basis/basis_transcoder.wasm` 527 KB raw.
- `media/tour/*/*.webp`: 160 to 470 KB each.

`RESULTS.md` records the cold-load numbers under throttling: the tower appears after 6.1 s on a 1.6 Mbit/s, 150 ms, 4× CPU profile.

---

## 7. Ranked: what drives the synthetic look

Ordered by visual impact on the brief's list. Evidence is from captures in §2.2 and code in §§2-3.

1. **Exoskeleton is a flat, untextured cream MeshStandard.** One 25k-triangle mesh, one colour, one roughness, no maps (`tower.ts:135-137`, `Frame_Members_000` in the GLB). It reads as painted plastic and creates the stripe read. The per-vertex bake does not add surface detail. Evidence: `-exo` capture.
2. **Glass has no pane geometry.** Mullions and transoms are shader lines with 3 cm and 5.5 cm half-widths (`tower.ts:213-215`, `glazing.ts:22-27`). Per-floor dark lines are keyed to floor-to-floor height (`tower.ts:214,224`). The reflection is a PMREM of a flat sky and floor plane (`lighting.ts:57-61`). Evidence: `-exo` capture shows the floor lines remain.
3. **No PBR texture maps anywhere.** Materials are colour plus roughness only (§1.3). Concrete, metal and glass have no normal, ORM or albedo variation. Mottling is shader noise (`tower.ts:147-155`). This is the root of the "game" read on concrete.
4. **Lighting and environment are procedural.** No HDRI; the sky is a shader and the environment is a PMREM of it (`lighting.ts:51-72`). The only city reflection is desktop-only (`main.ts:123`). Mobile glass reflects sky alone.
5. **Vegetation is spherical.** Icosahedron lobes with two octaves of noise and faked up-facing normals (`trees.ts:82-110`). One alpha mask for every tree (`trees.ts:286-312`). This is the strongest "ball" cue.
6. **Ground is flat painted colour.** Canvas from OSM polygons (`ground.ts:486-530`), roughness 0.93, no normal or albedo detail, 1.9 m per texel at the far layer (`ground.ts:685-715`).
7. **Roads are vertex-coloured ribbons with a shader paver grid.** No asphalt map or wear by default; markings are flat (`roads.ts:335,392`).
8. **Neighbouring buildings are boxes.** One instanced `BoxGeometry` with shader windows (`buildings.ts:156-200`). Skyline silhouettes are random boxes (`skyline.ts:32-36`).
9. **Concrete slab and core have no maps.** Flat `#8f8c84` and `#5e5d57` (`tower.ts:361-362`), roughness 0.84 and 0.9.
10. **No real photographic sky or cloud detail.** Procedural cloud noise (`sky.ts:390-414`).
11. **Tooling gap.** No visual-regression assertion, so "looks realistic" is not tested (§5.3).

---

## 8. Recommended per-mesh UV and material plan

Constraint: the geometry does not change. Only materials, UVs, textures and lighting change.

| Mesh (node) | UV plan | Material plan | Maps |
|---|---|---|---|
| `CURV_Atrium_Floor` (slab, 17,268 tris) | Phase 1: none (triplanar in shader). Phase 2 if a baked map is needed: generated `TEXCOORD_0`, u = arc length (m), v = height (m), by a gltf-transform script. Keep `TEXCOORD_1` for the lightmap. | Slab: albedo + normal + ORM at 1 m-per-texel scale. Keep shader mottling as a detail layer. | albedo, normal, ORM (2K) |
| `CURV_Frame_Members_000` (exo, 25,332 tris) | Generated `TEXCOORD_0` (cylindrical, as above). Fallback: triplanar. Keep `_BAKE`. | Keep colour `#eeece6`. Add a finish map: roughness variation, and a fine paint or weathering normal. Do not change geometry. | albedo (tint only), normal (fine), ORM (2K) |
| `CURV_Atrium_Shaft` (glass, 5,884 tris) | None. Use `cvArc` and `y` (metres) as the pane coordinate space. | Keep MeshPhysical. Improve reflection source (city probe on mobile at low res). Keep shader lines, and retune their width to the pixel footprint. | optional ORM for dirt only |
| `CURV_Core_N` (16 tris) | None (triplanar). | Concrete finish, same as slab. | shared concrete set |
| `CURV_Frame_RefugeBand_020` (1,756 tris) | None. Keep world-Y louvre shader. | Metal louvre finish. | optional ORM |
| `CURV_Roof_Parapet` (752 tris) | None (triplanar). | Concrete or stone cap. | shared concrete set |
| `CURV_Podium_Ramp` / `Portal` (48 tris) | Add planar xz `TEXCOORD_0` (24 verts). | Paving or stone. | shared paving set |
| `CURV_Sculpture` (96 tris) | Keep. | Metal, lower roughness, env-reflective. Keep. | none |
| Ground planes (`PlaneGeometry`, existing UVs) | Existing 0..1, scale to metres via `repeat`. | Replace canvas albedo with a tiling ground set. Keep OSM canvas as a low-res mask or splat. | albedo, normal, roughness (tiling, 2K) |
| Roads (`roads.ts`, per-vertex UVs) | Existing per-vertex UVs; set scale in metres. | Asphalt tiling set; paver set for pavements. Keep markings on separate material. | albedo, normal, roughness |
| Trees: trunks (`CylinderGeometry`) | Existing UVs. | Bark tiling set. | albedo, normal |
| Trees: canopy (lobes) | None (triplanar or vertex noise). | Replace sphere lobes with denser leaf cards; add 4 to 8 leaf-mask variants in one atlas. | leaf atlas (alpha) |
| Neighbour boxes (`BoxGeometry`, existing UVs) | Existing per-face UVs scaled by `aSize`. | Facade atlas: window grid, spandrel and mullion detail, instanced with `aTint`. | albedo, normal, roughness (1K atlas) |

Budget: texture memory will rise. The phone budget (`V8_REPORT.md`: 90 draw calls, 400 k tris) must stay, so new maps must not add meshes. Measure each map's GPU memory and frame cost separately, and consider KTX2 only after measuring quality and transfer size.

Asset sourcing: the local HDRIs and PBR sets under `modeling/renders/mobile/assets/` are gitignored, untracked and not referenced by the app. Their licence status is covered by `docs/exterior-realism/02_asset_licences.md` (another agent's file); I did not verify it.

---

## 9. Experiment log

| Run | Command | Output |
|---|---|---|
| Default, nospan, noexo, noglaz (day; glass_close, glass_mid, neighbours) | `node tools/cams.mjs http://127.0.0.1:4211/ <dir> --tods=0 --views=… [--q=fx=-spandrel\|-exo\|-glazing]` | `/private/tmp/claude-502/s/054840307927/scratchpad/audit/cams-{default,nospan,noexo,noglaz}/` |
| Downsampled copies | `sips -Z 900` | `…/scratchpad/audit/small/` |
| GLB parse | `python3 …/scratchpad/audit/glbjson.py <files>` | stdout |

Not measured here: frame time, GPU memory, draw calls and triangles at runtime. Use `V8_REPORT.md` for those.
Not run: full Playwright suites (instructed not to).
Dev server on port 4211 was stopped after the captures.

---

## 10. Ranked summary (for the caller)

1. Flat cream exoskeleton material (no maps, single roughness) is the main stripe source. §2.2.
2. Glass has no pane geometry; floor lines and mullions are shader patterns; reflections come from a flat PMREM. §2.1, §2.2.
3. No PBR textures in the whole runtime. §1.3, §7.3.
4. No HDRI; environment is procedural; city reflection is desktop only. §3.8.
5. Vegetation is spherical lobes with faked normals and one leaf mask. §3.4.
6. Ground is a flat painted canvas. §3.2.
7. Roads are vertex-coloured ribbons with a shader grid. §3.3.
8. Neighbours are instanced boxes with shader windows. §3.6.
9. Concrete slab and core are flat colours. §2.1.
10. Procedural sky. §3.8.
11. No visual regression assertions. §5.3.
