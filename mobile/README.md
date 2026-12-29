# Shivalik CURV mobile

A separate Vite + TypeScript app for phones: four content pages, a real-time 3D model at `/explore` and a photo walkthrough at `/walk` built from pre-rendered cube panoramas. No React. Three.js 0.187 is loaded only on `/explore` and `/walk`.

`/explore` imports the tower, sky, lighting and city modules from `../web/src`, so a change there affects both sites. `scripts/copy-vendor.mjs` copies the tower model, its lightmap and the Draco decoder from `web/public/` before each build.

## Run

```bash
cd mobile
npm install
npm run dev              # http://127.0.0.1:5173
npm run build            # typecheck, plan SVG, production build into dist/
npm run preview          # http://127.0.0.1:4173 (serves dist/, SPA fallback)
npm test                 # Playwright: builds, previews, runs three phone profiles
```

Direct loads work in `dev` and `vite preview`: `/walk?stop=lobby`, `/life`, and so on. Add `&debug` to `/walk` to expose `window.__curv` (texture counts, hop, unclamped camera) for testing.

Sub-path hosting is not supported. `vite.config.ts` reads `CURV_BASE` for asset URLs only. The router, links and `history` use root paths (`/walk`, `/overview`), so a build under a sub-path does not work end to end. Serve the app from the domain root.

## Scripts

| Script | What it does |
|---|---|
| `scripts/copy-vendor.mjs` | Copies the Basis/KTX2 transcoder from `three` into `public/vendor/basis/` (not tracked). |
| `scripts/make-media.mjs` | Writes placeholder media for anything missing under `public/media/`. Uses `wx`, so it never overwrites a file. The lobby uses the labelled calibration faces when `modeling/renders/mobile/calib/1024/` exists. |
| `scripts/gen-plan-svg.mjs` | Draws `public/media/plan/floor-plate.svg` from `modeling/params/curv_params.json`. Nothing is hard-coded. |
| `scripts/gen-city-map.mjs` | Draws `public/media/map/gift-city.svg` (roads only) from `research/osm/site_raw.json`. |

Final media come from the Blender scripts in `modeling/scripts/mobile/` (see `docs/ASSETS_AND_APPROVALS.md`).

`npm run media:placeholders` is safe to run at any time. Real renders replace placeholders by overwriting the files, and the script then leaves them alone.

## Pages

| Route | Content |
|---|---|
| `/` | Home: CSS-only cloud opening (about 2.5 s, skippable by touch, reduced motion shows the final frame). "Enter 3D Walkthrough" grows into the entry frame. |
| `/overview` | Render, two paragraphs, key figures, three swipe cards, status line. |
| `/architecture` | Five features, the floor-plate plan, and the crown. |
| `/life` | Four scenes with "Stand here" links, grouped services, and the GIFT City road map with OSM credit. |
| `/explore` | Real-time 3D model. `?view=<id>` opens a place. |
| `/walk` | Walkthrough. `?stop=<id>` opens a stop directly, with no entry clip. |

Home loads no three.js and no tour or entry media until the visitor taps. The walkthrough, with its viewer, is a dynamic import of `src/walk/page.ts`.

## Where things are

- `src/main.ts`: routes and the menu. The walkthrough is imported only on `/walk`.
- `src/lib/router.ts`: History API router, scroll restore, leave hooks.
- `src/entry/entry.ts`: the entry overlay (in the main bundle, so `video.play()` runs in the tap).
- `src/walk/viewer.ts`: the three.js cube viewer (faces, uploads, hops, input).
- `src/walk/page.ts`: the walkthrough screen (hotspots, one expandable panel with places and tools, minimap, exit, fallback).
- `public/media/tour/stops.json`: the stop data contract (version 1).
- `docs/IMPLEMENTATION.md`: conventions, decisions, test results, and what is not verified.
