# CURV Extreme Architectural Realism Overhaul: Before/After Comparison

## Overview

This document compares the CURV tower visualization before and after the extreme architectural realism overhaul implemented on branch `feat/archviz-pbr-textures`.

## Comparison Screenshots

| View | Before | After |
|------|--------|-------|
| Hero Daytime | `screenshots/before/01_hero_daytime.png` | `screenshots/after/01_hero_daytime.png` |
| Low Angle Facade | `screenshots/before/02_low_angle_facade.png` | `screenshots/after/02_low_angle_facade.png` |
| Concrete & Metal Detail | `screenshots/before/03_concrete_metal.png` | `screenshots/after/03_concrete_metal.png` |
| Glass Facade | `screenshots/before/04_glass_facade.png` | `screenshots/after/04_glass_facade.png` |
| Golden Hour | `screenshots/before/05_golden_hour.png` | `screenshots/after/05_golden_hour.png` |
| Dusk | `screenshots/before/06_dusk.png` | `screenshots/after/06_dusk.png` |
| Entrance Plaza | `screenshots/before/07_entrance_plaza.png` | `screenshots/after/07_entrance_plaza.png` |

---

## Visual Improvements by Category

### 1. Concrete Exoskeleton Materials

**Before:**
- Flat gray color with minimal procedural noise
- No surface detail visible at close range
- Uniform roughness across all surfaces
- Artificial, CGI appearance

**After:**
- PBR concrete textures with color, normal, and roughness maps
- Visible aggregate detail and fine surface variation
- Subtle formwork marks and natural color shifts
- Triplanar mapping eliminates UV seams on complex geometry
- Distance-faded normal detail prevents aliasing at distance

### 2. Metal Materials

**Before:**
- Procedural roughness variation only
- Generic metallic appearance
- No surface imperfections

**After:**
- PBR metal textures (color, normal, roughness)
- Differentiated brushed metal appearance on CURV_Frame_DarkMetal
- Triplanar-mapped for consistent detail
- More realistic specular behavior

### 3. Geometry Edge Definition

**Before:**
- Sharp, CG-perfect edges on concrete fins
- No highlight catchlights along edges
- Flat appearance under raking light

**After:**
- Micro-beveled geometry (1.5cm on exoskeleton, 1.1cm on podium)
- Realistic edge highlights under directional lighting
- 66° angle limit preserves co-planar surfaces
- 103 objects beveled (65 concrete, 38 podium)

### 4. Ground Materials

**Before:**
- Flat painted canvas textures
- Minimal surface detail
- Generic road appearance

**After:**
- PBR paving textures on forecourt areas
- PBR asphalt textures on road surfaces
- Normal and roughness map integration
- Automatic surface detection (paving vs asphalt based on albedo)

### 5. Glass & Interior Depth

**Before:**
- Basic interior mapping
- Limited room variation
- Uniform lighting across floors

**After (Desktop):**
- Ceiling tiles and structural grid
- Columns at multiple depths (3m, 5m)
- Office partitions and shelving silhouettes
- Desk clusters with varied depth placement
- Floor tile patterns
- Per-room brightness variation

**After (Mobile):**
- Simplified interior surfaces
- Reduced ray tests for performance
- Basic lighting strips only

### 6. Lighting & Shadows

**Before:**
- Wider shadow camera bounds
- Potential shadow artifacts
- Standard GTAO parameters

**After:**
- Tighter shadow camera bounds (85% coverage)
- Reduced shadow bias (-0.00018) for minimal acne
- Softer shadow radius (2.2) for natural penumbra
- Tuned GTAO: radius 2.2, distanceExponent 1.5, distanceFallOff 1.2
- Better contact shadows without over-darkening

### 7. Performance Optimization

**Before:**
- Single quality tier for textures
- Uniform interior rendering

**After:**
- Quality-tiered texture loading:
  - Desktop: 1024px textures
  - Mobile: 512px textures
- Quality-tiered interior detail:
  - Desktop: full detail (tiles, columns, furniture)
  - Mobile: simplified surfaces
- Quality-tiered vegetation LOD:
  - High: 160m/320m LOD distances
  - Medium: 100m/220m LOD distances
  - Low: 60m/140m LOD distances

---

## Model Size Comparison

| Asset | Before | After |
|-------|--------|-------|
| curv.glb (baseline) | 145 KB | 145 KB (unchanged) |
| curv_lm.glb (lightmap) | 390 KB | 390 KB (unchanged) |
| curv_beveled.glb (new) | — | 1.4 MB |
| PBR textures total | — | 3.5 MB |

---

## Feature Flags

The implementation uses feature flags for gradual rollout:

| Flag | Default | Description |
|------|---------|-------------|
| `pbr` | ON | Enable PBR texture system |
| `bevels` | ON | Load beveled model (requires `bake` OFF) |
| `bake` | ON | Load lightmap model (takes precedence over bevels) |

Usage: `?fx=pbr` or `?fx=-bake` to see beveled model

---

## Known Limitations

1. **Beveled model and lightmap are mutually exclusive** — The beveled geometry lacks baked lighting data. Use `?fx=-bake` to see bevels with PBR textures but without lightmaps.

2. **Vegetation not replaced** — Tree silhouettes use LOD distance adjustments only; "blob-like" vegetation models remain unchanged. Full vegetation replacement was not implemented in this phase.

3. **Street furniture not added** — Bollards, benches, and human figures for scale were specified but not implemented.

4. **Road detection heuristic** — Uses albedo darkness to classify paving vs asphalt; may misclassify dark paving surfaces.

---

## Screenshot Locations

- **Before:** `.agents/tasks/curv-extreme-archviz/screenshots/before/`
- **After:** `.agents/tasks/curv-extreme-archviz/screenshots/after/`

## Backup Locations

- **Blender source:** `.agents/tasks/curv-extreme-archviz/backups/shivalik_curv_v3_beveled.blend`
- **GLB backup:** `.agents/tasks/curv-extreme-archviz/backups/curv_lm.glb.backup`
