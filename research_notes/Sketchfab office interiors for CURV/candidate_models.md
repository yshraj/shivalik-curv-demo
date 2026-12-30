# Sketchfab candidate office interiors for CURV

> **Status: SUPERSEDED** — The original five candidates were not used. The implementation selected four CC-BY-4.0 models from other creators. See the final selection in `web/public/models/offices/LICENSES.md`.

Scope: read-only check of five Sketchfab models. Nothing was downloaded, installed, committed, logged in, or commented on.

Method and source quality:
- Sketchfab MCP `sketchfab-model-details` (needs the 32-char UID, not the full URL). Works, no auth needed for these fields.
- Public Sketchfab Data API `https://api.sketchfab.com/v3/models/<uid>` (metadata JSON). This was the main source for license, counts and downloadability.
- Model web pages and `https://sketchfab.com/licenses` returned empty content through WebFetch (JS-rendered). Not used for facts.
- `archives` came back `null` for all five (needs auth), so glTF/GLB availability, file sizes and texture resolutions are **unverified**.

## Summary table

| # | Model | Creator | License (exact Sketchfab label) | Downloadable | Faces (API) | Vertices (API) | Textures (API count) | Materials | Office? |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Loft 18 mini office v.environment | dasy444 | Free Standard | Yes | 116,297 | 76,745 | 25 | 29 | Yes (office + street view outside) |
| 2 | Sable Atelier - Baked | amirchyk | CC Attribution | Yes | 105,288 | 53,461 | 14 | 26 | No (double-height loft, coffee table, bronze details) |
| 3 | Cobalt Loft | amirchyk | CC Attribution-NonCommercial-NoDerivs | Yes | 299,931 | 170,019 | 17 | 57 | No (furnished apartment) |
| 4 | Foundry Athletic Loft | amirchyk | CC Attribution | Yes | 250,866 | 153,415 | 24 | 28 | No (gym, bar, projection lounge) |
| 5 | free Loft 18 mini office v.optimization | dasy444 | Free Standard | Yes | 39,916 | 20,595 | 17 | 19 | Yes (office, interior only) |

Stats above: downloadCount / viewCount from the API: #1 1,147 / 4,315; #2 561 / 2,754; #3 1,025 / 3,690; #4 226 / 989; #5 2,856 / 8,866. `animationCount` is 0 for all five. `faceCount` is the Sketchfab-reported value; treat as approximate triangle count.

## Per-model notes

### 1. Loft 18 mini office v.environment
- URL: https://sketchfab.com/3d-models/loft-18-mini-office-venvironment-00f610a2e4504ba59aad766e705c395e
- Creator: dasy444
- License: **Free Standard** (API `license.label`). API requirements text: "Under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works." No attribution line appears in that text. Full Free Standard terms were not retrievable; **attribution and redistribution rules unverified**.
- Downloadable: Yes (API).
- Poly: 116,297 faces / 76,745 verts (API). Heavier than needed for web.
- Textures: 25 textures, resolution unverified.
- Interior: described as an office with an external street/palm environment for the window view. Rooms and furniture implied by "office" description; door geometry **unverified**.
- Creator note: the creator says Sketchfab has been unreliable for them and points to Boosty. Not a license issue, but a continuity risk.
- Verdict: usable commercially on the license text. Too heavy as-is; the optimized sibling (#5) is the better pick, unless you need the window view.

### 2. Sable Atelier - Baked
- URL: https://sketchfab.com/3d-models/sable-atelier-baked-d2022d1750a542d186a6518fb4624cdc
- Creator: amirchyk
- License: **CC Attribution** (API label; slug `by`). Requirements: "Author must be credited. Commercial use is allowed."
- Downloadable: Yes.
- Poly: 105,288 faces / 53,461 verts. Textures: 14.
- Interior: a double-height loft with a basalt coffee table, glass and warm bronze details; baked lighting. Not an office.
- Verdict: CC BY, commercial OK with credit. Not an office; only useful as a generic loft shell. Door geometry unverified.

### 3. Cobalt Loft
- URL: https://sketchfab.com/3d-models/cobalt-loft-5f04aafe63ea4e0ab1a39e31401821d9
- Creator: amirchyk
- License: **CC Attribution-NonCommercial-NoDerivs** (slug `by-nc-nd`). Requirements: "Author must be credited. No commercial use. Modified versions can not be distributed."
- Downloadable: Yes.
- Poly: 299,931 faces / 170,019 verts. Textures: 17. Materials: 57. Heaviest of the five.
- Interior: furnished two-level apartment (living room, bedroom, workspace on mezzanine, kitchen, bathroom).
- **Flag:** NC + NoDerivs. Cannot be used in a commercial product, and converting/optimizing it for the web would be a modified version that can't be distributed. Exclude unless CURV is strictly non-commercial and you accept no derivatives. Not recommended.

### 4. Foundry Athletic Loft
- URL: https://sketchfab.com/3d-models/foundry-athletic-loft-98520df0891e4191acc6437d09b080c6
- Creator: amirchyk
- License: **CC Attribution** (slug `by`). Requirements: "Author must be credited. Commercial use is allowed."
- Downloadable: Yes.
- Poly: 250,866 faces / 153,415 verts. Textures: 24.
- Interior: strength gym, stocked bar, projection lounge under steel trusses. Not an office.
- Note: the creator sells an editable/baked/HDR Blender project on Gumroad for $15. That is a separate paid product; nothing here suggests the CC GLB preview is restricted, but the paid files' terms are **unverified** and not checked.
- Verdict: CC BY, commercial OK with credit. Not an office.

### 5. free Loft 18 mini office v.optimization
- URL: https://sketchfab.com/3d-models/free-loft-18-mini-office-voptimization-e434caaeaa4a4347a3c45eac6c138c30
- Creator: dasy444
- License: **Free Standard** (same text as #1, see above).
- Downloadable: Yes. Highest download count of the five (2,856) and most views (8,866).
- Poly: 39,916 faces / 20,595 verts (API). Creator's description also says "Triangles: 39.9k" on the sibling page. This is the lightest and most web-friendly model.
- Textures: 17 textures, resolution unverified. Materials: 19.
- Interior: office interior only (no external environment). Office, loft, minimalism tags. Rooms and furniture described only generically; door geometry **unverified**.
- Verdict: best fit for the CURV request among the five. Free Standard license, commercial use permitted under the license text, light enough for a web GLB. Still need to inspect the node tree for door meshes.

## Answers to key questions

**1. Free + downloadable + commercial web use allowed?**
- Yes by license text: #5 (free optimization) and #1 (environment), both Free Standard.
- Yes with credit: #2 Sable, #4 Foundry (both CC BY). These are not offices.
- No: #3 Cobalt (NC, NoDerivs).
- Attribution beyond a simple credit line: none found. Free Standard attribution and redistribution details are **unverified** (full license text not retrieved).

**2. Separate door/room geometry usable for open/close animation?**
- **Unverified for all five.** None of the descriptions mention separate door objects. The node tree needs to be inspected from a downloaded file, which was out of scope (read-only constraint). This is the first thing to check on #5 and #1.

**3. File size and poly budget for a web GLB?**
- File sizes: **unverified** (archives not exposed without auth).
- Poly estimate from Sketchfab counts: #5 ~40k faces is a reasonable web budget. #1 ~116k is workable with Draco and texture compression. #2/#4 ~105k–250k and #3 ~300k are heavy for a multi-model web scene.

## Gaps and flags

- **Office coverage is thin.** Only the two dasy444 Loft 18 models are actually offices. The other three are lofts/gym/bar. Clear the bar on #5 for the office and be aware the 3-4 bounding box plan may need more office sources.
- **Full Free Standard license text not retrieved.** The sketchfab.com/licenses page and model pages were empty to WebFetch. Confirm attribution and redistribution rules on the Sketchfab license page before shipping.
- **Door/room geometry, texture resolution, GLB file size: unverified.**
- **Creator continuity:** dasy444 says Sketchfab has been unreliable for them; keep a local copy only if the license allows it (Free Standard text needs checking first).

## Additional office leads (not verified, found via one search)

Search result only; license and content not checked:
- Sketchfab "mersus office": https://sketchfab.com/3d-models/mersus-office-8714be387bcd406898b2615f7dae3a47
- Sketchfab "managers office from severance": https://sketchfab.com/3d-models/managers-office-from-severance-852c3f5cd5d246cbb63c55029b7ee2dc (a recognizable copyrighted TV set; likely not licensable for commercial use, flagged as a risk, not checked)
- Sketchfab "office": https://sketchfab.com/3d-models/office-4acbefb7136641d19d804f658ef6cae2
- Sketchfab "office building" (exterior, CC Attribution per search snippet, with fake interior): https://sketchfab.com/3d-models/office-building-100bcd1a483a4cd6b23b769e557f9f9b
- Non-Sketchfab (noted only): CGTrader "Free office interior" (GLB listed, "Royalty Free", terms unconfirmed) https://www.cgtrader.com/products/free-office-interior-d8d950a5-c186-4050-bf8b-19973fd4017c ; Meshy free office models (CC BY 4.0 on free plan) https://www.meshy.ai/tags/office

## Recommendation

~~Start with #5 (free Loft 18 mini office v.optimization, Free Standard). It is the lightest, is an office, and has a commercial-use license. Before committing: (a) check its node tree for door meshes in a downloaded copy, (b) read the Free Standard terms on Sketchfab to confirm attribution, (c) measure real GLB size. Use #1 only if you need the window view.~~

**OUTCOME:** None of the five original candidates were used. The Free Standard licence terms could not be verified for commercial redistribution. The implementation selected four CC-BY-4.0 models instead:

1. **Low Poly Simple Hallway Room** by jimbogies — 7.0 MB, hallway shell with doors
2. **Interior Building Scene** by jimbogies — 8.4 MB, multi-room floor
3. **Office doors** by Sousinho — 4.9 MB, door objects with pivot points
4. **Office Room 15** by Mnostva — 135 KB, ~13.5k triangles, furnished office props

All four are confirmed CC-BY-4.0 with commercial use permitted. Full attributions are in `web/public/models/offices/LICENSES.md`.
