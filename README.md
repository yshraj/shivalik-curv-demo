# Shivalik CURV - 3D Visualization Project

A procedural 3D reconstruction and web visualization of **Shivalik CURV**, a twisting commercial office tower under construction in GIFT City, Gandhinagar, India. Designed by INI Design Studio.

## Project Overview

This project creates a realistic 3D model of the CURV tower based on architectural research, then renders it in an interactive web experience using Three.js. The model is procedurally generated from verified parameters, allowing calibration against official drawings.

### Key Features

- **Procedural Blender generation** from parameterized JSON configuration
- **Interactive Three.js web viewer** with time-of-day lighting
- **Research-backed geometry** with confidence-tagged parameters
- **Validation pipeline** comparing model silhouettes against architect drawings

## Project Structure

```
shivalik-curv/
├── modeling/               # Blender 3D modeling pipeline
│   ├── blend/              # Blender source files
│   ├── exports/            # GLB exports for web
│   ├── params/             # Geometry parameters (source of truth)
│   ├── renders/            # Calibration renders
│   ├── reports/            # Validation reports
│   └── scripts/            # Python generation scripts
├── research/               # Architectural research pack
│   ├── references/         # Reference images (not for redistribution)
│   └── *.md                # Analysis documents
├── web/                    # Three.js web application
│   ├── src/                # TypeScript source
│   ├── public/             # Static assets (GLB models)
│   └── tests/              # Playwright visual tests
└── deliverables/           # Output screenshots and reports
```

## Architecture

### Tower Specifications (Research Summary)

| Property | Value | Confidence |
|----------|-------|------------|
| Height | 117–120 m | Corroborated |
| Floors | G + 31 (4 basements) | Corroborated |
| Total twist | ~38° over full height | Interpreted |
| Lean | 20–25 m overhang | Architect-stated |
| Atrium height | 107 m | High |

The "190 m" height on some listing sites is inconsistent with drawings and rejected. The "38° per floor" rotation is geometrically impossible; our interpretation is 38° total (~1.2°/floor).

See `research/project_facts.md` for full details and source citations.

### Model Generation

The tower geometry is procedurally generated from `modeling/params/curv_params.json`:

1. **Floor plates**: D-shaped outline per floor, rotated and translated
2. **Core**: Two fixed wedge service cores flanking the central atrium
3. **Exoskeleton**: Perimeter structural frame that rotates with the plates
4. **Glazing**: Dark blue-grey glass inset behind the white frame

## Getting Started

### Prerequisites

- **Node.js** 20+ 
- **Blender** 5.x (for model generation)
- **Python** 3.11+ (via Blender's bundled interpreter)

### Installation

```bash
# Install root dependencies (GLB validation tools)
npm install

# Install web dependencies
cd web && npm install
```

### Development

```bash
# Start the web development server
cd web && npm run dev

# Validate a GLB export
npm run glb:validate modeling/exports/shivalik_curv_v3_web.glb

# Check Blender environment
npm run env:check
```

### Model Regeneration

```bash
# Generate geometry from parameters (headless)
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python modeling/scripts/gen_geometry.py \
  -- --params modeling/params/curv_params.json \
     --out modeling/blend/curv.blend
```

## Validation

The model is validated against:

1. **Silhouette overlay** vs INI elevation drawings
2. **Plan overlay** at floors 0/16/31 vs architect plans
3. **3/4 perspective** views vs official renders
4. **GLB validation** via gltf-validator (0 errors required)

See `modeling/reports/` for calibration results.

## Research Notes

- All 30 stored reference images are architectural renders/drawings—no construction photos exist
- Every image is copyrighted; permission required for public use
- Parameters marked with low confidence are estimates, not verified facts

## Tech Stack

- **3D Modeling**: Blender 5.x, Python scripting
- **Web Runtime**: Three.js 0.187, TypeScript, Vite
- **Testing**: Playwright (visual regression)
- **Asset Pipeline**: gltf-transform, Draco compression

## License

This project is for educational and portfolio purposes. Reference images are copyrighted by their respective owners (INI Design Studio, Shivalik Group, etc.) and are not included in this repository.

---

*Last updated: November 2026*
