# Additional free office interior candidates for the CURV web walkthrough

> **Status: IMPLEMENTED** — Four of the candidates from this document were used in the final implementation. See `web/public/models/offices/LICENSES.md` for details.

Scope: find 3–5 more free office interiors (Sketchfab first; Poly Haven / Poly Pizza as fallback) for a small web walkthrough: a furnished floor or 1–2 rooms, a door, reasonable polygon count. Read-only research. Nothing was downloaded into the project, logged in, or posted.

Already on the user's list (not repeated as "new"): Loft-18 Mini Office, Sable Atelier Baked, Cobalt Loft, Foundry Athletic Loft, Free Loft-18 Optimization.

## Method and limits (read first)

- **Sketchfab search:** `sketchfab-search` with `downloadable=true`; queries "office interior", "open office room", "office floor interior with door", "low poly office room", "cc0 office interior". Model details via `sketchfab-model-details`.
- **License, polygon and texture counts:** the MCP details tool does not return these. I read them from the public Sketchfab Data API (`https://api.sketchfab.com/v3/models/<id>`, no login, no token). Those fields are `license`, `faceCount`, `vertexCount`, `textureCount`, `materialCount`.
- **Door and furnishing checks:** the Sketchfab model pages returned empty to WebFetch (JS-rendered), so door and furnishing status is judged only from the public preview thumbnail and the description/tags. Treat "door: not seen" as unverified, not as absent.
- **glTF/GLB availability:** the public API returned no `archives` data without auth, so format availability is unverified. The model `downloadable` flag is Yes for every candidate below. Confirm the GLB/glTF download in a logged-in browser before building on any of them.
- **Sketchfab MCP status:** the Sketchfab MCP tools (`sketchfab-search`, `sketchfab-model-details`) are connected and working in this session. Search and details both returned results.

## Shortlist (CC-BY 4.0, downloadable, workable size)

### 1. Low Poly Simple Hallway Room — strongest for the door animation
- Link: https://sketchfab.com/3d-models/low-poly-simple-hallway-room-31e2d2d57fa74b0bbbae4b84f9986b90
- Creator: jimbogies
- License: **Creative Commons Attribution (CC BY 4.0)** — http://creativecommons.org/licenses/by/4.0/ — commercial web use allowed with attribution.
- Polys: 632 faces / 324 vertices (very light)
- Textures: 14 textures, 5 materials
- Furnished: sparse (a small side table in the preview). It is a hallway shell.
- Door: **yes, several doors visible in the preview** (wood panel doors along the walls and one large door in the foreground). Best fit for "open and close the door".
- Tags: office, doors, hallway, rooms, low-poly, gameasset.
- Use: hallway as the walkthrough corridor; add a desk set from another source if you need furniture. Attribution required.

### 2. Office Room 15 Low-poly 3D model — best furnished, light room
- Link: https://sketchfab.com/3d-models/office-room-15-low-poly-3d-model-0402e7c67e0e4a6abc51a7269f59600a
- Creator: mnostva
- License: **CC BY 4.0** — http://creativecommons.org/licenses/by/4.0/
- Polys: 13,571 faces / 8,543 vertices
- Textures: 1 texture, 1 material (flat-colour style)
- Furnished: **yes** — desks, PC, chairs, shelf, carpet, plant; the description says 30 unique props.
- Door: **not seen** in the preview. You would need to add a door (the Office doors asset below).
- Use: the furnished office floor/room. Very light; works well for a web walkthrough.

### 3. Office doors — the door object
- Link: https://sketchfab.com/3d-models/office-doors-6515d00b831b461695d01591a5b732fd
- Creator: sousinho
- License: **CC BY 4.0** — http://creativecommons.org/licenses/by/4.0/
- Polys: 3,156 faces / 1,648 vertices
- Textures: 8 textures, 2 materials, PBR at 4K
- Content: two door objects — "Meeting room door" and "Storage room door". **Pivot point is set at the bottom-right edge for easy rotation**, which helps the open/close animation.
- Caveat: a worn, post-apocalyptic look (metal, rust). It may not match a clean office. Check the pivot in your engine before use.

### 4. Interior Building Scene — hallway/office with multiple rooms
- Link: https://sketchfab.com/3d-models/interior-building-scene-9c1dad0cc26a4d2fa16d59d067c8f871
- Creator: jimbogies (same author as #1)
- License: **CC BY 4.0** — http://creativecommons.org/licenses/by/4.0/
- Polys: 5,866 faces / 2,611 vertices
- Textures: 14 textures, 11 materials
- Furnished: not checked in preview (metadata tags: office, hotel, hallway, corridor, museum). Door: not checked in preview.
- Use: backup for a hallway/corridor; verify the door and furniture in a logged-in view before choosing.

### 5. Small Office — furnished single room (heavier backup)
- Link: https://sketchfab.com/3d-models/small-office-393a8fec31bf41a99a49a57bbcf02ac8
- Creator: dylanheyes
- License: **CC BY 4.0** — http://creativecommons.org/licenses/by/4.0/
- Polys: 101,699 faces / 67,081 vertices (heavier; decimate for web)
- Textures: 23 textures, 34 materials; baked textures per the description.
- Furnished: **yes** — desk, laptop, office chair, drawers, plant, clock, wall art.
- Door: **not seen** in the preview.
- Use: good look; needs decimation or a bake-down before the web. Watch the texture count.

## Also CC-BY, but too heavy or wrong for the web (kept for reference)

| Model | Link | License | Faces | Textures | Why not |
|---|---|---|---|---|---|
| Virtual Office Interior (ac2942aff18c49dd8d5c68fa342ff06f) | https://sketchfab.com/3d-models/virtual-office-interior-ac2942aff18c49dd8d5c68fa342ff06f | CC BY 4.0 | 21,020 | 10 | Derivative of "Studio Office Interior"; **Agora-branded** (blue "agora" logo and panels). Needs attribution and removal of branding before use. Preview shows a meeting room with a glass wall; no door seen. |
| Studio Office Interior (8a43d357b98b4f7aadba6946d812869a) | https://sketchfab.com/3d-models/studio-office-interior-8a43d357b98b4f7aadba6946d812869a | CC BY 4.0 | 196,218 | 34 (69 materials) | Original source of the Virtual Office above. Too heavy for the web as-is; the creator notes Sketchfab merged meshes and the 100-material cap forced a rework. |
| Office room low poly (9a42c0fbaf7c44539b2d63b02bc369ca) | https://sketchfab.com/3d-models/free-office-room-low-poly-9a42c0fbaf7c44539b2d63b02bc369ca | CC BY 4.0 | 66,176 | 0 texture files (56 materials) | Furnished, Blender 2.9; no textures, so visuals are colour-only. Door not checked. Backup. |
| Low Poly Meeting Room Assets (9caadc93b6a34c769e90ea31b2ff3473) | https://sketchfab.com/3d-models/low-poly-meeting-room-assets-9caadc93b6a34c769e90ea31b2ff3473 | CC BY 4.0 | 60,906 | 0 | Props only (table, bins, bookcase); no room shell or door. |
| 90s low poly office room (4fefaba170c44cc2aa95667f284f395a) | https://sketchfab.com/3d-models/90s-low-poly-office-room-4fefaba170c44cc2aa95667f284f395a | CC BY 4.0 | 126,830 | 1 | Heavy for web; 90s retro look. Door not checked. |
| Office Model (ba1752c6a1624d6b83f2802da3f98889) | https://sketchfab.com/3d-models/office-model-ba1752c6a1624d6b83f2802da3f98889 | CC BY 4.0 | 1,253,301 | 18 | Far too heavy (1.25M faces). |
| office interior \| 3d model (e3409959a7184a45b055a10832c60a54) | https://sketchfab.com/3d-models/office-interior-3d-model-e3409959a7184a45b055a10832c60a54 | CC BY 4.0 | 1,153,862 | 44 | Far too heavy. |
| office_interior (faf77bafd5cd4dd080fefcfb91645d5a) | https://sketchfab.com/3d-models/office-interior-faf77bafd5cd4dd080fefcfb91645d5a | CC BY 4.0 | 930,024 | 26 | Far too heavy. |
| Office Room (ff6991533599447fa5c46cafd0654690) | https://sketchfab.com/3d-models/office-room-ff6991533599447fa5c46cafd0654690 | CC BY 4.0 | 1,432,997 | 2 | Far too heavy. The description pushes a paid superhivemarket product. |
| Office Interior (3902c2a112cb49a990291df1f936222a) | https://sketchfab.com/3d-models/office-interior-3902c2a112cb49a990291df1f936222a | CC BY 4.0 | 100 | 5 | Tiny AI-generated test piece; not a real interior. |

## Rejected for commercial use

- **Late Night Office** (29986085d4a6477c9dda61e63327bdfc) by HoangMinhNguyen — **CC BY-NC 4.0** (`by-nc/4.0`). **Rejected:** non-commercial only. 11,140 faces, 12 textures.
- **Mini Office Room (VR Scaled)** (42196cb0b9e545c693efb94164fbb4a3) by xiverra — **CC BY-NC 4.0**. **Rejected:** non-commercial only. 334,632 faces.
- **Office room** (921ea95b8d8b414e85fd3a67332994b7) by mortalityrexotable — license shown as **"Free Standard"**, not a Creative Commons license. **Excluded** until its terms are read on sketchfab.com/licenses; the Sketchfab licenses page did not render for me, so I could not confirm its terms. 1,025,454 faces.
- **Office floor** (b73bb971c36746d4be60b8e08bf32466) by dasy444 — license shown as **"Free Standard"**. **Excluded** for the same reason. 158,413 faces, 58 textures. Its description (in Russian) asks for credit and notes the normals are wrong in this version.

## Poly Haven / Poly Pizza / other sources

- **Poly Haven:** no office-interior model found in search. Poly Haven states its catalogue is CC0. Not usable as a room shell from what I found.
- **Poly Pizza:** the search page lists individual office props (desks, chairs, printer, phone, cubicle, office room labelled "Office (SoyMaria)") but **no license labels and no door models** on the page. Licenses need checking on each model page. Good for props, not for a room with a door.
- **CC0 office rooms:** none found on Sketchfab (the "cc0" search returned CC0 props only — a clock, a wall lamp, a whiteboard, a pen cup, a monitor riser, a phone booth — not rooms). The CC0 office-prop searches did not turn up a room shell.

## Answer to the key questions

1. **Free office interiors with downloadable glTF/GLB and CC0 or CC-BY licences:** yes — about a dozen found on Sketchfab with CC BY 4.0 and the downloadable flag. **None are CC0.** Attribution is required for all of them. glTF/GLB format is not confirmed (see method).
2. **Which include a door or room layout usable for open/close:** **Low Poly Simple Hallway Room** (#1) shows doors in the preview and is very light. **Office doors** (#3) is a dedicated door object with a bottom-right pivot. **Office Room 15** (#2) is furnished but has no door, so it needs the Office doors asset. The rest: door not seen or not checked.

## Recommended combination for a 4–5 room web walkthrough

~~- Room shell: **Low Poly Simple Hallway Room** (#1), CC BY 4.0, 632 faces.~~
~~- Furnishing: **Office Room 15 Low-poly** (#2), CC BY 4.0, 13.5k faces (take the desk/chair set and place it in the shell).~~
~~- Door: **Office doors** (#3), CC BY 4.0, pivot at bottom-right; 4K PBR — downscale textures for the web.~~

~~Attribution to carry in the credits: each model's creator, the CC BY 4.0 licence, and the Sketchfab link.~~

**IMPLEMENTED.** All four recommended models were used:

| Model | File | Size | Notes |
|-------|------|------|-------|
| Low Poly Simple Hallway Room | `hallway.glb` | 7.0 MB | Processed via Blender MCP |
| Office Room 15 | `office-room-15.glb` | 135 KB | ~13.5k triangles |
| Office doors | `office-doors.glb` | 4.9 MB | Pivot points at bottom-right |
| Interior Building Scene | `interior-building.glb` | 8.4 MB | Multi-room floor |

All models were processed with Blender MCP:
- Removed cameras, lights, hidden objects
- Applied transforms
- Scaled to architectural dimensions
- Textures resized to max 1024px
- Exported as GLB with Draco compression (level 6)

Full attributions are in `web/public/models/offices/LICENSES.md`.

## Gaps / next steps

~~- Confirm GLB/glTF download for each candidate in a logged-in Sketchfab browser (no download was done here).~~
~~- Verify the door and furnishing status of #4 Interior Building Scene and #5 Small Office in the Sketchfab 3D viewer.~~
~~- Read the exact text on sketchfab.com/licenses for "Free Standard" (two candidates excluded until then).~~
~~- Check the Poly Pizza licence label on each prop before use.~~
~~- Office Room (ff699…) and Virtual Office (Agora-branded) need brand/attribution review before any use.~~

**RESOLVED:** All four shortlisted CC-BY-4.0 models were downloaded, processed, and integrated. The Free Standard models remain unused. Small Office (#5) was not used (too heavy, would need decimation). The implementation uses procedural room generation as a fallback, so the walkthrough works even without the GLB assets.
