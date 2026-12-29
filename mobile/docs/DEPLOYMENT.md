# Shivalik CURV Mobile Website - Deployment Guide

## Status

The mobile website is **ready to deploy**:
- ✅ 255 tests pass (3 Chromium profiles, 6 viewport sizes)
- ✅ Production build successful (15 MB total)
- ✅ SPA routing configured (netlify.toml, vercel.json, _redirects)
- ✅ All routes tested: /, /overview, /architecture, /life, /walk, /explore

## Deployment Options

### Option 1: Vercel (Recommended)

The main web project already uses Vercel at `web-1x6y-gamma.vercel.app`.

```bash
cd mobile
npx vercel
```

This will:
1. Prompt for Vercel login if not authenticated
2. Link to your existing Vercel account
3. Deploy to a preview URL
4. Optionally promote to production

For production deployment:
```bash
npx vercel --prod
```

### Option 2: Netlify

```bash
cd mobile
npx netlify deploy --dir=dist
```

For production:
```bash
npx netlify deploy --dir=dist --prod
```

The `netlify.toml` and `public/_redirects` files configure SPA routing automatically.

### Option 3: GitHub Pages with Actions

Create `.github/workflows/deploy-mobile.yml`:

```yaml
name: Deploy Mobile

on:
  push:
    branches: [main]
    paths: ['mobile/**']

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npm ci
        working-directory: ./mobile
      - run: npm run build
        working-directory: ./mobile
      - uses: peaceiris/actions-gh-pages@v3
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          publish_dir: ./mobile/dist
```

Note: GitHub Pages doesn't natively support SPA routing. You'll need a 404.html workaround or use HashRouter.

## Manual Deployment

If you prefer manual deployment:

1. Build the site:
   ```bash
   cd mobile
   npm run build
   ```

2. Upload the `dist/` directory to your hosting provider

3. Configure SPA fallback:
   - All routes should serve `index.html`
   - Only `/assets/*`, `/media/*`, `/draco/*`, `/vendor/*`, `/models/*` serve actual files

## Post-Deployment Verification

After deployment, verify these routes work:

| Route | Expected |
|-------|----------|
| / | Home page with cloud hero |
| /overview | Overview page |
| /architecture | Architecture page |
| /life | Life and location page |
| /walk | Walkthrough (default lobby) |
| /walk?stop=rooftop | Deep link to rooftop stop |
| /explore | 3D model viewer |
| /explore?view=crown | Deep link to crown view |

Refresh each route to verify SPA fallback is working.

## Environment Variables

No environment variables are required for the basic deployment.

If deploying under a subpath (e.g., `/mobile/`), set:
```
CURV_BASE=/mobile/
```

## Domain Configuration

The site works with any domain. Configure your DNS as directed by your hosting provider.

For custom domains on Vercel:
```bash
npx vercel domains add yourdomain.com
```

## Production Checklist

- [ ] Vercel/Netlify account authenticated
- [ ] Deployment successful
- [ ] All 11 routes accessible via direct URL
- [ ] SPA routing working (refresh doesn't 404)
- [ ] Assets loading (images, fonts, 3D models)
- [ ] WebGL working (walkthrough and 3D model render)
- [ ] Mobile viewport tested in browser DevTools
- [ ] No console errors in production

## Content Approval

Before public launch, obtain approval for:
1. Use of "Shivalik CURV" and "Shivalik Group" names
2. RERA certificate number
3. Project figures quoted
4. Interior views publication
5. 3D model distribution

See `mobile/docs/ASSETS_AND_APPROVALS.md` for details.

## Real Device Testing

After deployment, test on physical devices:
- iPhone (Safari, Low Power Mode)
- Mid-range Android (Chrome)
- Verify gyroscope on iOS
- Measure actual load times on 4G
