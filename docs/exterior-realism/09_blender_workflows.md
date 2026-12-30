# Blender Workflows: Micro-Bevel Geometry Export

This document describes the Blender workflows used to create the beveled geometry for the CURV tower.

## Overview

The micro-bevel workflow adds physically appropriate edge highlights to the concrete exoskeleton and podium elements. This creates realistic light catch along exposed edges without requiring real-time edge detection shaders.

## Source Files

| File | Purpose |
|------|---------|
| `modeling/blend/shivalik_curv_v3.blend` | Original source model |
| `.agents/tasks/curv-extreme-archviz/backups/shivalik_curv_v3_beveled.blend` | Beveled model (Blender source) |
| `web/public/models/curv_beveled.glb` | Exported beveled model (1.4 MB) |

---

## Micro-Bevel Parameters

### Concrete Exoskeleton (65 objects)
- **Objects affected:** `CURV_Frame_*` (frame members, ring beams)
- **Bevel width:** 0.015m (1.5cm)
- **Segments:** 2
- **Limit method:** Angle (66°)
- **Purpose:** Create highlights along vertical fins and horizontal slabs

### Podium Elements (38 objects)
- **Objects affected:** Podium base, plates, horizontal surfaces
- **Bevel width:** 0.011m (1.1cm)
- **Segments:** 2
- **Limit method:** Angle (66°)
- **Purpose:** Soften harsh edges on ground-level elements

---

## Workflow Steps

### 1. Prepare Objects

```python
import bpy

# Select concrete exoskeleton objects
concrete_objects = [obj for obj in bpy.data.objects 
                    if obj.name.startswith('CURV_Frame_') and obj.type == 'MESH']

for obj in concrete_objects:
    obj.select_set(True)
```

### 2. Apply Bevel Modifier

Via Blender MCP `execute_blender_code`:

```python
import bpy

for obj in bpy.context.selected_objects:
    if obj.type != 'MESH':
        continue
    
    # Add bevel modifier
    bevel = obj.modifiers.new(name="MicroBevel", type='BEVEL')
    bevel.width = 0.015  # 1.5cm for exoskeleton
    bevel.segments = 2
    bevel.limit_method = 'ANGLE'
    bevel.angle_limit = 1.15192  # 66 degrees in radians
    
    # Apply modifier
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="MicroBevel")
```

### 3. Verify Normals

After beveling, ensure normals are consistent:

```python
import bpy

for obj in bpy.context.selected_objects:
    if obj.type != 'MESH':
        continue
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
```

### 4. Export GLB with Draco Compression

Export settings:
- **Format:** glTF 2.0 Binary (.glb)
- **Compression:** Draco (quantization: position 14, normal 10, texcoord 12)
- **Apply modifiers:** Yes
- **Include:** Selected objects only

```python
bpy.ops.export_scene.gltf(
    filepath='/path/to/curv_beveled.glb',
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6
)
```

---

## Model Comparison

| Metric | Original (curv.glb) | Beveled (curv_beveled.glb) |
|--------|---------------------|---------------------------|
| File size | 145 KB | 1,445 KB |
| Vertices | ~12,000 | ~65,000 |
| Triangles | ~8,000 | ~48,000 |
| Objects modified | 0 | 103 |

---

## Integration with Three.js

The beveled model loads via feature flag in `bake.ts`:

```typescript
export const bakeModelUrl = (): string => {
  if (fx('bake')) return `${BASE}models/curv_lm.glb`;  // Lightmap model (default)
  if (fx('bevels')) return `${BASE}models/curv_beveled.glb`;  // Beveled model
  return `${BASE}models/curv.glb`;  // Baseline
};
```

**Usage:**
- Default: `?fx=bake` loads lightmap model
- Bevels: `?fx=-bake` loads beveled model (disables lightmap)
- Both flags enabled: lightmap takes precedence

---

## Known Limitations

1. **Lightmap incompatibility:** The beveled model has different UV layouts; existing lightmaps don't apply correctly. A future workflow should bake new lightmaps for the beveled geometry.

2. **File size increase:** Bevels add ~1.3 MB to the model size. For mobile, consider:
   - Using the unbeveled model on mobile
   - Reducing bevel segments to 1
   - Using edge-detect shaders instead (trade file size for shader cost)

3. **66° angle limit:** Some edges that should be beveled may be missed if they're below the threshold. Manual adjustment may be needed for specific edges.

---

## Recommended Future Work

1. **Bake lightmaps for beveled model** — Run the lightmap baking pipeline on `shivalik_curv_v3_beveled.blend` to generate compatible lightmap UVs

2. **LOD variants** — Create lower-poly beveled variants for distance rendering

3. **Normal map baking** — Consider baking bevel detail into normal maps for the original geometry (smaller file size, same visual effect at distance)
