# CURV website: verification report

Date: 2026-12-31. Branch `feat/curv-website`. Machine: Apple M4 Pro, macOS, Node 26, Blender 5.2.2.

## Walkthrough restoration, 2026-12-31 (quality overhaul, phase 1)

This section supersedes the counts and journeys below for the embedded view. The zoom and reset buttons
and the walkthrough film section described below no longer exist.

| Run | Result |
|---|---|
| Full Playwright suite, GPU, desktop, tablet and phone projects | 228 passed, 30 skipped |
| Website tests (`site.spec.ts`), rerun after a final rebuild | 40 passed, 8 skipped |

Checked in Chromium emulation: all six stops by wheel and by touch swipe, both directions; four light
modes on desktop and three on phones; Exit and re-entry; Escape closing a panel before leaving; the
interior opening and Exit from inside it. The final plate and the live view were overlaid again at
1440×900, 820×1180, 390×844, 844×340 and 360×915; the tower edges coincide.

Not measured: the 300 ms scroll settle target, the 60 fps target and the 0.6 to 1.2 s light change.
Scroll and swipe inside the frame are untested on iOS Safari and on any physical device.

## Automated tests

| Run | Result |
|---|---|
| Full Playwright suite, GPU (`PW_GPU=1`), desktop, tablet and phone projects | 221 passed, 22 skipped |
| of which website tests (`site.spec.ts`) | 33 passed |
| axe-core, WCAG 2.0/2.1/2.2 A and AA rules, three viewports | No violations detected (automated rules only) |
| `npm run build` (includes `tsc --noEmit`) | Passes |
| `npm audit --omit=dev` | 0 vulnerabilities |

The default software-rendering (SwiftShader) run was started and stopped because it is very slow. It has
not completed on this branch.

## Browser journeys (load, enter, reveal, zoom, exit, enter again, Escape)

| Engine | Desktop 1440×900 | Phone 390×844 |
|---|---|---|
| Chromium | Pass | Pass |
| Firefox (Playwright build) | Pass | Pass |
| WebKit (Playwright build) | Pass | Pass |

Headless WebKit blocks all video autoplay, including a plain `<video autoplay muted playsinline>` page.
The hero falls back to the final frame there. **Autoplay of the film in real Safari and iOS Safari has not
been verified.**

The journeys were repeated after the last `hero.ts` change, with a pointer drag on first entry and on
re-entry. The camera moved in every case. Playwright's Firefox does not support its `isMobile` option and
drops mouse events when it is set, so the Firefox phone drag was checked with touch enabled and `isMobile`
off. These are pointer drags, not touches on hardware.

## Film to live view alignment

The film's last frame and the live embedded view were overlaid at 1440×900, 820×1180, 390×844, 844×340
and 360×915. The tower edges coincide after `CameraRig.plateFit`.

The last film frame and the still under it were also compared in Chromium, at 1440×900 and 390×844. Their
mean colour differs by 1 level of 255. PSNR is 44 dB wide and 25 dB portrait. The portrait figure is
lower because the browser resamples video and images differently at a fractional scale; the best
whole-pixel offset is zero and the edges coincide on inspection, with under 1 px of vertical difference. An earlier encode left a slight cyan cast (chroma V at 127 instead
of 128); `encode.sh` now forces neutral chroma.

## Comparison with the reference page

Full-page captures at 1440 and 390 px were compared by eye with captures of the original page. Corrected:
bold italic accents in three headings, white anatomy cards, centred amenity labels, idea-section type size.

Deliberate differences: no navigation or footer; "120 metres" instead of 190; renders from the project
model instead of developer imagery; no logo, QR code or fact icons; "Enter 3D Walkthrough" instead of
"Enquire Now"; disclaimer, attribution note and carousel pause control added.

## Load measurements (production build, local preview server)

| | Desktop, unthrottled | Phone emulation: 4× CPU, 10 Mbit/s, 60 ms |
|---|---|---|
| First view, first 12 s | about 3.1 MB | about 3.2 MB |
| Largest contentful paint | 60 ms (local server) | 300 ms (local server; indicative only) |
| Enter to scene ready | 2.7 s | 5.9 s |
| Extra download on entering | 5.5 MB (was 15.5 MB) | 2.1 MB (was 4.7 MB) |
| Draw calls / triangles when sampled | 80 / 0.80 M | 76 / 391 k |

Measured on the final media. An earlier desktop sample read 162 draw calls and 1.49 M triangles, so treat
that row as dependent on when the sample is taken.

Frame rates measured in emulation run on the desktop GPU and say nothing about phones. They are not reported.

## Media

| File | Format | Size |
|---|---|---|
| `hero-wide.mp4` | H.264 High 4.1, 1920×818, 30 fps, 10 s, BT.709 | 2.4 MB |
| `hero-portrait.mp4` | H.264 High 4.1, 720×1756, 30 fps, 10 s, BT.709 | 2.1 MB |
| `walk.mp4` | H.264 High 4.1, 1920×1080, 30 fps, 20 s, BT.709 | 9.4 MB (downloads only when played) |

## Not verified

- No physical phone or tablet was available. Touch feel, thermals, memory pressure, real frame rate,
  iOS autoplay, safe areas and browser-bar resizing are untested on hardware.
- Real Safari on macOS was not opened.
- The walkthrough film shows the exterior only, although its original copy says "Step inside the form".
- Phones load the same tower GLB as desktop. Their savings come from a lighter scene and 512 px textures.
- No screen reader pass. Automated checks do not replace one.
- Not deployed. Behaviour on the production host (caching, range requests, compression) is untested.
- The RERA number, prices, areas and other client claims are unconfirmed. See the implementation log.

## Run and deploy

```bash
cd web
npm install
npm run dev        # http://127.0.0.1:5173/  (website), /walkthrough.html (3D app)
npm run build      # writes web/dist
npm run preview    # http://127.0.0.1:4173/
PW_GPU=1 npm run test
```

`web/dist` is a static site with two pages.

`main` on `github.com/yshraj/shivalik-curv-demo` carries a `Vercel` commit status for the project
`oblivio-x/web-1x6y`, so Vercel is connected to the repository. There is no `vercel.json`; the build
settings live in the Vercel dashboard and were not checked.

```bash
git push -u origin feat/curv-website   # expected to create a preview deployment (not confirmed)
# check the preview, then release:
git switch main
git merge --no-ff feat/curv-website
git push origin main                   # expected to deploy production
```

Releasing changes the root page: today's 3D app moves to `/walkthrough.html`. The new page still has
`<meta name="robots" content="noindex">`; remove it in `web/index.html` if search engines should list it.
