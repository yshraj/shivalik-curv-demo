"""Headless Blender environment check. Run:
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python modeling/scripts/env_check.py
Creates no geometry."""
import bpy, sys, addon_utils
print("BLENDER", bpy.app.version_string, "| python", sys.version.split()[0])
print("glTF export op:", hasattr(bpy.ops.export_scene, "gltf"), "| import op:", hasattr(bpy.ops.import_scene, "gltf"))
print("glTF addons:", [m.__name__ for m in addon_utils.modules() if "gltf" in m.__name__])
bpy.context.scene.render.engine = "CYCLES"
p = bpy.context.preferences.addons["cycles"].preferences
p.refresh_devices()
print("Cycles devices:", [(d.type, d.name) for d in p.devices])
