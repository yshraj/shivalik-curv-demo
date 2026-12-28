"""Labelled calibration panorama: proves Blender -> cube faces -> viewer orientation."""
import math, os, sys
import bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
C.enable_gpu(scene)

def emit(name, col):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*col, 1)
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(e.outputs[0], o.inputs[0])
    return m

def label(text, loc, rot, col):
    cu = bpy.data.curves.new(text, "FONT")
    cu.body = text
    cu.size = 1.6
    cu.align_x = cu.align_y = "CENTER"
    ob = bpy.data.objects.new(text, cu)
    scene.collection.objects.link(ob)
    ob.location, ob.rotation_euler = loc, rot
    cu.materials.append(emit(text, col))

r = math.radians
label("NORTH\nfront", (0, 5, 0), (r(90), 0, 0), (1, 0.1, 0.1))
label("EAST\nright", (5, 0, 0), (r(90), 0, r(-90)), (0.1, 1, 0.1))
label("SOUTH\nback", (0, -5, 0), (r(90), 0, r(180)), (0.2, 0.3, 1))
label("WEST\nleft", (-5, 0, 0), (r(90), 0, r(90)), (1, 1, 0.1))
label("UP\n(top=S)", (0, 0, 5), (r(180), 0, 0), (0.1, 1, 1))
label("DOWN\n(top=N)", (0, 0, -5), (0, 0, 0), (1, 0.1, 1))
w = bpy.data.worlds.new("w")
scene.world = w
C.render_settings(scene, 8)
scene.view_settings.view_transform = "Standard"
cam = C.pano_camera("cal", (0, 0, 0))
C.render(scene, cam, out, 4096, 2048)
