# Implementation Plan: CURV Extreme Architectural Realism Overhaul

## Overview

Transform the CURV project into a professional, photorealistic architectural visualization. This plan addresses geometry, PBR materials, glass/interiors, environment, lighting, and quality optimization in a staged approach that maintains a working codebase at each step.

## Context Summary

**Current State:**
- Blender source: `modeling/blend/shivalik_curv_v3.blend` (433KB)
- Production models: `web/public/models/curv_lm.glb` (399KB), `curv.glb` (149KB)
- Lightmap: `web/public/models/curv_lm_b.webp` (98KB)
- Existing textures in `modeling/textures/src/ambientcg/`: 8 PBR sets (Concrete, Ground, Asphalt, Paving)
- HDRI files in `web/public/hdri/`: 3 pure sky HDRIs for IBL

**Build/Test Commands:**
```bash
cd web && npm run dev      # Start dev server
cd web && npm run build    # Production build
cd web && npm run test     # Playwright tests
npm run bake               # Bake lightmaps (from root)
```

**Key Files:**
- `web/src/tower.ts` — Tower loading, material definitions, glass shader
- `web/src/glazing.ts` — Glass Variant D GLSL fragments
- `web/src/lighting.ts` — Sun, sky, HDRI, shadows, fog
- `web/src/config.ts` — Quality tiers (mobile/desktop)
- `web/src/ground.ts` — Ground plane and canvas painting
- `web/src/trees.ts` — Vegetation system
- `web/src/fx.ts` — Feature flags (e.g., `?fx=bake`, `?fx=hdri`)

---

## Stage 1: PBR Texture System Foundation

### 1.1 Create web texture directory and process existing textures

Convert the AmbientCG textures already downloaded to web-optimized formats and establish the texture directory structure.

**Files to create:**
- `web/public/textures/concrete/` — Concrete025 color, normal, roughness (1K WebP)
- `web/public/textures/paving/` — PavingStones136 color, normal, roughness (1K WebP)
- `web/public/textures/asphalt/` — Asphalt031 color, normal, roughness (1K WebP)
- `web/public/textures/metal/` — Metal texture set (from Poly Haven, see 1.2)

**Process:**
1. Create `modeling/scripts/process_web_textures.py` to:
   - Read existing 2K textures from `modeling/textures/src/ambientcg/`
   - Resize to 1K (desktop) and 512 (mobile)
   - Convert to WebP with quality 85
   - Output to `web/public/textures/`
2. Run the script to generate web textures

**Verify:** Files exist in `web/public/textures/` with correct sizes.

### 1.2 Download additional textures from Poly Haven (CC0)

Download metal texture for structural components.

**Textures to download:**
- Metal035 or similar brushed metal from Poly Haven (https://polyhaven.com/textures/metal)
  - Color, Normal, Roughness maps at 1K

**Process:**
1. Download via browser or curl to `modeling/textures/src/polyhaven/Metal035/`
2. Process through the texture pipeline from 1.1

**Verify:** Metal texture files exist in `web/public/textures/metal/`.

### 1.3 Create texture loading system

**File to create:** `web/src/textures.ts`

```typescript
// Texture loading system with quality-tier support
interface TextureSet {
  color: Texture;
  normal: Texture;
  roughness: Texture;
}

export interface TextureManager {
  load(name: string, tileSize: number): Promise<TextureSet>;
  dispose(): void;
}

export function createTextureManager(quality: Quality): TextureManager;
```

**Key features:**
- Load textures based on quality tier (1K desktop, 512 mobile)
- Use TextureLoader with async loading
- Set proper colorSpace (sRGB for color, NoColorSpace for normal/roughness)
- Configure repeat wrapping and anisotropic filtering
- Cache loaded textures for reuse

**Verify:** `cd web && npx tsc --noEmit` passes.

### 1.4 Apply PBR textures to CURV_Frame_White (concrete exoskeleton)

**File to modify:** `web/src/tower.ts`

**Changes:**
1. Import the texture manager
2. In the `frame` material (`CURV_Frame_White`):
   - Load concrete texture set
   - Apply color map (multiply with existing procedural variation)
   - Apply normal map (combine with existing bump)
   - Apply roughness map (modulate existing procedural roughness)
3. Update `onBeforeCompile` to include UV-based texture sampling
4. Use world-space UV mapping (already implemented via `vWPos`)

**Shader additions:**
```glsl
uniform sampler2D uConcreteColor;
uniform sampler2D uConcreteNormal;
uniform sampler2D uConcreteRoughness;

// In map_fragment:
vec2 cUv = vWPos.xz * 0.25; // 4m tile
vec3 cCol = texture2D(uConcreteColor, cUv).rgb;
diffuseColor.rgb *= cCol * 1.1; // Blend with procedural

// In normal_fragment_maps:
vec3 cNorm = texture2D(uConcreteNormal, cUv).xyz * 2.0 - 1.0;
normal = normalize(normal + cNorm * 0.5);

// In roughnessmap_fragment:
float cRough = texture2D(uConcreteRoughness, cUv).r;
roughnessFactor = mix(roughnessFactor, cRough, 0.6);
```

**Verify:** `cd web && npm run dev`, navigate to localhost, concrete shows texture detail.

### 1.5 Apply PBR textures to ground materials

**File to modify:** `web/src/ground.ts`

**Changes:**
1. Create a new MeshStandardMaterial for the paving areas
2. Load paving texture set
3. Apply to tower plot forecourt area
4. Use world-space UVs for seamless tiling

**For roads (asphalt):**
1. Load asphalt texture set  
2. Apply to road mesh materials in `web/src/roads.ts` or equivalent

**Verify:** Ground shows texture detail instead of flat colors at close range.

---

## Stage 2: Glass and Interior Depth Improvements

### 2.1 Enhance Glass Variant D with better depth perception

**File to modify:** `web/src/glazing.ts`

**Current state:** `GLAZING_ROOM` provides interior mapping with ceiling grid, columns, and partitions. The issue is insufficient depth variation and lack of convincing occupancy.

**Changes:**
1. Add furniture silhouettes at varying depths:
   ```glsl
   // Add desk clusters at 2-4m depth
   float deskDepth = mix(2.0, 4.0, h21(vec2(unit, cvFl + 2.0)));
   float desk = step(deskDepth / dz, t) * step(hp.y, 0.75);
   ```
2. Increase room depth variation per bay
3. Add subtle ambient variation (some rooms brighter than others)
4. Improve blind rendering with more realistic slat shadows

### 2.2 Add interior floor slab visibility

**File to modify:** `web/src/glazing.ts`, `GLAZING_MAP`

**Changes:**
1. Make floor slab edges more prominent through the shadow box
2. Add subtle ceiling-to-floor gradient in room albedo
3. Enhance the daylight falloff with depth for more realistic light distribution

**Verify:** Glass facade shows convincing interior depth with varied occupancy.

### 2.3 Tune glass reflection/transmission balance

**File to modify:** `web/src/tower.ts` (glass material section)

**Changes:**
1. Adjust Fresnel parameters for more realistic glass behavior
2. Tune `specularColor` to balance reflection vs interior visibility
3. Ensure glass doesn't appear too mirror-like or too transparent

**Verify:** Glass shows appropriate balance of sky reflection and interior visibility at different angles.

---

## Stage 3: Environment and Landscaping Improvements

### 3.1 Improve paving joint visibility on tower forecourt

**File to modify:** `web/src/ground.ts`, specifically the tower plot painting

**Changes:**
1. In `paintRealMap`, enhance the forecourt joint rendering
2. Add more pronounced joint lines (currently only 0.05 lineWidth)
3. Add subtle slab-to-slab color variation within the grid

### 3.2 Improve vegetation silhouettes

**File to modify:** `web/src/trees.ts`

**Current state:** Trees use procedural lobes with leaf cards for outline. The issue is they can appear blob-like at distance.

**Changes:**
1. Increase `fringeGeo` card count at LOD0 for denser outline breakup
2. Add more variation to canopy lobe positions
3. Tune leaf card alpha mask for more realistic transparency
4. Consider adding a few more species variants for diversity

### 3.3 Add street furniture placeholders

**File to modify:** `web/src/props.ts` or create new `web/src/furniture.ts`

**Add:**
1. Simple bollard geometry (cylinder with rounded top) at key locations
2. Basic bench shapes along the forecourt
3. Human silhouettes for scale (2D planes with alpha cutouts)

**Placement:**
- Bollards along drop-off edge
- Benches on forecourt planters
- 3-5 human figures near entrance

**Verify:** `npm run dev`, environment shows improved detail and human scale reference.

---

## Stage 4: Lighting and Atmosphere Optimization

### 4.1 Optimize shadow camera bounds and resolution

**File to modify:** `web/src/lighting.ts`

**Current state:** Shadow map is 4096 (desktop with `?fx=shadow`), extent 230m.

**Changes:**
1. Tighten shadow camera bounds to focus on tower + immediate surroundings
2. Adjust `sun.shadow.camera` left/right/top/bottom for tighter fit
3. Tune shadow bias/normalBias for cleaner contact shadows
4. Increase shadow softness (`sun.shadow.radius`) slightly for more natural penumbras

**Verify:** Shadows are sharp where needed, soft at edges, no peter-panning.

### 4.2 Tune GTAO parameters for architectural realism

**File to modify:** `web/src/main.ts` (GTAO setup section)

**Current state:** 
```typescript
gtao.updateGtaoMaterial({
  radius: 2.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.0,
  samples: 16, distanceFallOff: 1.0, screenSpaceRadius: false,
});
```

**Changes:**
1. Reduce radius slightly to prevent over-darkening in tight spaces
2. Adjust thickness for better handling of thin geometry
3. Tune `blendIntensity` per time of day (st.aoInt already does this)

### 4.3 Add subtle atmospheric fog adjustment

**File to modify:** `web/src/lighting.ts`

**Current state:** `FogExp2` with density varying by TOD.

**Changes:**
1. Tune fog density curve for better distance cueing
2. Ensure fog color blends naturally with HDRI horizon
3. Adjust height-based fog modification in shader chunk (already in main.ts)

### 4.4 Review tone mapping and exposure

**File to modify:** `web/src/tod.ts` (exposure curves), `web/src/main.ts` (tone mapping)

**Changes:**
1. Verify ACES tone mapping gives proper highlight rolloff
2. Check exposure values per TOD don't clip highlights or crush shadows
3. Tune the grade pass for subtle color grading

**Verify:** Run dev server, cycle through all 4 TODs, verify no crushed shadows or blown highlights.

---

## Stage 5: Desktop/Mobile Quality Optimization

### 5.1 Extend Quality interface for PBR and advanced features

**File to modify:** `web/src/config.ts`

**Add to Quality interface:**
```typescript
export interface Quality {
  // ... existing fields ...
  pbrTexSize: number;      // 1024 desktop, 512 mobile
  interiorDetail: boolean; // true desktop, false mobile
  vegetationLOD: number;   // 0=high, 1=medium, 2=low
}
```

**Update `detectQuality`:**
```typescript
if (mobile) {
  return {
    // ... existing mobile values ...
    pbrTexSize: 512,
    interiorDetail: false,
    vegetationLOD: 2,
  };
}
return {
  // ... existing desktop values ...
  pbrTexSize: 1024,
  interiorDetail: true,
  vegetationLOD: 0,
};
```

### 5.2 Implement quality-based texture loading

**File to modify:** `web/src/textures.ts`

**Changes:**
1. Use `quality.pbrTexSize` when loading textures
2. Provide fallback to flat colors on mobile if textures fail to load

### 5.3 Implement quality-based interior detail

**File to modify:** `web/src/glazing.ts`

**Changes:**
1. Gate furniture and partition details behind `interiorDetail` flag
2. Simplify room shader on mobile (fewer ray tests)

### 5.4 Implement quality-based vegetation LOD

**File to modify:** `web/src/trees.ts`

**Changes:**
1. Use `vegetationLOD` to select LOD distances
2. Reduce leaf card counts on lower quality levels

**Verify:** 
1. `npm run dev` — desktop shows full quality
2. `npm run dev` with mobile viewport — reduced quality, still performant

---

## Stage 6: Blender Geometry Improvements (Optional - Requires Blender MCP)

> **Note:** This stage requires the Blender MCP tool to be connected and working. If unavailable, skip this stage — the previous stages provide significant visual improvement without geometry changes.

### 6.1 Add micro-bevels to concrete exoskeleton

**File:** `modeling/blend/shivalik_curv_v3.blend`

**Changes via Blender MCP:**
1. Select CURV_Frame_Members object
2. Add Bevel modifier with:
   - Width: 0.015m (1.5cm)
   - Segments: 2
   - Limit method: Angle (66°)
3. Apply modifier

### 6.2 Verify UV0 layout after geometry changes

**Check:**
1. UV0 layer still maps correctly for textures
2. No UV seams causing normal discontinuities
3. Lightmap UV1 still valid (may need re-bake)

### 6.3 Re-export GLB with Draco compression

**Commands:**
```bash
npm run bake  # Re-bake lightmaps if geometry changed
# Export from Blender via MCP or script
```

### 6.4 Validate exported GLB

```bash
npm run glb:validate web/public/models/curv_lm.glb
```

**Verify:** GLB validates with 0 errors, web app loads correctly.

---

## Verification Checklist

After all stages:

1. **Build passes:** `cd web && npm run build` completes without errors
2. **Dev server runs:** `cd web && npm run dev` starts successfully
3. **Visual inspection:**
   - [ ] Concrete shows texture detail at close range
   - [ ] Ground shows paving/asphalt texture detail
   - [ ] Glass shows convincing interior depth
   - [ ] Glass reflection/transmission balance is natural
   - [ ] Shadows are soft and realistic
   - [ ] No crushed shadows or blown highlights at any TOD
   - [ ] Trees don't appear as green blobs
   - [ ] Street furniture provides human scale reference
4. **Performance:**
   - [ ] Desktop maintains 60fps
   - [ ] Mobile maintains 30fps with reduced quality
5. **Git cleanliness:**
   - [ ] No unintended file changes
   - [ ] Backup GLB still intact at `.agents/tasks/curv-extreme-archviz/backups/`

---

## Digest

### Files to Create
| Path | Purpose |
|------|---------|
| `web/src/textures.ts` | Texture loading system with quality tiers |
| `web/public/textures/concrete/` | Concrete PBR textures (1K WebP) |
| `web/public/textures/paving/` | Paving PBR textures (1K WebP) |
| `web/public/textures/asphalt/` | Asphalt PBR textures (1K WebP) |
| `web/public/textures/metal/` | Metal PBR textures (1K WebP) |
| `modeling/scripts/process_web_textures.py` | Texture conversion script |

### Files to Modify
| Path | Changes | Lines (approx) |
|------|---------|----------------|
| `web/src/tower.ts` | Add PBR texture uniforms and sampling to `frame` material | ~lines 90-150 (frame material), ~200-250 (glass) |
| `web/src/glazing.ts` | Enhance `GLAZING_ROOM` with furniture depth, improve slabs | ~lines 50-80 |
| `web/src/ground.ts` | Improve forecourt joint rendering, add texture support | ~lines 150-200 |
| `web/src/trees.ts` | Increase fringe card count, improve silhouettes | ~lines 300-400 |
| `web/src/lighting.ts` | Tune shadow bounds, GTAO integration | ~lines 40-80 |
| `web/src/config.ts` | Add `pbrTexSize`, `interiorDetail`, `vegetationLOD` to Quality | ~lines 1-30 |
| `web/src/main.ts` | Update GTAO params | ~lines 90-110 |

### Build Commands
```bash
cd web && npx tsc --noEmit   # Type check
cd web && npm run dev        # Dev server
cd web && npm run build      # Production build
```

### Test Commands
```bash
cd web && npm run test       # Playwright visual tests
```

### Current Test Status
Tests should pass before and after changes (visual regression baseline may need update).
