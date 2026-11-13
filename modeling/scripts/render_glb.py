"""Fresh-Blender import of a GLB, render east ortho elevation + 3/4 view (for visual integrity check).
Blender -b --factory-startup --python render_glb.py -- <glb> <out_prefix>"""
import sys, math, bpy
from mathutils import Vector
glb, out = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.use_denoising = True
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.7, 0.8, 1, 1)
w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
ld = bpy.data.lights.new("s", "SUN"); ld.energy = 3
lo = bpy.data.objects.new("s", ld); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(45), 0, math.radians(30))
sc.view_settings.exposure = -0.6
def cam(name, loc, tgt, ortho=None, lens=40):
    cd = bpy.data.cameras.new(name); cd.clip_end = 2000
    if ortho: cd.type = "ORTHO"; cd.ortho_scale = ortho
    else: cd.lens = lens
    co = bpy.data.objects.new(name, cd); co.location = loc; sc.collection.objects.link(co)
    co.rotation_euler = (Vector(tgt) - co.location).to_track_quat("-Z", "Y").to_euler(); return co
ppm = 6.35; ey = 58.38
yc = 720 / ppm - ey; zc = (882 - 513.5) / ppm
# blender import is Z-up again (importer converts)
shots = {"east": (cam("e", (400, yc, zc), (0, yc, zc), ortho=1440 / ppm), (1440, 1027), True),
         "persp": (cam("p", (150, -130, 38), (-1, -4, 55), lens=40), (1100, 860), False)}
for k, (c, res, tr) in shots.items():
    sc.camera = c; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.film_transparent = tr
    sc.render.filepath = f"{out}_{k}.png"; bpy.ops.render.render(write_still=True)
