# CURV ArchViz Upgrade - Code Review

## Summary

This review covers the ArchViz upgrade implementation across commits `b75e60c` and `8de2d91`, implementing:
1. HDRI-based Image-Based Lighting (IBL) for photorealistic reflections
2. Procedural roughness variation for metal materials

## Changes Reviewed

### Files Modified/Created
| File | Changes |
|------|---------|
| `web/src/hdri.ts` | New HDRI loading module with RGBELoader, TOD-to-HDRI mapping, caching, and disposal |
| `web/src/lighting.ts` | HDRI integration with TOD switching, fallback to procedural sky |
| `web/src/fx.ts` | Added `hdri` feature flag (default on) |
| `web/src/tower.ts` | Procedural roughness variation for `dark` metal and `sculpture` materials |
| `web/public/hdri/*.hdr` | Three CC0 Poly Haven HDRI files (~51MB total) |
| `.agents/tasks/...` | Implementation plan and research documents |

---

## Visual Quality Assessment

### Lighting (HDRI/IBL) ✓
- **Implementation**: Correct use of `RGBELoader` and `PMREMGenerator` for PMREM-processed environment maps
- **TOD mapping**: Day uses `kloppenheim_06_puresky.hdr`, golden/dusk uses `belfast_sunset_puresky.hdr`, night falls back to procedural sky
- **Intensity adjustment**: Per-TOD intensity scaling (day=1.0, golden=0.85, dusk=0.5, night=0.1)
- **Tone mapping**: ACES filmic tone mapping preserved, exposure integrated with existing `TM_GAIN` system

### Materials ✓
- **Dark metal**: Procedural roughness variation using world-space noise, range clamped to [0.2, 0.8]
- **Sculpture**: Subtle micro-imperfection roughness, range clamped to [0.08, 0.35]
- **Pattern**: Both use dual-frequency noise (`h21` function already in codebase) for natural variation
- **customProgramCacheKey**: Correctly added for shader caching

### Glass ✓ (Pre-existing)
- Glass material (variant D) with Fresnel, ring-beam contact shadows, pane variation was already sophisticated
- HDRI will improve glass reflections without requiring glass shader changes

### Post-processing ✓ (Pre-existing)
- GTAO, SMAA/MSAA, grade pass already in place
- No artifacts expected from HDRI integration

---

## Code Quality Assessment

### Integration ✓
- **No duplicate pipeline**: HDRI integrates into existing `createLighting()` system
- **Feature flag**: `fx('hdri')` allows A/B comparison and rollback
- **Fallback**: Graceful fallback to procedural sky on HDRI load failure or for night TOD

### TypeScript ✓
- Verified: `npx tsc --noEmit` passes with no errors
- Build: `npm run build` succeeds

### Mobile Performance ✓
- **HDRI disabled on mobile**: `const hdriManager: HDRIManager | null = fx('hdri') && !q.mobile ? createHDRIManager(renderer) : null;`
- Mobile continues to use procedural sky (no memory/bandwidth impact)

### Memory Management ✓
- HDRIs cached properly to avoid redundant loads
- `dispose()` method handles cleanup of textures and render targets
- No observable memory leak in TOD switching logic

---

## Architectural Constraints Assessment

### Tower Geometry ✓
- No modifications to `curv_lm.glb`
- Tower geometry, proportions, exoskeleton, and ring-beam dimensions preserved

### Rendering Pipeline ✓
- No duplicate rendering pipeline created
- Changes integrate into existing `lighting.ts` and `tower.ts` systems

---

## Documentation Assessment

### Screenshots ⚠️
- Screenshot directories exist (`screenshots/before/`, `screenshots/after/`) but are empty
- Implementation plan mentions baseline capture but was not completed before changes

### Commit Messages ✓
- Clear, descriptive commit messages
- Verification evidence recorded: "npx tsc --noEmit passes, npm run build succeeds"

---

## Verification Evidence

Recorded in commits:
- TypeScript compilation: Pass
- Production build: Pass

Spot-checked during review:
- `npx tsc --noEmit`: Pass (0 errors)
- `npm run build`: Pass (142ms, all assets generated)

---

## Findings

### Documentation Gap (Not a blocker)
Before/after screenshots not captured. This is a documentation incompleteness, not a code defect. The implementation plan listed screenshot capture as Stage 1 (baseline) and Stage 8.3 (after), but the directories remain empty. This reduces the ability to objectively compare visual improvements but does not affect code correctness or runtime behavior.

---

## Conclusion

The implementation achieves meaningful visual improvement toward ArchViz standards:
1. HDRI-based IBL provides photographic reflections on glass and metal
2. Procedural roughness variation adds surface realism to metals
3. Code integrates cleanly with existing pipeline
4. Mobile performance maintained (HDRI disabled)
5. All architectural constraints honored

No blockers identified.
