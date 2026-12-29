# Assets, credits and approvals

This build is a private client-presentation demo. Nothing here has been cleared for public release.

## Third-party assets

| Asset | Source | Licence | Where it appears |
|---|---|---|---|
| Furniture, plant and tree models, surface textures, sky HDRIs | Poly Haven | CC0 1.0 | Inside the rendered images only |
| Road map | OpenStreetMap contributors | ODbL (credit printed on the page) | Architecture or Overview map, and the surroundings of the 3D model |
| Inter Variable typeface | `@fontsource-variable/inter` | SIL OFL 1.1 | All pages |
| Three.js 0.187 and its Basis transcoder | npm `three` | MIT (transcoder Apache 2.0) | Walkthrough and 3D model |
| Draco decoder | Google Draco, as shipped in `web/public/draco/` | Apache 2.0 | 3D model |

Every downloaded Poly Haven file is listed with its URL, size and SHA-256 in
`modeling/scripts/mobile/assets_manifest.json`. The files themselves are not committed.
`python3 modeling/scripts/mobile/fetch_assets.py` fetches them again.

No developer logo, developer photograph, brochure image or copied marketing text is used.
The reference images in `research/references/` are not included in any output.

## Needs approval before public release

1. The names "Shivalik CURV", "Shivalik Group" and "INI Design Studio". The lobby render also shows
   "SHIVALIK CURV" as lettering on the reception wall, set in plain type (not the brand mark).
2. The RERA certificate number and the project figures quoted on the pages.
3. The statement that this is a concept visualisation by OblivioX and not an official portal.
4. Publication of the interior views at all: see below.
5. Publication of the real-time 3D model at `/explore`. It lets a visitor inspect the interpreted
   geometry from any angle, and it sends the model file to the visitor's device.

## What is interpretation, not fact

- **All interiors.** No interior views of the building are published. Lobby, atrium garden,
  office floor and rooftop layouts, finishes, furniture and planting are invented and each
  walkthrough stop is labelled "Artist's interpretation".
- **Lobby and atrium are separate.** The project data starts the 107 m atrium at the level 3
  terrace, so the ground lobby is shown as a double-height room that does not open into the void.
  The view up the atrium is from the level 3 garden.
- **Rooftop.** The walkthrough removes the louvred plant screen to show an open terrace. The
  exterior "Crown" still keeps the screen, which is in the parameter file. A client should decide
  which is right.
- **Surroundings.** Neighbouring buildings, roads and trees are generic volumes, not the real
  GIFT City context. The golden-hour skies on exterior stills are composited.
- **Tower geometry.** Comes from the shipped v3 model and `modeling/params/curv_params.json`,
  including values tagged as estimates there (twist, lean, plate size).

## Entry clip

`public/media/entry/entry.mp4` and `entry-poster.webp` are our own Cycles render of the lobby. They show the SHIVALIK CURV wordmark and an invented interior, so both need the same approval as the lobby panorama.
