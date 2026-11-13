"""Re-import a GLB into a fresh Blender scene and report structure. Usage:
Blender -b --factory-startup --python modeling/scripts/audit_glb.py -- <file.glb>
"""
import sys
import bpy

f = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
mats = sorted({m.name for o in meshes for m in o.data.materials if m})
from mathutils import Vector  # noqa: E402
mn = Vector((1e9,) * 3)
mx = Vector((-1e9,) * 3)
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mn = Vector(map(min, mn, w))
        mx = Vector(map(max, mx, w))
empty = [o.name for o in meshes if len(o.data.polygons) == 0]
print("AUDIT objects", len(bpy.data.objects), "meshes", len(meshes), "tris", tris)
print("AUDIT materials", mats)
print("AUDIT bbox (Blender Z-up after import) min", tuple(round(v, 2) for v in mn), "max", tuple(round(v, 2) for v in mx))
print("AUDIT size XYZ", tuple(round(mx[i] - mn[i], 2) for i in range(3)))
print("AUDIT empty meshes", empty)
print("AUDIT images", [(i.name, tuple(i.size)) for i in bpy.data.images])
print("AUDIT cameras/lights", [o.name for o in bpy.data.objects if o.type in ("CAMERA", "LIGHT")])
