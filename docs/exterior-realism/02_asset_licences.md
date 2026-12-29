# Exterior realism: asset licences and sources

Purpose: decide which texture libraries, HDRIs, plant models and tree generators can be used for CURV, and specifically whether derived textures baked into a public GLB served by a website are allowed.

Status key:
- **Usable (verified)**: licence text was fetched and read, and it permits the use.
- **Usable with condition**: licence text was read and permits the use with a stated condition.
- **Not usable (verified)**: licence text was read and prohibits or blocks the use.
- **Unverified**: the licence text was not read. Do not ship on this basis.

The research date is 2026-12-29 as given in the task. Licence pages change; re-check the live page before shipping.

---

## 1. Summary

| Source | Licence | Use in a public GLB / website | Status |
|---|---|---|---|
| ambientCG textures | CC0 1.0 | Yes. Raw files may be included in a project; no attribution required. | **Usable (verified)** |
| Poly Haven HDRIs, textures, models | CC0 | Yes. Redistribution allowed, including in a product sold; attribution not required. | **Usable (verified)** |
| Botaniq (polygoniq) trees/grass | Royalty Free (assets) | Likely no. The licence forbids redistributing or repackaging the product. Shader/material/texture products are exempt, but plant meshes are not clearly so. | **Not usable for web shipping (verified restriction; the exemption wording is unclear)** |
| Quixel Megascans / Fab Standard Licence | Fab Standard Licence | Unclear. Secondary sources say standalone redistribution is prohibited. The official EULA was not read. | **Unverified** |
| Sketchfab downloads | per model (CC0, CC-BY, others) | Depends on each model's licence. Licence help page returned 404 in my fetch. | **Unverified** (per-model check required) |
| Modular Tree (Blender extension) | GPL-3.0 (addon), MIT (core library) | The addon code is GPL. Generated tree geometry is not clearly covered by the addon licence. | **Unverified for output** |
| Stylized Fantasy Tree Generator (RC12) | CC0 (per search snippet) | Likely yes, if the page confirms CC0. | **Unverified (snippet only)** |
| Tree Craft, Treebox (Blender Market/Superhive) | GPL-3.0-or-later (addon); paid | Paid tools; asset/output terms not read. | **Unverified; paid** |

---

## 2. Verified licences in detail

### 2.1 ambientCG (CC0)
- Licence page: https://docs.ambientcg.com/license (fetched)
- Site-wide: "All ambientCG assets are provided under the Creative Commons CC0 1.0 Universal License." This covers the downloadable asset files and the material preview renders.
- Attribution: "You don't need to give credit." Suggested credit line is optional.
- Commercial use: "You can copy, modify, distribute and perform the assets, even for commercial purposes, all without asking permission."
- Raw files: "You can include the raw files in your project, for example a video game."
- Not addressed on the page: hosting on a public website, or distributing derived files such as a GLB. Nothing restricts these. CC0 has no conditions. I consider this usable, but record it as "not explicitly addressed by ambientCG; CC0 imposes no conditions".
- **Verdict: usable.**

Candidate asset ids (checked on the ambientCG site):
- **Concrete034**, https://ambientcg.com/view?id=Concrete034. Category Concrete; tagged Grey, Light, Plaster, Smooth; JPG and PNG up to 16K. Verified that the page exists and lists PBR downloads. The surface is light and smooth; it may read as plaster rather than board-formed concrete, so inspect before choosing it for the exoskeleton.
- **Asphalt026A**, https://ambientcg.com/view?id=Asphalt026A. Category Asphalt; tagged Cracked; 1K–8K. Verified. Variants 026B and 026C exist. Suitable for worn road surfaces, not new asphalt.

Not verified (ids I have not opened, so do not use without checking): kerb stone, paving/pavers, dry soil and scrub grass. Search ambientCG by category (Paving, Ground, Grass, Concrete) and confirm the id and tags on each page.

### 2.2 Poly Haven (CC0)
- Licence page: https://polyhaven.com/license (fetched)
- "Our assets are all licensed as CC0." Covers HDRIs, textures and 3D models.
- "You do not need to give credit" (credit appreciated).
- Redistribution: "in a product you sell" is explicitly allowed.
- Re-licensing is not addressed on the page. Treat re-licensing as not granted; ship the textures as baked data, not as a new asset pack.
- Excluded from CC0: all other website content (logos, user renders, text, avatars). Do not copy site copy or renders.
- Terms of Service apply to the site and API (scraping is prohibited without permission, §3.2 as quoted in the snippet). Do not bulk-scrape the site; download specific assets manually or through the documented API.
- **Verdict: usable.**

Candidate HDRIs (verified to exist only where noted):
- `citrus_orchard_road_puresky`: sky-only HDRI listed under Pure Skies on the category page. Time of day and weather not verified; check the asset page before use.
- `goegap`: desert/arid category. Sunniness not verified.
- `venice_dawn_1`, `kloetzle_blei`, `drackenstein_quarry`: named as used by the Park Tower artist (BlenderArtists comment). Not verified on Poly Haven's pages.
- No Indian or subtropical HDRI was identified. Use a clear-sky HDRI plus a sun at a plausible elevation, and check the look against a photo, not the HDRI name.

Candidate plant model:
- `tree_small_02`, https://polyhaven.com/a/tree_small_02. The page exists (surfaced by search). Species not verified. Poly Haven lists its models as CC0 and the same redistribution rules apply. Check that its polycount fits the mobile budget before use.

### 2.3 Botaniq (polygoniq, Blender Market) — not usable for web shipping
- Licence page: https://docs.polygoniq.com/botaniq/6.4.3/license/ (fetched)
- Quoted conditions for the Royalty Free assets licence:
  - "you may not resell, redistribute, or repackage the purchased product"
  - "without explicit written permission from the original creator"
  - "you may not use the purchased product in a logo, watermark, or trademark of any kind"
  - Exception: "with the exception of: shader, material, and texture products are exempt as the product is used in a secondary manner."
- The page does not mention publishing on websites. Publishing a GLB that contains Botaniq meshes is repackaging, so I read it as **not allowed** without written permission. The exemption covers shaders, materials and textures, not tree meshes.
- Blender Market listing: Royalty Free; paid tiers.
- **Verdict: not usable for shipping in a public GLB. Contact polygoniq support (support@blendermarket.com, per the page) if the team wants a licence for web use.**

### 2.4 Quixel Megascans / Fab — unverified
- Secondary sources: the Fab Standard Licence allows use in commercial projects, but standalone redistribution is prohibited (digitalproduction / forum snippets). A forum post relays that projects incorporating assets can be distributed commercially.
- The official Fab EULA was not opened. A baked texture in a GLB served by a website is borderline. Do not use Megascans or Fab assets in the shipped build until the current EULA is read and the question is answered by the EULA text or by Epic.
- **Verdict: unverified; do not ship.**

### 2.5 Sketchfab
- The Sketchfab licence help page returned 404 in my fetch.
- Sketchfab hosts a mix of CC0, CC-BY and restrictive licences per model. Each model page shows its licence.
- **Verdict: unverified; per-model check. Only CC0 models are shippable without attribution; CC-BY needs an attribution text in the site.**

### 2.6 Tree and plant generators
- **Modular Tree** (Blender Extensions): addon licence GPL-3.0, core library MIT, Blender 4.3+. Source: https://extensions.blender.org/add-ons/modular-tree/ (search snippet; page not opened). The addon code being GPL does not make the generated tree geometry GPL. The output is user-generated content, but this is not stated on the page. Treat as "verify before shipping".
- **Easy Tree** (Blender Extensions): free; licence not read. https://extensions.blender.org/add-ons/easy-tree/
- **Stylized Fantasy Tree Generator** (RC12, 2022): CC0 per a search snippet (https://www.cgchannel.com/2022/01/get-rc12s-free-stylized-fantasy-tree-generator-for-blender/). Not opened. Check the source page before relying on it; likely Blender-version-limited.
- **Tree Craft** (Superhive, paid $15): GPL-3.0-or-later addon, royalty-free assets; https://superhivemarket.com/products/tree-craft (snippet).
- **Treebox** (Blender Market): listed licence GPL, Blender 4.2+, paid.
- **Grovescape** (free geometry-nodes forest generator): licence not stated in the snippet.
- **Verdict:** generators are fine for building trees in Blender offline (the GLB then contains the output meshes). Confirm the output licence in each tool's terms before shipping output meshes from a paid or GPL tool.

---

## 3. Recommendations by need

| Need | Recommended source | Status |
|---|---|---|
| Architectural concrete (exoskeleton, cores) | ambientCG Concrete034 as a starting point; check for a board-formed or fine-grain alternative | Concrete034 verified; alternatives unverified |
| Asphalt (roads) | ambientCG Asphalt026A (cracked) or a clean sibling (Asphalt026B/C, or a non-cracked asphalt id) | 026A verified; others unverified |
| Kerb stone, paving | ambientCG Paving category (search by tag) | Unverified (ids not opened) |
| Dry soil and scrub grass | ambientCG Ground / Grass categories | Unverified (ids not opened) |
| Sky and environment light | Poly Haven clear-sky HDRI (`citrus_orchard_road_puresky` candidate) | Licence verified; candidate unverified |
| Roadside trees in Gujarat (neem, gulmohar, Ashoka, palms, bougainvillea) | No verified CC0 species model found. Options: (a) model simplified trees in Blender using own geometry and procedural branching; (b) a CC0 pack after checking each species; (c) Botaniq (not usable for shipping) | No verified source; recommend (a) |
| Shrubs | Procedural or hand-made alpha cards; CC0 plant packs from OpenGameArt after checking each licence | Unverified |

Notes:
- Gujarat-specific species were not found in any source I opened. Treat species choice as a design decision to be checked against photographs, not as a sourced fact.
- Trees are a mobile-budget issue. Keep mesh counts low and use alpha-tested cards for distant or low-LOD vegetation.

---

## 4. Practical rules for shipping derived textures in the GLB

1. Use only assets marked **verified usable** above (ambientCG, Poly Haven) for anything baked into `web/public/models/`.
2. Keep a credit file in the repo listing each source id and licence, even though attribution is not required, so the origin is traceable.
3. Do not ship Botaniq, Megascans/Fab or unverified Sketchfab assets until their licence is read and the result is recorded here.
4. For any generator, record the tool name, version and licence of the output used in a build note.
5. Do not copy Poly Haven or ambientCG preview renders or site copy.

---

## 5. Sources

- https://docs.ambientcg.com/license (fetched)
- https://ambientcg.com/view?id=Concrete034 (fetched)
- https://ambientcg.com/view?id=Asphalt026A (fetched)
- https://polyhaven.com/license (fetched)
- https://polyhaven.com/hdris?c=outdoor (fetched; grid did not fully load)
- https://polyhaven.com/a/tree_small_02 (surfaced by search, not opened)
- https://docs.polyhaven.com/en/faq (redirect from polyhaven.com/faq; not fetched)
- https://docs.polygoniq.com/botaniq/6.4.3/license/ (fetched)
- https://blendermarket.com/products/botaniq-trees/faq (search result)
- https://help.sketchfab.com/hc/en-us/articles/115004085926-Licenses (404)
- https://extensions.blender.org/add-ons/modular-tree/ (search snippet)
- https://www.cgchannel.com/2022/01/get-rc12s-free-stylized-fantasy-tree-generator-for-blender/ (search snippet)
- https://superhivemarket.com/products/tree-craft (search snippet)
- https://forums.unrealengine.com/t/definitive-answer-about-megascans/2080361 (search snippet; secondary)
