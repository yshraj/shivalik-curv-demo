"""Exterior shots from the shipped v3 tower model (opened read-only, never saved over).

Adds golden-hour sky, reflective glazing, plaza, planting, the drop-off sculpture and
plain context massing. Context buildings are generic volumes, not real neighbours.

usage: blender -b -noaudio -P exterior.py -- --shot NAME --out PATH [--width W] [--samples N]
"""
import argparse, math, os, random, sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C
import lib as L

BLEND = os.path.join(HERE, "..", "..", "blend", "shivalik_curv_v3.blend")
TOP = 121.5

# name: (position, target, vertical FOV, width:height)
SHOTS = {
    "hero": ((-24.0, -310.0, 9.0), (-4.0, 0.0, 73.0), 40.0, (1450, 3140)),
    "overview": ((150.0, -170.0, 55.0), (-4.0, 0.0, 56.0), 46.0, (1290, 1612)),
    "silhouette": ((0.0, -270.0, 30.0), (-4.0, 0.0, 62.0), 33.0, (1290, 1612)),
    "exoskeleton": ((74.0, -66.0, 34.0), (6.0, -8.0, 54.0), 40.0, (1290, 1612)),
    "crown": ((-95.0, -95.0, 148.0), (-6.0, 0.0, 108.0), 34.0, (1290, 1612)),
    "arrive": ((52.0, -26.0, 1.7), (12.0, 2.0, 17.0), 62.0, (1290, 1612)),
    "arrival_pano": ((45.0, 5.0, 1.6), None, None, (2, 1)),
}


def principled(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def restyle(name, color, rough, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.get(name)
    if not m:
        print("WARN no material", name)
        return
    b = principled(m)
    b.inputs["Base Color"].default_value = L.hexlin(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Alpha"].default_value = 1.0
    if emit:
        b.inputs["Emission Color"].default_value = L.hexlin(emit)
        b.inputs["Emission Strength"].default_value = strength


def glazing():
    """Reflective curtain wall with some rooms lit behind it, varying by floor and bay."""
    m = bpy.data.materials.get("CURV_Glass")
    nt = m.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    out = N("ShaderNodeOutputMaterial")
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = L.hexlin("#54707f")
    b.inputs["Metallic"].default_value = 0.85
    b.inputs["Roughness"].default_value = 0.035
    geo = N("ShaderNodeNewGeometry")
    snap = N("ShaderNodeVectorMath")
    snap.operation = "SNAP"
    snap.inputs[1].default_value = (4.3, 4.3, 3.62)
    noise = N("ShaderNodeTexWhiteNoise")
    ramp = N("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 0.86
    ramp.inputs["From Max"].default_value = 1.0
    ramp.inputs["To Min"].default_value = 0.0
    ramp.inputs["To Max"].default_value = 0.7
    nt.links.new(geo.outputs["Position"], snap.inputs[0])
    nt.links.new(snap.outputs[0], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Value"], ramp.inputs["Value"])
    b.inputs["Emission Color"].default_value = L.hexlin("#ffc58a")
    nt.links.new(ramp.outputs["Result"], b.inputs["Emission Strength"])
    nt.links.new(b.outputs[0], out.inputs["Surface"])


def load_tower():
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(BLEND), load_ui=False)
    for o in list(bpy.data.objects):
        if o.type in {"LIGHT", "CAMERA"} or o.name.startswith("CURV_Env"):
            bpy.data.objects.remove(o)
    glazing()
    restyle("CURV_Frame_White", "#e6e3db", 0.38)
    restyle("CURV_Slab", "#cfccc4", 0.6)
    restyle("CURV_Core", "#8d8a84", 0.8)
    restyle("CURV_Paving", "#b3ada2", 0.55)
    restyle("CURV_Accent_Warm", "#8a6a48", 0.35, 1.0)
    sc = bpy.data.objects.get("CURV_Sculpture")
    if sc:
        # the lobby panorama sees it at (28, -7); keep one position across all scenes
        xs = [v.co.x for v in sc.data.vertices]
        ys = [v.co.y for v in sc.data.vertices]
        sc.location = (28.0 - (min(xs) + max(xs)) / 2, -13.0 - (min(ys) + max(ys)) / 2, 0.3)


_blob = []


def blob(x, y, r, rnd, m):
    """Low-poly lumpy tree crown, instanced from one mesh."""
    if not _blob:
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
        jit = random.Random(2)
        for v in bm.verts:
            v.co *= 1 + jit.uniform(-0.28, 0.22)
        me = bpy.data.meshes.new("x_blob")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(m)
        _blob.append(me)
    o = bpy.data.objects.new("x_canopy", _blob[0])
    bpy.context.scene.collection.objects.link(o)
    o.location = (x, y, r * 0.55)
    o.scale = (r, r, r * 0.75)
    o.rotation_euler.z = rnd.uniform(0, 6.28)


def plaza_furniture():
    """Water strips, benches and low lights between the drop-off and the entrance."""
    stone = L.textured("x_bench_st", "marble_01", 2.0, rough=0.3, sat=0.5)
    wood = L.textured("x_bench_w", "oak_veneer_01", 1.4, rough=0.45)
    water = L.mat("x_water", "#1d2b2e", 0.02, metal=0.5)
    lamp = L.mat("x_lamp", "#000000", 1.0, emit="#ffd2a0", strength=5)
    for y0, y1 in ((8.0, 24.0), (-40.0, -24.0)):
        L.box("x_rill_edge", 37.0, 41.0, y0, y1, -0.02, 0.16, stone)
        L.box("x_rill", 37.3, 40.7, y0 + 0.3, y1 - 0.3, 0.16, 0.163, water)
        L.box("x_seat_base", 41.6, 42.4, y0, y1, -0.02, 0.38, stone)
        L.box("x_seat", 41.55, 42.45, y0, y1, 0.38, 0.45, wood)
    for y in range(-36, 40, 8):
        for x in (31.0, 45.0):
            if abs(y) > 5:
                L.box("x_bollard", x - 0.07, x + 0.07, y - 0.07, y + 0.07, -0.02, 0.75, M_dark())
                L.box("x_bollard_l", x - 0.08, x + 0.08, y - 0.08, y + 0.08, 0.75, 0.82, lamp)


def M_dark():
    return bpy.data.materials.get("x_dark") or L.mat("x_dark", "#202226", 0.4)


def context():
    """Ground, plaza, road, planting and soft surrounding massing."""
    M = dict(
        ground=L.mat("x_ground", "#565247", 0.9),
        plaza=L.textured("x_plaza", "granite_tile_04", 3.0, sat=0.3, val=1.35, rough=0.35, tint="#ffe6c8"),
        road=L.mat("x_road", "#34363a", 0.75),
        kerb=L.mat("x_kerb", "#c9c4b8", 0.6),
        green=L.mat("x_green", "#3f4a2c", 0.9),
        bldg=L.mat("x_bldg", "#6d7a86", 0.12, metal=0.7),
        bldg2=L.mat("x_bldg2", "#b8b0a2", 0.6),
        dstone=L.textured("x_dstone", "granite_tile_04", 2.4, rough=0.2, sat=0.3, val=0.42),
    )
    leaves = L.leaf_materials()
    L.box("x_ground", -1500, 1500, -1500, 1500, -0.9, -0.42, M["ground"])
    L.box("x_plaza", -34, 62, -58, 58, -0.42, -0.015, M["plaza"])
    for x0, x1 in ((-58, -40), (68, 82)):
        L.box("x_road", x0, x1, -600, 600, -0.42, -0.36, M["road"])
        for y in range(-590, 600, 12):
            L.box("x_lane", (x0 + x1) / 2 - 0.1, (x0 + x1) / 2 + 0.1, y, y + 5, -0.36, -0.355, M["kerb"])
    L.cyl("x_pool", 28.0, -13.0, -0.015, 0.3, 5.2, M["dstone"], 64)
    rnd = random.Random(11)
    spots = [(48, y) for y in range(-44, 48, 11)] + [(-30, y) for y in range(-48, 52, 12)]
    spots += [(x, 50) for x in range(-18, 46, 13)] + [(x, -50) for x in range(-18, 46, 13)]
    for i, (x, y) in enumerate(spots):
        L.ribbon("x_bed", L.ellipse(x, y, 1.8, 1.8, 24), -0.02, 0.38, 0.22, M["kerb"], closed=True)
        L.vegetation("x_bedv", x, y, 1.5, 0.15, 30, leaves, seed=i + 1, size=(0.2, 0.4))
        L.asset("island_tree_02" if i % 3 == 0 else "tree_small_02", x, y, 0.1,
                yaw=rnd.uniform(0, 360), scale=rnd.uniform(1.3, 1.8))
    # surrounding city: plain volumes with floor bands, kept well back from the tower
    for i in range(170):
        a = rnd.uniform(0, 2 * math.pi)
        d = rnd.uniform(330, 1100)
        x, y = d * math.cos(a), d * math.sin(a)
        if -90 < x + 50 < 40 and abs(y) < 700:
            continue
        w, dp, h = rnd.uniform(16, 36), rnd.uniform(16, 36), rnd.uniform(12, 62)
        L.box("x_far", x - w / 2, x + w / 2, y - dp / 2, y + dp / 2, -0.4, h, M["bldg" if i % 3 else "bldg2"])
        for k in range(1, int(h // 4)):
            L.box("x_band", x - w / 2 - 0.15, x + w / 2 + 0.15, y - dp / 2 - 0.15, y + dp / 2 + 0.15,
                  k * 4.0, k * 4.0 + 0.3, M["bldg2"])
    for i in range(4200):         # distant tree cover so the ground is not a flat sheet
        a = rnd.uniform(0, 2 * math.pi)
        d = rnd.uniform(100, 1500)
        blob(d * math.cos(a), d * math.sin(a), rnd.uniform(2.2, 4.6), rnd, M["green"])
    # generic taller glass towers further out, so upper floors have a skyline to look at
    for i in range(26):
        a = rnd.uniform(0, 2 * math.pi)
        d = rnd.uniform(420, 900)
        x, y = d * math.cos(a), d * math.sin(a)
        w, h = rnd.uniform(22, 34), rnd.uniform(70, 150)
        L.box("x_sky", x - w / 2, x + w / 2, y - w / 2, y + w / 2, -0.4, h, M["bldg"])
        for k in range(1, int(h // 4)):
            L.box("x_skyband", x - w / 2 - 0.15, x + w / 2 + 0.15, y - w / 2 - 0.15, y + w / 2 + 0.15,
                  k * 4.0, k * 4.0 + 0.3, M["bldg2"])
    # street grid across the flat ground
    for v in range(-960, 1000, 160):
        if abs(v) > 100:
            L.box("x_grid_x", v - 5, v + 5, -1100, 1100, -0.42, -0.40, M["road"])
            L.box("x_grid_y", -1100, 1100, v - 5, v + 5, -0.42, -0.398, M["road"])


def light(azimuth=248, elevation=14, sky_rot=0.0):
    """Golden hour: low warm sun (west-south-west by default) over a warm HDRI sky."""
    L.hdri("belfast_sunset_puresky", strength=0.9, rot=sky_rot)
    L.sun(azimuth, elevation, 4.2, "#ffb46c", 1.2)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--shot", required=True, choices=list(SHOTS))
    ap.add_argument("--out", required=True)
    ap.add_argument("--width", type=int)
    ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--exposure", type=float, default=0.0)
    ap.add_argument("--alpha", action="store_true", help="transparent sky")
    ap.add_argument("--layer", choices=["sky", "tower"], help="hero parallax layers")
    a = ap.parse_args(argv)
    load_tower()
    tower = set(bpy.data.objects)
    random.seed(5)
    context()
    if a.shot in ("arrival_pano", "arrive"):
        # the entrance faces east: use a low sun from the south-east so it is not in shade
        plaza_furniture()
        light(128, 17, 120.0)
    else:
        light()
    scene = bpy.context.scene
    C.enable_gpu(scene)
    C.render_settings(scene, a.samples, exposure=a.exposure)
    # hero layers: hide one side from the camera only, so shadows and reflections stay
    if a.layer:
        for o in bpy.data.objects:
            if (o in tower) == (a.layer == "sky"):
                o.visible_camera = False
    # basement levels would show under the tower once the sky or ground is a separate layer
    bpy.context.view_layer.update()
    for o in tower:
        if o.type == "MESH" and max((o.matrix_world @ Vector(c)).z for c in o.bound_box) < 0.35:
            o.hide_render = True
    pos, target, vfov, (rw, rh) = SHOTS[a.shot]
    if target is not None:
        # no tree crowns right in front of the lens: they read as faceted lumps
        for o in bpy.data.objects:
            if o.name.startswith("x_canopy") and math.hypot(o.location.x - pos[0], o.location.y - pos[1]) < 215:
                o.hide_render = True
        # stills get their sky afterwards (skycomp.py)
        a.alpha = True
    if target is None:
        cam = C.pano_camera("pano", pos)
        w = a.width or 4096
        C.render(scene, cam, a.out, w, w // 2)
        return
    yaw, pitch = C.heading(pos, target)
    cam = C.persp_camera("still", pos, yaw, pitch, vfov)
    w = a.width or rw
    h = round(w * rh / rw)
    if a.alpha:
        scene.render.film_transparent = True
    scene.camera = cam
    if a.alpha:
        scene.render.resolution_x, scene.render.resolution_y = w, h
        s = scene.render.image_settings
        s.file_format, s.color_mode, s.color_depth = "PNG", "RGBA", "8"
        scene.render.filepath = a.out
        bpy.ops.render.render(write_still=True)
    else:
        C.render(scene, cam, a.out, w, h)


if __name__ == "__main__":
    main()
