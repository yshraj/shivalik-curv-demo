# CURV 3D Modeling Pipeline

Procedural Blender generation and export pipeline for the Shivalik CURV tower model.

## Directory Structure

```
modeling/
├── blend/          # Blender .blend source files
├── exports/        # GLB exports (web-ready versions tracked)
├── params/         # JSON parameter files (source of truth)
├── renders/        # Calibration and comparison renders
├── reports/        # Validation and fit reports
└── scripts/        # Python generation and validation scripts
```

## Scripts

| Script | Purpose |
|--------|---------|
| `gen_geometry.py` | Generate tower geometry from params |
| `materials.py` | Apply PBR materials (glTF-compatible) |
| `lighting.py` | Set up scene lighting |
| `cameras.py` | Configure render cameras |
| `build_scene.py` | Full scene assembly pipeline |
| `fit_silhouette.py` | Compare model vs reference elevations |
| `compare_elevations.py` | Detailed elevation comparison |
| `audit_glb.py` | Inspect exported GLB structure |
| `validate_glb.mjs` | Node.js GLB validation wrapper |
| `make_web_glb.mjs` | Optimize GLB for web deployment |
| `env_check.py` | Verify Blender environment |

## Parameters

All geometry is driven by `params/curv_params.json`. Never hard-code dimensions in scripts.

Key parameter groups:
- **levels**: Floor counts, heights, floor-to-floor
- **plate**: D-shaped floor plate dimensions
- **twist**: Total rotation and profile
- **lean**: Overhang amount and direction
- **exoskeleton**: Structural frame configuration
- **core**: Service core dimensions
- **atrium**: Central void dimensions
- **glass**: Glazing appearance

## Workflow

1. Edit parameters in `params/curv_params.json`
2. Run geometry generation (headless)
3. Apply materials and lighting
4. Export to GLB
5. Validate with gltf-validator
6. Optimize with gltf-transform if needed
7. Compare renders against reference drawings

## Export Versions

- `*_v1.glb`, `*_v2.glb`, etc. — Development iterations
- `*_optimized.glb` — Draco-compressed versions
- `*_web.glb` — Production-ready web exports

## Conventions

- **Units**: Metres
- **Axes**: Z-up in Blender, Y-up in exported glTF
- **Origin**: Core centroid at ground level
- **Naming**: `CURV_<Part>_<Index>` (e.g., `CURV_Plate_012`)
- **Materials**: Principled BSDF only (glTF-safe)
