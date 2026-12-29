# Exterior realism: reference study

Scope: research only, for the CURV exterior-realism milestone. The tower geometry is fixed. This study covers glass, exoskeleton and concrete/metal materials, lighting, vegetation, ground and neighbouring buildings, as used in professional Blender/Cycles and other archviz work.

Verification status used below:
- **Verified**: the page was fetched and the statement is on it.
- **Snippet**: the statement comes only from a search-result snippet. Not opened.
- **Unverified**: the claim is from memory or from a source I could not open. Treat as a lead, not a fact.

Several requested pages were thin. Where a page gave no usable technical detail, that is recorded rather than filled in.

---

## 1. The six requested starting points

### 1.1 BlenderArtists: "ArchViz Modern Cliffside Villa, Day/Dusk, Blender Cycles MR rendering"
URL: https://blenderartists.org/t/archviz-modern-cliffside-villa-day-dusk-blender-cycles-mr-rendering/1615642
Status: verified (fetched), thin.

- **What makes it realistic:** Real-scale PBR materials (albedo, roughness, normal). Board-formed concrete, vertical wood slats, low-iron glass. Vegetation scattered to follow the terrain for depth and breakup.
- **Lighting:** Day version uses a sun plus HDRI. Dusk version adds area and IES lights for terrace and pool, with roof rim light and a pool glow for warm/cool contrast. No exposure or HDRI values given.
- **Glass:** Only "low-iron". No reflectance or IOR.
- **Vegetation / ground:** Scattered to terrain; no species, density or ground material given.
- **Camera:** "Composition locked first." No lens or height.
- **Post:** Blender Compositor, light Photoshop touch.
- **Technical:** Cycles, 3840×2160, 1024 samples, OIDN denoise.
- **What CURV lacks vs this:** Real-scale material set with normal maps and a considered day/dusk contrast strategy. CURV has one lighting state and no area/IES accent lights on the built environment.

### 1.2 Chaos CG Connect: "Modern Forest Retreat"
URL: https://cgconnect.chaos.com/showcase/projects/f0d188d6-modern-forest-retreat
Status: verified (fetched), thin.

- **What makes it realistic:** Layered forest ground cover and trees rather than a bare ground plane. Randomised density and scale in scatter.
- **Lighting:** "Natural" light; no sun, HDRI or sky numbers.
- **Glass:** Not described.
- **Vegetation / ground:** GeoScatter for trees, ferns and ground cover, with random density and scale; geometry instancing for performance.
- **Camera:** Not given.
- **Post:** None; the artist states the image is a direct Cycles render.
- **Technical:** Blender + Cycles only, GPU, adaptive sampling, 4K in about 3 minutes.
- **What CURV lacks vs this:** CURV's trees are uniform round balls. The reference shows that mixed ground cover and irregular scatter sell "real" more than any shader does.

### 1.3 Blender3DArchitect: "Office exterior with Blender Cycles" (profile)
URL: https://www.blender3darchitect.com/architectural-visualization/office-exterior-with-blender-cycles-profile/
Status: verified (fetched), thin.

- **What makes it realistic:** Full-site modelling, heavy glass and vegetation, bespoke assets. Materials from Poliigon and Quixel.
- **Lighting:** Two HDRI Sky textures. One for illumination; a second, weaker one so the visible sky is smooth and dark. No strength values. Area lights and IES point lights placed in the interior and on some exterior vegetation.
- **Vegetation / ground:** Graswald, Scatter, Terrascape named; no parameters.
- **Camera / post:** Not covered.
- **Technical:** 4500×3000, 2500 samples, about 4 hours on an RTX 2080 Ti. A second weaker HDRI is a useful trick: a dark-ish smooth sky so reflections and visible sky read as sky, not a bright wall.
- **What CURV lacks vs this:** Multi-sky lighting control; layered ground and vegetation with named tools.

### 1.4 Blender3DArchitect: "The Mill House, external visualization"
URL: https://www.blender3darchitect.com/architectural-visualization/the-mill-house-external-visualization-with-blender-and-cycles/
Status: verified (fetched), very thin.

- **Facts given:** Blender 2.8, Cycles CPU only, 1000 samples at 4K. Most textures from CC0Textures (https://cc0textures.com). Main design by Wingårdh (credit).
- **Not given:** Vegetation, ground, sun, HDRI, exposure, camera, post.
- **Useful takeaway:** Consistent CC0 material base across the scene. Real-scale architecture models.

### 1.5 Blender3DArchitect: "Bulvar apartments with Blender and E-Cycles"
URL: https://www.blender3darchitect.com/architectural-visualization/bulvar-apartments-with-blender-and-e-cycles/
Status: verified (fetched), empty of technical detail. The article links to a BlenderArtists thread with the artist's process notes; I did not open that thread. Recorded as a lead only.

### 1.6 Blender3DArchitect: "Tower external visualization with Cycles"
URL: https://www.blender3darchitect.com/architectural-visualization/tower-external-visualization-with-cycles/
Status: verified (fetched), no technical detail. The article says "we don't have many details about project development or workflow." Blender 2.8 + Cycles, GTX 1070. Not usable as a technical source.

### 1.7 Supporting fetched pages (glass and materials)

**Blender3DArchitect, architectural glass in Cycles**
URL: https://www.blender3darchitect.com/blender-cycles/architectural-glass-cycles/
Status: verified (fetched), no numbers. Refers to Villa Överby (artist SoulToSqueeze), whose glass-walled house uses Cycles. Settings are said to be on the BlenderArtists thread; not opened.

**Chaos Enscape blog, "Best practices: glass in architectural design"** (now https://blog.chaos.com/best-practices-glass-in-architectural-design)
Status: verified (fetched). This is the most numerically useful source found.
- Enscape normalises Revit's reflectivity so "medium" renders at about **4% F0** reflectance, with the top end near **12%**.
- Revit's default glazing reflectance is very low, so curtain walls read as having no glass. The article recommends raising it for believable exterior reflections.
- Glass IOR about **1.52** (typical window glass). Architectural glazing often uses IOR near 1.0 for low distortion; this is an argument for a thin-pane or Fresnel-only approach.
- Autodesk Insight VLT values quoted: Single Clear 0.88, Double Clear 0.78, Double Low-E 0.74, Triple Low-E 0.66, Quad LoE 0.62.
- Tinted glass shifts the colour of transmitted light, which ray-traced sun shadows carry onto interior surfaces.
- No mullion or frame guidance.

**S2ArchViz, IOR guide for Corona**
URL: https://s2archviz.com/ior-in-corona-renderer-guide-realistic-materials/
Status: verified (fetched).
- Glass (common) 1.50; Glass (crown) 1.52; Glass (flint) 1.62–1.75; Concrete 1.45–1.55; Aluminium 1.39; Chrome 2.97.
- No reflectance or roughness numbers. Warns that high IOR without roughness maps looks unnaturally polished. This matters for CURV: a single polished IOR on every glass pane produces the "sheet of plastic" look.

**BlenderArtists, "ArchViz: Archicad to Cycles, calibrating daylight and materials against an approved reference"**
URL: https://blenderartists.org/t/archicad-to-cycles-calibrating-daylight-and-materials-against-an-approved-reference/1656209.md
Status: verified (fetched). Most practical method page in this set.
- Blender 5.2.2 LTS, Cycles CPU, **AgX** view transform.
- Diffuse bounces raised 4 → 6. Direct clamp **0** (disabled). Indirect clamp default 10, the commenter uses **30**.
- Test glass: Principled, white base, roughness 0, **IOR 1.45**, transmission 1.
- One sun; balance interior with exposure and AgX, not a second fake sun. Area lights set to Portal over large openings to help sampling.
- Avoid large fill lights behind the camera (flattens the image).
- Glass diagnostics with the same camera: (1) check face orientation for coincident or flipped faces; (2) hide the glazing and measure the brightness change; (3) swap in a plain test glass to see whether the tint is from the imported material. This is directly applicable to CURV's striped glass investigation.
- Calibrate colour and roughness under a neutral light first, then lock them.

**BlenderArtists, "Park Tower"**
URL: https://blenderartists.org/t/park-tower/1395252.md
Status: verified (fetched). Thin, but two useful facts:
- HDRIs used from Poly Haven: `venice_dawn_1`, `kloetzle_blei`, `drackenstein_quarry`.
- Vegetation, Scatter 5 and Transportation add-ons used for surroundings and traffic. Neighbouring context is added by scatter and traffic, not by hand-modelled blocks.
- Filmic (not ACES) used; colour correction and lightening the centre of the frame for depth.
- A commenter notes sky reflection at glazing angles on the facade is what sells the glass.

### 1.8 Additional references (search results, opened where noted)

| # | Reference | URL | Status | Why it matters |
|---|---|---|---|---|
| A | Corona forum glass IOR thread (anecdotal) | via s2archviz / Corona forums | Snippet | Suggests Fresnel IOR 1.5–3.0 with glossiness 1.0 and a light greenish-white level; warns against >2–2.5. Anecdotal, not documentation. |
| B | CGArchitect spandrel layering thread (2013, not Blender) | https://forums.cgarchitect.com/82701-exterior-viz-glass.html | Snippet | Spandrel as a two-layer build: regular glass with reflection/refraction underneath, mirror-like top layer at low overlay. Not opened. |
| C | LBL Window database (measured glazing spectra) | https://windows.lbl.gov/ | Snippet/PDF listing | Measured spectral reflectance/transmittance for real commercial glazings, including coated low-e. Best source for matching a real product's tint. |
| D | Vitro Solarban 70 Optiblue product data (steel blue-grey, high VLT) | https://www.arcat.com/spec-doc/vitro-architectural-glass-formerly-ppg-glass-41842/08_81_00ppg/txt | Snippet | Example of a real low-e curtain-wall glass; numeric VLT/reflectance not in the snippet. Use the NFRC datasheet. |
| E | Enscape-style spandrel/opacifier description (camdocs / glassonweb case study) | https://glassonweb.com/article/20-farringdon-street-case-study | Snippet | Spandrel opacity by frit, film or paint on an unexposed surface, or shadow-box construction. A case study with ~50% VLT high-selectivity glass for a low solar gain façade. |
| F | Poly Haven HDRI library | https://polyhaven.com/hdris | Verified licence; HDRI grid did not load in my fetch | Used by the Park Tower artist (see above). |

No reference was found that quantifies a real high-rise's visible reflectance angle by angle. A study in Building and Environment notes that glazing reflectance is angle-dependent, so a single figure will not describe every view.

---

## 2. Required per-reference fields (summary table)

For the six requested pages, and the supporting pages, the fields below are the ones the sources support. Blank cells mean the source does not say.

| Source | Glass | Lighting / exposure | Vegetation & ground | Camera | Post |
|---|---|---|---|---|---|
| Cliffside villa (BA) | low-iron glass, no values | sun + HDRI; dusk IES/area accents; no exposure | terrain-following scatter | locked comp, no lens | Compositor |
| Modern Forest Retreat (Chaos CG) | not described | "natural" | GeoScatter trees/ferns/cover, random density | not given | none |
| Office exterior (B3DA) | not described | 2 HDRI Skies (second weaker) | Graswald, Scatter, Terrascape | not given | not given |
| Mill House (B3DA) | not described | not given | not given | not given | not given |
| Bulvar (B3DA) | not described | not given | not given | not given | not given |
| Tower (B3DA) | "nice close-ups to the facade" | not given | not given | not given | not given |
| Enscape glass guide | ~4% F0 medium, ~12% top; VLT 0.62–0.88 | n/a | n/a | n/a | n/a |
| Archicad→Cycles calibration | Principled IOR 1.45, roughness 0 test glass | AgX; one sun; clamp 0/30 | n/a | avoid rear fill | none |

---

## 3. Synthesis: top 10 techniques for a real-time Three.js scene fed by a Blender-baked GLB

Ranked by expected visual impact on CURV's stated problems. Numbers are from the sources above unless marked unverified.

1. **Replace the striped glass with a spandrel-aware, two-layer glass material.** Vision glass: low-e tint, roughness about 0.02–0.05 with a roughness map so panes vary, IOR 1.52 (crown) for Fresnel. Spandrel panels: an opaque, frit-like coloured layer (opacifier), not a flat colour. If the stripes follow floor lines, they may be spandrel-vs-vision contrast rather than shader banding. This is my inference from the calibration thread's diagnostic method (hide glazing, swap test glass), not a sourced fact; test it on CURV before acting.
2. **Give glass real reflectance.** Target about 4–12% F0 at normal incidence, with a sky-coloured environment (see 4). Revit-style near-zero reflectance is the reason curtain walls look like nothing. Verify against the data sheet of the actual low-e product (VLT 0.62–0.78 for double/quad low-e and clear double, from the Autodesk Insight numbers).
3. **Per-pane variation.** Subtle roughness, tint and a few reflection-level differences per panel, driven by a baked texture (UV-mapped per floor or per panel). Uniform panes are the strongest "CG" tell in glass.
4. **Sky-coloured environment reflection, not a generic HDR.** Use a sky-only HDRI (Poly Haven `citrus_orchard_road_puresky` is a candidate, time/weather unverified) so the glass reflects a believable sky gradient. Keep a second, weaker sky for the visible background, as the Office-exterior article does.
5. **Exoskeleton material response.** Off-white concrete-like or painted metal with roughness 0.45–0.7 and a roughness/AO map, not a single flat white. Geometry is fixed; only material and UV changes are allowed. Use a sub-pixel micro-normal to break the plastic sheen.
6. **Tone mapping and exposure: one sun, then balance with exposure and AgX (or ACES in three.js).** Do not add fill lights behind the camera. Use a lower direct clamp, and a higher indirect clamp, in Blender (direct 0, indirect 30 per the calibration thread) so the bake is clean.
7. **Ground and roads from baked PBR, not procedural colour.** Asphalt and concrete with a real normal map, kerb edges, and wear/dirt masks. Procedural single-colour ground is the most obvious "game" signal.
8. **Vegetation: real trees and layered ground cover, not spheres.** Mixed species, random scale and density, ground cover under trees. The Chaos forest reference shows scatter density and scale randomisation matter most. Alpha-tested cards for shrubs and grass.
9. **Neighbouring buildings with detail.** Facade rhythm (window grid, balconies, colour variation), not plain boxes. Use scatter/instancing for repetition, with two or three material variants to break repetition.
10. **Camera: a real-lens feel.** Mid focal length (about 35–50 mm equivalent, from the usual archviz convention; unverified against the sources here), camera at pedestrian or low-street height for the hero view, and a clearly locked horizon. Post effects (light bloom, slight vignette) should be subtle; large bloom reads as a game.

### Numeric reference card (what the sources give)

| Quantity | Value | Source |
|---|---|---|
| Glass IOR (common / crown / flint) | 1.50 / 1.52 / 1.62–1.75 | S2ArchViz |
| Test glass IOR (Principled) | 1.45 | BlenderArtists calibration |
| Visible reflectance, "medium" / top end | ~4% / ~12% F0 | Chaos Enscape blog |
| Visible reflectance regulatory ceiling (Thai study snippet) | ≤30% | search snippet (not opened) |
| VLT: single clear / double clear / double low-e / triple low-e / quad low-e | 0.88 / 0.78 / 0.74 / 0.66 / 0.62 | Autodesk Insight, via Chaos blog |
| Diffuse bounces | 6 (raised from 4) | BlenderArtists calibration |
| Clamp: direct / indirect | 0 / 30 (default indirect 10) | BlenderArtists calibration |
| Concrete IOR | 1.45–1.55 | S2ArchViz |
| Samples (BA examples) | 1000 (Mill House, 4K), 1024 (cliffside, 4K), 2500 (office, 4500×3000) | Blender3DArchitect, BlenderArtists |
| Sun elevation, exposure, HDRI strength | not sourced | unverified |
| Typical archviz focal length | 35–50 mm | unverified (convention, not sourced) |

---

## 4. Gaps and limits

- The six requested pages are thin. Only the Chaos forest page and the calibration thread gave substantive technical content. Most Blender3DArchitect pages name tools but not settings.
- The 8–30% visible reflectance range in the brief is not supported by any source I opened. The Chaos blog supports ~4–12%. The 30% figure appears only as a regulatory ceiling in a search snippet.
- No source gave sun elevation, exposure or HDRI strength values for a tropical or Indian site.
- I did not find a reference study with side-by-side real photographs of a twisting tower in Gujarat; the Gujarat-specific references come from the brief, not from research.
- A Corona glass IOR forum thread and the CGArchitect spandrel thread were read only as search snippets.

---

## 5. Sources

- https://blenderartists.org/t/archviz-modern-cliffside-villa-day-dusk-blender-cycles-mr-rendering/1615642
- https://cgconnect.chaos.com/showcase/projects/f0d188d6-modern-forest-retreat
- https://www.blender3darchitect.com/architectural-visualization/office-exterior-with-blender-cycles-profile/
- https://www.blender3darchitect.com/architectural-visualization/the-mill-house-external-visualization-with-blender-and-cycles/
- https://www.blender3darchitect.com/architectural-visualization/bulvar-apartments-with-blender-and-e-cycles/
- https://www.blender3darchitect.com/architectural-visualization/tower-external-visualization-with-cycles/
- https://www.blender3darchitect.com/blender-cycles/architectural-glass-cycles/
- https://blog.chaos.com/best-practices-glass-in-architectural-design
- https://s2archviz.com/ior-in-corona-renderer-guide-realistic-materials/
- https://blenderartists.org/t/archicad-to-cycles-calibrating-daylight-and-materials-against-an-approved-reference/1656209.md
- https://blenderartists.org/t/park-tower/1395252.md
- https://forums.cgarchitect.com/82701-exterior-viz-glass.html (snippet)
- https://windows.lbl.gov/ (snippet)
- https://www.arcat.com/spec-doc/vitro-architectural-glass-formerly-ppg-glass-41842/08_81_00ppg/txt (snippet)
- https://glassonweb.com/article/20-farringdon-street-case-study (snippet)
- https://polyhaven.com/hdris
