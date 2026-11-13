# CURV Web Viewer

Interactive Three.js visualization of the Shivalik CURV tower with time-of-day lighting.

## Getting Started

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## Architecture

### Source Files

| File | Purpose |
|------|---------|
| `main.ts` | Application entry point, scene setup |
| `tower.ts` | GLB model loading and configuration |
| `sky.ts` | Procedural sky and atmosphere |
| `tod.ts` | Time-of-day lighting system |
| `ground.ts` | Ground plane and environment |
| `buildings.ts` | Context buildings |
| `trees.ts` | Vegetation placement |
| `props.ts` | Scene props and details |
| `rig.ts` | Camera rig and controls |
| `config.ts` | Scene configuration constants |
| `context.ts` | Shared Three.js context |

### Features

- **Time-of-day lighting**: Dawn, day, dusk, and night presets
- **Scroll-driven camera**: Cinematic camera movement on scroll
- **Responsive design**: Adapts to desktop, tablet, and mobile
- **Performance optimized**: Draco-compressed GLB, efficient draw calls

## Testing

Visual regression tests using Playwright:

```bash
# Run tests (uses single execution, not watch mode)
npm run test
```

Test screenshots are saved to `shots/` and compared against baselines.

## Assets

GLB models are loaded from `public/`:
- Tower model exported from the modeling pipeline
- Environment and context geometry

## Configuration

Scene parameters are centralized in `config.ts`:
- Camera positions and FOV
- Lighting intensities
- Animation timing
- Responsive breakpoints
