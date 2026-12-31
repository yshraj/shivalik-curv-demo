# PBR Textures Added in Extreme Realism Overhaul

## Provenance

All shipped sets are ambientCG (https://ambientcg.com), CC0 1.0. Raw downloads sit in the git-ignored
`modeling/textures/src/ambientcg/`. Where this table and the sections below disagree, the table is right.

| Set | Asset id | How confirmed |
|---|---|---|
| concrete | Concrete025 | colour map matched against the raw download (PSNR 40.6 dB) |
| paving | PavingStones136 | matched (43.5 dB) |
| asphalt | Asphalt031 | matched (43.1 dB) |
| metal | Metal009 | replaced on 2026-12-31; the earlier set had no traceable source |

## Texture Sources and Licenses

All textures used in this overhaul are **CC0 (Creative Commons Zero)** licensed, requiring no attribution. Sources verified per `02_asset_licences.md`.

### Concrete Textures
- **Source:** AmbientCG (CC0)
- **Files:**
  - `web/public/textures/concrete/color.webp` (404 KB)
  - `web/public/textures/concrete/normal.webp` (601 KB)
  - `web/public/textures/concrete/roughness.webp` (248 KB)
- **Resolution:** 1024x1024 (desktop), downscaled to 512x512 for mobile
- **Usage:** Concrete exoskeleton fins, floor slabs, structural elements (CURV_Frame_White material)
- **Mapping:** Triplanar (world-space) with 0.25 scale factor (4m tile)

### Metal Textures
- **Source:** AmbientCG Metal009 (CC0)
- **Files:**
  - `web/public/textures/metal/color.webp` (121 KB)
  - `web/public/textures/metal/normal.webp` (192 KB)
  - `web/public/textures/metal/roughness.webp` (245 KB)
- **Resolution:** 1024x1024 (desktop), downscaled to 512x512 for mobile
- **Usage:** Dark metal elements (CURV_Frame_DarkMetal material)
- **Mapping:** Triplanar (world-space) with 0.5 scale factor (2m tile)

### Paving Textures
- **Source:** AmbientCG (CC0)
- **Files:**
  - `web/public/textures/paving/color.webp` (198 KB)
  - `web/public/textures/paving/normal.webp` (88 KB)
  - `web/public/textures/paving/roughness.webp` (220 KB)
- **Resolution:** 1024x1024 (desktop), downscaled to 512x512 for mobile
- **Usage:** Entrance plaza forecourt, pedestrian areas
- **Mapping:** World-space UV with automatic blending based on surface albedo

### Asphalt Textures
- **Source:** AmbientCG (CC0)
- **Files:**
  - `web/public/textures/asphalt/color.webp` (387 KB)
  - `web/public/textures/asphalt/normal.webp` (425 KB)
  - `web/public/textures/asphalt/roughness.webp` (384 KB)
- **Resolution:** 1024x1024 (desktop), downscaled to 512x512 for mobile
- **Usage:** Roads and vehicle areas
- **Mapping:** World-space UV with automatic detection (albedo darkness < 0.6)

---

## Total Texture Size

| Category | Size (WebP) |
|----------|-------------|
| Concrete | 1,253 KB |
| Metal | 558 KB |
| Paving | 506 KB |
| Asphalt | 1,196 KB |
| **Total** | **~3.5 MB** |

---

## Texture Loading System

Implemented in `web/src/textures.ts`:

1. **Quality-tier support:** Desktop loads 1024px, mobile loads 512px
2. **Caching:** Singleton `TextureManager` caches loaded textures
3. **Color space handling:** sRGB for color maps, Linear for normal/roughness
4. **Fallback:** If textures fail to load, `uPBRReady` stays 0 and materials use base colors
5. **Triplanar configuration:** Blend weights use 0.2 threshold to eliminate seams

---

## Integration Details

### Concrete Material (tower.ts)

```glsl
// Triplanar sampling with distance fade
vec2 cUv = vWPos.xz * 0.25; // 4m tile
vec3 cCol = texture2D(uConcreteColor, cUv).rgb;
diffuseColor.rgb *= cCol * 1.1;

float fade = 1.0 - smoothstep(50.0, 150.0, length(vWPos - cameraPosition));
normal = normalize(normal + cNorm * 0.35 * fade);

float cRough = texture2D(uConcreteRoughness, cUv).r;
roughnessFactor = mix(roughnessFactor, cRough, 0.6);
```

### Ground Material (ground.ts)

```glsl
// Automatic paving/asphalt detection
float darkness = diffuseColor.r + diffuseColor.g + diffuseColor.b;
float isRoad = step(0.6, darkness); // Dark surfaces get asphalt

// Blend based on distance from camera for performance
float nearBlend = 1.0 - smoothstep(20.0, 80.0, dist);
```

---

## License Compliance

Per `02_asset_licences.md`:
- ✅ AmbientCG: CC0 - No attribution required, redistribution allowed
- ✅ Poly Haven: CC0 - No attribution required, redistribution allowed
- ✅ All textures baked into GLB and served via website are compliant

No attribution is legally required, but the sources are documented here for traceability.
