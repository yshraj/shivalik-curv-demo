# Shivalik CURV Mobile Website - Test Report

**Date:** 2024-12-29  
**Branch:** main  
**Commit:** d82c165

## Summary

All tests pass. The mobile website is fully functional across all tested viewports.

| Category | Result |
|----------|--------|
| Total tests | 255 |
| Passed | 255 |
| Failed | 0 |
| Test duration | ~6 minutes |

## Test Environment

- **Browser:** Chromium (Playwright)
- **Profiles tested:** 
  - iphone-390 (390×844)
  - android-360 (360×740)
  - iphone-430 (430×932)
- **Additional viewport tests:**
  - Small phone: 320×568
  - iPhone-sized: 375×812
  - Modern phone: 390×844
  - Large phone: 430×932
  - Tablet: 768×1024
  - Desktop: 1440×900

## Tests Run

### Core Application Tests (69 tests × 3 profiles = 207 tests)

| Test | Status |
|------|--------|
| Content routes render without horizontal scroll | ✓ |
| Home loads no three.js and no tour files before tap | ✓ |
| Entry tap leads to walkthrough, lobby shown | ✓ |
| Hotspot hop moves to terrace, URL follows | ✓ |
| Repeated and rapid hops keep texture count flat | ✓ |
| Idle viewer does not render | ✓ |
| Back and exit return to origin at same scroll | ✓ |
| Deep link to stop loads that stop | ✓ |
| Reduced motion shows final hero frame | ✓ |
| No WebGL shows stills fallback with Reload view | ✓ |
| Context loss shows fallback | ✓ |
| Blocked entry video falls back, enters walkthrough | ✓ |
| Stalled entry video does not trap visitor | ✓ |
| Double tap on current stop keeps scene | ✓ |
| Field of view same after three marker hops | ✓ |
| Guided tour stops after last stop | ✓ |
| Reload view recovers after context loss | ✓ |
| Exit throws no page error | ✓ |
| Footnote link scrolls in place, no re-render | ✓ |
| Walkthrough shows one collapsed panel | ✓ |
| 3D model route shows tower, sheet, working places | ✓ |
| 3D model route keeps map credit readable | ✓ |
| 3D model route without WebGL offers photo walkthrough | ✓ |

### Viewport Tests (7 tests × 6 viewports = 42 tests)

| Test | Status |
|------|--------|
| Content pages render without horizontal overflow | ✓ |
| Home hero visible and correctly sized | ✓ |
| Navigation menu opens and closes | ✓ |
| Footer visible on all content pages | ✓ |
| CTA buttons have minimum touch target size | ✓ |
| Walkthrough loads at viewport | ✓ |
| 3D model route loads at viewport | ✓ |

### Screenshot Capture Tests (4 pages × 5 viewports = 20 tests)

Screenshots captured at 375px, 390px, 430px, 768px, and 1440px for:
- Home page
- Overview page
- Walkthrough (/walk)
- 3D Model (/explore)

## Screenshots Location

Screenshots saved to: `mobile/docs/reports/`

| File | Description |
|------|-------------|
| home-{width}.png | Home page at various widths |
| overview-{width}.png | Overview page (full page) |
| walk-{width}.png | Walkthrough interface |
| explore-{width}.png | 3D model viewer |

## Build Metrics

| Metric | Value |
|--------|-------|
| Total dist size | 15 MB |
| Assets (JS/CSS/fonts) | 3.6 MB |
| Media (images/panoramas) | 9.3 MB |
| Main JS (gzip) | 7.11 kB |
| Main CSS (gzip) | 4.83 kB |
| Three.js chunk (gzip) | 187.89 kB |
| Walkthrough page (gzip) | 9.65 kB |
| 3D model page (gzip) | 25.89 kB |

## Routes Tested

| Route | Description | Status |
|-------|-------------|--------|
| / | Home page with cloud hero | ✓ |
| /overview | Project overview | ✓ |
| /architecture | Architecture details | ✓ |
| /life | Life and location | ✓ |
| /walk | Panorama walkthrough | ✓ |
| /walk?stop=lobby | Deep link to lobby | ✓ |
| /walk?stop=terrace | Deep link to terrace | ✓ |
| /walk?stop=office | Deep link to office | ✓ |
| /walk?stop=rooftop | Deep link to rooftop | ✓ |
| /walk?stop=arrival | Deep link to arrival | ✓ |
| /explore | 3D model viewer | ✓ |

## Accessibility Checks

- ✓ Semantic HTML structure
- ✓ Visible focus states (`:focus-visible`)
- ✓ Minimum touch targets (44px)
- ✓ Primary buttons 52px height
- ✓ Reduced motion support (`prefers-reduced-motion`)
- ✓ ARIA labels on interactive elements
- ✓ Alt text on meaningful images
- ✓ Map credit contrast ratio ≥ 4.5:1

## Fallback Behavior

- ✓ No WebGL: stills fallback rail displays
- ✓ Context loss: fallback + reload button
- ✓ Blocked video: still image fallback
- ✓ Stalled video: timeout to still image
- ✓ Save-Data: video skipped, reduced prefetching

## Known Limitations

1. **Real device testing not performed** - All tests use browser emulation. iOS gyroscope, real Safari, and actual device performance require physical device testing.

2. **WebKit not installed** - Playwright WebKit tests are skipped. Safari-specific issues unverified.

3. **KTX2 not evaluated** - No encoder available. WebP used for panoramas.

4. **Performance numbers are emulated** - LCP, transfer sizes, and timings measured in emulation, not on actual mobile networks.

## Deployment Readiness

- ✓ Production build successful
- ✓ TypeScript passes (`tsc --noEmit`)
- ✓ SPA routing configured (netlify.toml, vercel.json, _redirects)
- ✓ Cache headers defined for static assets
- ✓ No localhost URLs in production build
- ✓ No secrets in client bundle

## Recommended Pre-Production

1. Test on physical iPhone (Safari, Low Power Mode)
2. Test on mid-range Android device
3. Verify gyroscope on iOS with real device
4. Measure actual LCP and transfer times on 4G
5. Get approvals for content and branding (see ASSETS_AND_APPROVALS.md)
6. Configure hosting provider credentials
7. Set up production domain
