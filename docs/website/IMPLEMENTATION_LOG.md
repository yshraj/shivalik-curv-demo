# CURV website: implementation log

Branch `feat/curv-website`. Nothing here has been pushed or deployed.

## What the site is

| Page | Role |
|---|---|
| `web/index.html` | Content website. Loads no three.js. |
| `web/walkthrough.html` | The existing 3D app, unchanged in behaviour when opened directly. |
| `walkthrough.html?embed=1` | The same app inside the hero, started only when the visitor asks. |

Hero states: `film` → `held` → `loading` → `revealing` → `live` → `held`.

## Decisions that differ from the research plan

| Plan | Built | Why |
|---|---|---|
| Extract the viewer into a component | Same-origin iframe | No duplicated bundle, no shared globals or CSS, pause and resume without disposing the renderer. |
| Plate captured from the live view | Plate is the film's own last frame; the Blender camera reads rig key 0 from `web/src/rig.ts` | Film and plate match exactly. Overlay checks showed the tower edges coincide with the live view. |
| Depth-based colour spread | Plate reveal: live colour is painted over the plate with a noisy front | No depth pass and no second scene. |
| Plinth under the model | Endless drawing table with a title strip | Closer to the reference film. |

## Framing contract

The film and plate are shown `object-fit: cover`. In embed mode `CameraRig.plateFit` matches the
live field of view to that crop, so the tower lines up on any screen shape, including wider than
2.35:1. Screens narrower than 0.62 (width / height) use the portrait master.

If you change rig key 0, the tower geometry or `PLATE_ASPECT`, render the film again.

## Regenerating media

```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
BLEND=modeling/blend/shivalik_curv_v4.blend          # not tracked in git
S=modeling/scripts/web_film/render_film.py
R=modeling/renders/web_film                          # not tracked in git

$B -b $BLEND --python $S -- --mode film --aspect wide     --out $R/final_wide     --samples 48
$B -b $BLEND --python $S -- --mode film --aspect portrait --out $R/final_portrait --samples 48
$B -b $BLEND --python $S -- --mode stills --out $R/stills --samples 96
$B -b $BLEND --python $S -- --mode walk   --out $R/walk   --samples 32
sh modeling/scripts/web_film/encode.sh film
sh modeling/scripts/web_film/encode.sh stills
sh modeling/scripts/web_film/encode.sh walk
```

Film and walk renders skip frames that already exist. Use a new output folder after any change.

The walkthrough film and stills use OpenStreetMap footprints and roads (`web/src/site/site_data.json`)
and the Poly Haven sky in `modeling/hdri/` (CC0).

## Loading changes

- Sky environment maps reduced from 4096×2048 to 1024×512 (17 MB to 1.2 MB each). Originals are in
  `modeling/hdri/`. A before and after screenshot of the live view measured 40 dB PSNR.
- Phones now fetch 512 px PBR textures instead of downloading 1K copies and shrinking them.

## Source of truth for disputed facts

- **Height.** The site says 120 m as a provisional figure. The model top is 121.5 m. The 190 m claim is
  not published. Confirm from the sanctioned building plan or the GujRERA filing before launch.
- All tower dimensions come from `modeling/params/curv_params.json` and `research/project_facts.md`.

## Items that need the owner's or client's approval

| Item | What is on the site now | Needed |
|---|---|---|
| Height | "120-metre" | Sanctioned figure |
| "India's First Twisted Tower." | Verbatim from the reference page | Substantiation |
| "₹2.38 Cr All Inc", "997 TO 15,570 Sqft" | Verbatim from the reference page | Current price and areas |
| "350-foot" / "350 Ft" atrium | Verbatim; the model's atrium is not a verified figure | Confirmation |
| RERA number CAA12514 | Shown with a link to the GujRERA home page | Check the number on the portal |
| Amenities list and feature copy | Verbatim from the reference page | Confirmation |
| Book a Visit, Talk to Expert | Both open `https://shivalikgroup.com/projects/curv` | Real booking and phone destinations. The reference phone number is not published here. |
| "You may also explore" | All three open `https://shivalikgroup.com/` | Exact project URLs |
| Client logo and imagery | None used. All imagery is rendered from our model. | Written permission if wanted |
| Reference copy reuse | Text follows the reference page | Permission to reuse |
| Interior walkthrough | Exterior only in the website. The standalone app keeps its interior. | Decide whether to expose it |
| QR code in the RERA block | Omitted | Verified number first |
| Search indexing | `noindex` | Remove only with client approval |
| Deployment | Not done | Permission to push and deploy |

## Final corrections, 2026-12-31

- `encode.sh` converts the hero film through grey and forces chroma to 128. The earlier encode left V at 127,
  a slight cyan cast against the still.
- The 3D frame is `inert` unless the view is live. A WebGL context lost while the visitor reads the page
  discards the frame without a message; the next entry boots a new one.
- The title lettering draws in over frames 248 to 268. The walkthrough camera has an extra waypoint so it
  no longer whips across the roof.
- The OpenStreetMap credit also appears in the closing note, because the film and stills use that data.

## Walkthrough restored in the embedded view, 2026-12-31 (quality overhaul, phase 1)

The embedded view runs the same scroll, light, tour and interior features as `walkthrough.html`.
This replaces the switch-offs from commit `c83a3ec`, and the "Interior walkthrough" row in the
approvals table above.

- All walkthrough controls live inside the frame (`web/src/embed-ui.ts`, `embed-ui.css`). The website
  keeps only "Exit 3D Walkthrough" and the loading and error messages.
- The parent's zoom and reset buttons are removed. Ctrl or Cmd with the wheel zooms.
- Exit resets the session: light, scroll position, tour, floor panel and interior.
- Phones get Day, Dusk and Night, the guided tour is hidden, and the interior is not loaded.
- The walkthrough film section is removed until a replacement is rendered. The media files stay in
  `web/public/media/`.
- Scroll and swipe inside the frame are untested on iOS Safari. If they fail on a device, open
  `walkthrough.html` as a full page on phones.

## Visual benchmark on the v5 model, 2026-12-31 (quality overhaul, phase 2)

The shipped v4 model has glazing on the wrong face. The plan and renders show columns along the whole
west curve and narrow glass strips only at the two tips. `modeling/params/curv_params_v5.json` corrects
this and adds the open crown storey. It is a Blender-only draft: the website still ships v4.

- Regenerate the v5 blend: `Blender -b -noaudio --factory-startup --python modeling/scripts/build_scene.py -- --params modeling/params/curv_params_v5.json --blend "$PWD/modeling/blend/shivalik_curv_v5.blend"`
- Benchmark still: `modeling/scripts/mobile/exterior_v5.py` (camera solved from the client's hero card).
- Hero film: `modeling/scripts/mobile/hero_drawing.py`. One growth front drives every floor, so parts
  leave the floor below and nothing appears without an origin. About 8 s per frame at 1920 wide.
- The finished model is 119.99 m tall, inside the verified 117 to 120 m.

The film ends on a new first camera, `p (0, 18, 276)`, `t (0, 56, 0)`, fov 32 in three.js axes.
Terrace bays on the east face are not modelled.

## v5 model on the website, 2026-12-31 (quality overhaul, phase 2)

The website now ships v5. `curv_params.json` holds the v5 values, so the draft note above is history.

- Core capped at the roof slab; the atrium stays 107 m and ends in a roof skylight (`CURV_Atrium_Skylight`).
- Storey ring beams lost their inner faces to stay inside the triangle budgets (about 100k triangles).
- The first web camera is `p (0, 18, 276)`. It must match `END` in `hero_drawing.py`.
- Interior columns follow `column_angles_deg`, as the exterior does.
- Lightmaps rebaked. Atlas B (slab, core, podium) still bakes black, as it did for v4: not yet investigated.

Still open: the site's hero media was rendered from v4, so the film-to-live alignment does not hold until
the new hero plates replace it.

## Hero film re-rendered from v5, 2026-12-31 (quality overhaul, phase 3)

This replaces the v4 hero media and the hero rows under "Regenerating media" above.

- Source: `modeling/scripts/mobile/hero_drawing.py`, Cycles, 96 samples, 192 frames at 24 fps.
  Wide master 3840×1636, portrait master 1440×3512. Both rendered at those sizes, nothing upscaled.
- Masters are in `deliverables/masters/` (not tracked): `hero-<shape>-master.mp4` (x264 CRF 12, 10-bit,
  SSIM 0.998 against the frames) plus PNG copies of the first and last frame.
- The PNG frames were deleted after each master was verified, to save disk space. **Any correction to
  the film means rendering that shape again.**
- Web encodes: `sh modeling/scripts/mobile/encode_hero.sh wide` and `... portrait`. The tone curve that
  lifts the mid-grey studio to the high-key page is applied there; the masters stay ungraded.
- Wide screens that need more than 2560 device pixels get `hero-wide-4k.mp4` and `plate-wide-4k.jpg`.

```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
H=modeling/scripts/mobile/hero_drawing.py
$B -b -noaudio --factory-startup --python $H -- --out modeling/renders/hero_v5/wide
$B -b -noaudio --factory-startup --python $H -- --portrait --out modeling/renders/hero_v5/portrait
```

## Chat assistant, 2026-12-31

`web/src/www/chat/`: an animated orb (2D canvas) and a text chat window on the website.

### Backend

The contract is `docs/frontend-backend-connection.md` in the sibling `shivalik-chatbot` project.
`http.ts` sends `POST {VITE_CHAT_API_URL}/chat` with `{session_id, message}` and reads `answer`,
`suggestions` and `session_id`. It does not stream (the API does not). `sources` and `lead_offer`
are not displayed.

- `VITE_CHAT_API_URL` set at build time: the backend answers. Unset: `mock.ts` answers and the window
  says the answers are prepared. A failed request shows an error with "Try again"; it never falls back
  to the mock.
- Tested on 2026-12-31 against `https://curv-chatbot.refineiq.workers.dev` from `http://localhost:5173`.
- Before the deployed site can use it: add the site's origin to the backend's `ALLOWED_ORIGINS`, and set
  `VITE_CHAT_API_URL` in the hosting build. `127.0.0.1` and the preview port 4173 are not allowed origins.

### Walkthrough

`hero.ts` reports each state change to the assistant. From `loading` to `live` the whole assistant is
hidden and Escape belongs to the walkthrough. On return the orb and the conversation are back, with the
window closed. A request still in flight completes in the background.

### Invitation, sounds, hints

- `teaser.ts`: once per browser session, 700 ms after the film ends, for 5 s (paused on hover or focus).
- `sound.ts`: a send and a receive sound (CC0, see `public/media/sfx/credits.txt`), only after the visitor
  opens the chat, with a remembered mute button. The sounds were chosen by measurement and still need a
  person to listen to them.
- `embed-ui.ts`: one short hint per walkthrough stop and a `?` list. The standalone first-use hint
  (`hint.ts`) is not installed in embed mode, because it shares `#hint` and hid the help.

### Open

- Phone keyboard behaviour and real devices are unverified (browser emulation only).
- The page says the project is inside GIFT SEZ with tax advantages, while the fact sheet places it in the
  DTA. This needs the client's answer.

## 2027-01-01: demo sprint

Changed:
- Guided tour: Start tour now drives five viewpoints (stops 1 to 5) by hand with previous and next, a
  finish state and End tour. The old button started the looping presenter, which held the current view
  for about eight seconds, paused on any touch and was hidden on phones. `?present=1` and `P` still run
  the presenter.
- One bottom bar (title, dots, previous, next, light, tour). Confidence badges, staged hints, the help
  button and "Continue to the site" are removed. Exit is a × button. The legal and map lines share one row.
- Blink: quality changes are applied before a frame is drawn, not after; the first frame waits for the
  lightmap atlas; a change of light dissolves from a still of the old light.
- Loading view: 32 floor plates lit by real start-up progress (`src/www/plates.ts`).
- The chat invitation is hidden at 1024 px wide and below.

Tested (macOS, Apple M4 Pro): full Playwright suite on the GPU, 276 passed and 45 skipped, before the
last three small fixes (site and story specs rerun after them). Tour journeys at 1440×900, 820, 390 and
360 px, and at 390 px in Playwright WebKit. A recorded-frame check found no one-frame flashes, including
with the resolution forced down from 2.0 to 1.4. Not tested on a real iPhone.

Open:
- Nothing is pushed or deployed.
- The chat backend does not list `https://web-1x6y-gamma.vercel.app` in `ALLOWED_ORIGINS`
  (`shivalik-chatbot/backend/src/main.py`), so chat fails on that address.
