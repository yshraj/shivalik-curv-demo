# Shivalik CURV - Architectural Analysis for 3D Reconstruction

Basis: INI Design Studio drawings (elevations, sections, plans for ground / 16th / 33rd floor, massing diagram) plus ~20 INI/Shivalik renders. **No photographs of the built tower were available**, so everything here describes the *design* as published, not as-built. Confidence tags: High / Med / Low.

File refs are in `references/`. Short names: ELEV = `02_twisted_geometry/curv_elevations_drawing_006.jpg`, SECT = `..._sections_drawing_007.jpg`, MASS = `..._massing_concept_diagram_008.jpg`, P33 / P16 / P00 = floor plans (`..._33rd_009`, `..._16th_010`, `08_surroundings/curv_ground_floor_plan_site_011`).

## 1. Silhouette and proportions

- Tapered, leaning "twisted cylinder": wide, near-vertical base, then a gentle lean that gives a pinched waist and a visible overhang on one side; top reads as a slimmer oval capped by a flat roof. (Med-High; renders d105/c040/d133/d134)
- Lean 20-25 m over ~120 m = 9.5-11.8 deg equivalent (INI). Overhang is on a single side, so from the "lean" elevation the tower looks like a leaning cylinder, and from the orthogonal elevation (ELEV right) it looks like an hourglass with a diagonal seam. (High)
- Slenderness (height : plate width) in renders ~2.5-3 : 1. Plate ~40 x 45 m + 117-120 m height gives ~2.6-3.0 : 1. Consistent. (Med)
- **Warning:** the ELEV image is ~1.8 : 1 (height : width) if measured in pixels, which does *not* match this. The published image appears to be vertically compressed or cropped. Use ELEV for *relative* geometry (bay count, level lines, diagonal seam, lean ratio) and use plan scale bars for absolute width. Do not take absolute height from pixels. (Med)

## 2. Footprint / floor plate

- Plate = D-shape: curved (semi-elliptical) edge facing the curved road to the W/NW and a straight chord facing the plaza on the E. (High, P00/P16/P33)
- Approx. extents from P16 scale bar: ~38-41 m (E-W) by ~43-47 m (N-S). (Low-Med; 15 m scale bar only partly legible)
- Layout (typical, P16): outer ring of ~20 radial office modules fanning from a curved 2 m passage; passage arcs around the east side of a central **rounded-rectangle atrium** (~18 x 13 m, Est.); two wedge/triangular **service cores** (stairs, lifts, toilets, shafts) sit N and S of the atrium; a terrace/fin zone on the straight chord side. (High)
- Perimeter columns: ~14 dark column points along the curved edge at ~6 m pitch, plus a few on the chord side. These are the plan trace of the exoskeleton. (Med)

## 3. How the shape changes bottom to top

- Compare P00 -> P16 -> P33: the **core, atrium and inner passage stay in the same place**; the **outer D-shaped perimeter ring and its column ring slide/rotate around them**. At ground the outer office fan fully wraps the west; at 33rd it has swung so the north-west offices are cut back and replaced by terrace gardens, and the fin-fan on the east chord has grown. (High on qualitative; the quantitative angle below is Est.)
- MASS step 4: "Geometric transformation by rotating floor plate along the central axis". Step 3 shows the core as two vertical slabs that do not move. (High)

## 4. Rotation pattern

- Stated: 38 deg (INI/Designboom, wording ambiguous) and 1 deg per floor (WAC/Designboom). 38 deg *per floor* is impossible.
- **Best reading: ~38 deg total base-to-top, ~1.2 deg per floor (32 floors).** That is linear, and it reconciles both statements. (Med-High)
- Linear vs eased: the diagonal seam in ELEV (right) is nearly a straight line from base-left to upper-right, with slight curvature at the top and bottom. => **linear rotation with slight easing at top**, Low-Med. Start with linear.
- Direction: viewed in plan with north up, the outer ring migrates north and the chord side faces more NE with height, i.e. appears **counter-clockwise** going up. (Low; verify against a north-oriented site plan)
- Rotation centre: the core/atrium axis (central), per MASS step 4. (Med)
- The 20-25 m lean is **not** explained by rotation about the core alone with a ~20 m plate radius (rotation of 38 deg moves a point 20 m off-axis by only ~13 m). Likely the plates are both rotated and translated, or the rotation axis is offset. **Model both parameters (theta(i) and lean offset(i)) and fit to silhouette** in ELEV and in renders. (Med - this is the biggest modeling risk.)

## 5. Exoskeleton and facade

- White exoskeleton: continuous horizontal ring beams/spandrels at every floor + vertical (and slightly inclined, following the twist) members at the column ring, forming a rectangular-ish grid of "picture frames" with glass recessed behind. (High; c009 worm's-eye, ELEV)
- Bay count around visible face: ~9 bays across the front elevation of ELEV, ~32 bays high. (Med)
- Glazing is dark blue-grey, strongly reflective in blue-hour renders, lighter/whiter at sky-reflection angles (c009). High-performance (per Shivalik). Spec unknown. (Med)
- Horizontal discontinuity: a thicker band with a different pattern at roughly the 20th floor (ELEV left at y~430) and in renders a dark band with a thin warm-gold strip at about two-thirds height. Probably a refuge/MEP floor and accent lighting. (Low-Med)
- Facade-to-frame connection: unpublished. Renders show glass set behind (inboard of) the frame with a visible reveal depth equal to roughly 0.3-0.5 m. Treat as unitised curtain wall bolted to slab edge, frame outboard. (Low)
- Frame grid follows the rotated plates, so each ring is a planar D-shape rotated slightly from its neighbours; in the leaning view this reads as a smooth ruled surface. Rendering at 32 discrete plates with straight members between adjacent plates reproduces it. (Med)

## 6. Atrium and its effect on geometry

- 107 m (not 170 m) vertical atrium from the level-3 green terrace to near the roof, E/NE oriented for daylight. (High on 107, from plans + text)
- Fixed in plan; the rotating perimeter exposes different portions of it as terraces and balconies. The atrium is bounded by curved white balcony rings with planters (c004, c042, d124); skylight/glazed roof at top. (High)
- Offices around it open to it; the atrium is a dominant visual in interior references but nearly invisible from outside except through the glazing near the E/NE chord side. (Med)

## 7. Roof and top floors

- Roof is the D/oval plate with a low parapet, a louvred plant screen at the top centre (ELEV left), and a roof terrace with restaurant and amenities. Oval roof shows a dark circular element in the aerials (c037, c008). (Med)
- Level 33 plan: cafe/restaurant, business-development centre, terrace gardens and the atrium top. (Med)

## 8. Ground level

- Podium: the tower has a low base; entrance portal (orange-framed opening) and silver sculpture at drop-off in the plaza; curved landscape lines continue the geometry; 4 basement levels of parking; ramp access (P00, c005). (Med)
- Surroundings: neighbour towers around; a dark square block SW and a tan tower W in aerials; ring road curves around W/N; plaza and green belt to E. (Med)

## 9. Details that make it instantly recognisable

1. The **lean/twist silhouette** with a single-side overhang and pinched waist.
2. **White exoskeleton grid** on **dark reflective glass**, ring beams every floor.
3. **D-shaped / oval plan** with flat parapet roof.
4. **Dark band + thin warm line** at ~2/3 height.
5. **Entrance portal (orange frame) + silver sculpture** at the base.
6. **Curved landscape and driveway** at the base.
7. Warm lit windows at night (d109).

## 10. Confidence summary

| Parameter | Value used | Confidence |
|---|---|---|
| Total height | 117-120 m (use 118 m) | Med-High |
| Floors | G + 31 | Med-High |
| Floor-to-floor | ~3.7 m (118 / 32) | Low-Med |
| Plate size | ~40 x 45 m D-shape | Low-Med |
| Twist | ~38 deg total, linear, CCW up | Med (angle) / Low (direction) |
| Lean | 22 m (range 20-25) | Med |
| Atrium | 107 m, 18 x 13 m | High (height) / Low (plan size) |
| Structure | central cores + perimeter exoskeleton | High |
| Glass colour | dark blue-grey, reflective | Med |
| Frame colour | white | High |

---

# E. 3D Reconstruction Blueprint (Three.js / Blender)

**Coordinates:** Y up, metres; origin = core centre at ground floor level. Plan X = E (chord side), Z = S.

## Step 1 - Plate outline
- Build one D-shaped outline: half-ellipse (semi-axes ~20 m x 22 m, centre on the chord) + straight chord ~44 m. Trace it from P16 at 1 px = 1/12 m. Optional: use P00 and P33 to pick variation.
- Create the **inner passage arc** (radius ~16 m from the chord midpoint) and the **atrium rounded-rectangle** (18 x 13 m) and the **two wedge cores**. These are **fixed** (do not rotate) - extrude them straight up through all floors.

## Step 2 - Plates and rotation
- 32 plates, floor-to-floor 3.7 m (ground slightly taller, ~5 m with double-height lobby - Low).
- For plate i (0..31): `theta_i = theta_total * ease(i/31)`, theta_total = 38 deg, ease = linear initially; rotate about the vertical axis through the core centroid.
- Add `offset_i = lean_total * s(i/31)` along the lean direction, lean_total = 22 m, s(t) = t (linear) or smoothstep. Fit offset and theta jointly: overlay the silhouette from ELEV (left and right) on the model's orthographic render and adjust.
- Plate slabs: 0.35 m thick; slab edge = frame ring.

## Step 3 - Exoskeleton
- At each plate, place the perimeter column ring: ~14 points along the arc + 3-4 on the chord (positions from P16).
- Vertical members: connect column point k of plate i to point k of plate i+1 (straight beams -> ruled surface). Cross-section ~0.45 x 0.45 m (Low).
- Ring beams/spandrels: the outline of each plate, 0.6 m deep x 0.35 m out, white (#EDEDEA, roughness 0.55, slight AO).
- Optional diagonal read: the twist itself produces diagonals; do not add extra diagonals (none visible in sources).

## Step 4 - Glazing
- Glass panel in each bay, inset 0.3-0.5 m behind frame. Colour dark blue-grey (#2E3F55), high reflectance (metalness 0, roughness 0.05, transmission 0.1-0.2 for night emissive leaks, environment-map reflections).
- Band floor at ~2/3 height (floor ~20): darker spandrel band + thin warm line (emissive #C99A4A) - Low-Med.
- Night: random lit windows warm white, ~35% of bays.

## Step 5 - Atrium and terraces
- Atrium void through the stack from L3 to roof, rounded-rect, white balcony rings every floor with green planter strips, glazed skylight at top, garden at L3.
- Terrace floors on the chord side with a fan of vertical white fins (P33 shows this clearly).

## Step 6 - Roof
- Flat D plate with 1.2 m parapet, louvred plant screen, roof-terrace pavilion (restaurant), dark circular element (c037).

## Step 7 - Ground and site
- Podium: ground plate with double-height lobby, entrance portal at the base on the chord side facing plaza (orange frame ~5 m wide x 8 m high Low), silver sculpture at driveway, drop-off loop, landscape belts following arcs (P00).
- Surrounding massing: use boxes/cylinders for the neighbour towers visible in c037/c008; see missing_references.md - positions are rough.

## Step 8 - Validation checklist
1. Silhouette overlay vs ELEV left & right (outlines).
2. Silhouette from 3/4 views vs d105, c040, d133, d134.
3. Plan overlay at floors 0/16/31 vs P00/P16/P33 (core fixed, ring moves).
4. Bay count: ~9 across x 32 high.
5. Night look vs d109.

## Known gaps that block exact modeling
Floor-to-floor, true plate dimensions, true twist angle/direction, glass/frame details, roof plan, podium details - see `missing_references.md`. Obtain INI CAD drawings or request a sheet set; calibrate to the first on-site photographs when available.
