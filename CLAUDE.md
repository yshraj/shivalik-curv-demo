# CLAUDE.md - Project Context for AI Assistants

## Project Overview

**Shivalik CURV** - A procedural 3D reconstruction and web visualization of a twisting commercial tower under construction in GIFT City, Gandhinagar, India.

## Quick Commands

```bash
# Web development
cd web && npm run dev          # Start dev server
cd web && npm run build        # Production build

# GLB validation
npm run glb:validate modeling/exports/shivalik_curv_v5_web.glb

# Blender environment check
npm run env:check
```

## Project Structure

```
shivalik-curv/
├── modeling/           # Blender 3D pipeline
│   ├── params/         # JSON geometry parameters (SOURCE OF TRUTH)
│   ├── scripts/        # Python generation scripts
│   ├── exports/        # GLB exports (*_web.glb tracked)
│   ├── blend/          # Blender files (NOT TRACKED - large)
│   └── renders/        # Calibration renders (NOT TRACKED)
├── research/           # Architectural research
│   └── references/     # Reference images (copyrighted)
├── web/                # Three.js web app
│   ├── src/            # TypeScript source
│   └── public/models/  # Production GLB
└── deliverables/       # Output screenshots (NOT TRACKED)
```

## Key Files to Read First

1. `research/project_facts.md` - Verified dimensions and sources
2. `modeling/params/curv_params.json` - All geometry parameters
3. `.claude/skills/curv-architectural-modeling/SKILL.md` - Modeling conventions

## Important Conventions

### Geometry Parameters
- **Never hard-code dimensions** - always read from `curv_params.json`
- Every value has a confidence tag (`high`, `med`, `low`, `unknown`)
- Disputed values noted; don't promote estimates to facts
- `curv_params.json` holds the v5 values (matches the shipped GLB); `curv_params_v5.json` is its snapshot, `curv_params_v4.json` and `_v3.json` the earlier ones

### Key Verified Facts
| Property | Value | Status |
|----------|-------|--------|
| Height | 117-120m (model: 121.5m) | Verified (190m rejected) |
| Floors | G+31 | Verified |
| Total twist | ~38° | Interpreted (not per floor) |
| Lean | 20-25m stated; model uses 7.8m | Architect-stated; 7.8m is a drawing fit |

### What's NOT Tracked (in .gitignore)
- `modeling/blend/` - Large Blender source files
- `modeling/renders/` - Generated calibration images
- `modeling/exports/*_environment.glb` - Intermediate exports
- `deliverables/` - Output screenshots
- `node_modules/`, `web/dist/`, `web/test-results/`

### Copyright Notice
All reference images in `research/references/` are copyrighted. Do not redistribute or include in public outputs.

## Tech Stack

- **Modeling**: Blender 5.x, Python scripting
- **Web**: Three.js 0.187, TypeScript, Vite
- **Testing**: Playwright visual regression
- **Assets**: gltf-transform, Draco compression
