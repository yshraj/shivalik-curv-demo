"""
Website media for CURV, rendered from the v4 model.

  Blender -b modeling/blend/shivalik_curv_v4.blend --python modeling/scripts/web_film/render_film.py -- \
      --mode film|walk|stills --out modeling/renders/web_film/<dir> [--aspect wide|portrait]
      [--frames 1-300] [--samples 48] [--scale 1.0]

film   : hero construction film (10 s, 30 fps). Its last frame is the plate the live 3D view is painted
         over, so its camera is rig key 0 exactly, parsed from web/src/rig.ts.
walk   : 20 s cinematic in GIFT City context (OSM footprints and roads from web/src/site/site_data.json).
stills : section images.

Nothing here writes the .blend. Coordinates: three.js (x, y, z) is Blender (x, -z, y).
"""
import argparse
import json
import math
import os
import random
import re
import sys

import bpy
import mathutils

V = mathutils.Vector
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
FPS = 30
random.seed(7)


def args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", required=True, choices=["film", "walk", "stills"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--aspect", default="wide", choices=["wide", "portrait"])
    ap.add_argument("--frames", default="")
    ap.add_argument("--only", default="", help="stills: comma separated names")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--scale", type=float, default=1.0)
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def rig_keys():
    """The live camera keys are the contract; read them rather than retyping them."""
    src = open(os.path.join(ROOT, "web/src/rig.ts")).read()
    rows = re.findall(r"\{ p: \[([^\]]+)\], t: \[([^\]]+)\], fov: (\d+) \}", src)
    keys = [([float(v) for v in p.split(",")], [float(v) for v in t.split(",")], float(f)) for p, t, f in rows]
    assert len(keys) == 6, "rig.ts KEYS changed shape"
    return keys


def b(three):
    x, y, z = three
    return V((x, -z, y))


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(h):
    h = h.lstrip("#")
    return tuple(lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def mat(name, color, rough=0.7, metal=0.0, spec=0.4, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    n.inputs["Base Color"].default_value = rgb(color)
    n.inputs["Roughness"].default_value = rough
    n.inputs["Metallic"].default_value = metal
    n.inputs["Specular IOR Level"].default_value = spec
    if emit:
        n.inputs["Emission Color"].default_value = rgb(color)
        n.inputs["Emission Strength"].default_value = emit
    return m


def restyle(table):
    for name, spec in table.items():
        old = bpy.data.materials.get(name)
        if not old:
            continue
        new = mat(name + "_web", *spec)
        old.user_remap(new)


def obj(name, verts, faces, material):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new(name, me)
    if material:
        me.materials.append(material)
    bpy.context.scene.collection.objects.link(o)
    return o


def box(name, cx, cy, z0, z1, w, d, material, rot=0.0):
    c, s = math.cos(rot), math.sin(rot)
    pts = [(cx + c * x - s * y, cy + s * x + c * y) for x, y in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]
    v = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return obj(name, v, f, material)


def strip(name, pts, width, z, material, closed=False):
    """A flat ribbon along a 2D polyline: drawing linework and roads."""
    n = len(pts)
    verts, faces = [], []
    for i in range(n):
        a = V(pts[(i - 1) % n] if (closed or i) else pts[i]).to_2d()
        c = V(pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]).to_2d()
        t = (c - a)
        t = t.normalized() if t.length > 1e-6 else V((1, 0))
        nrm = V((-t.y, t.x)) * width / 2
        p = V(pts[i]).to_2d()
        verts += [(p.x + nrm.x, p.y + nrm.y, z), (p.x - nrm.x, p.y - nrm.y, z)]
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        faces.append((2 * i, 2 * i + 1, 2 * j + 1, 2 * j))
    return obj(name, verts, faces, material)


def outline(o):
    """Convex outline of an object's XY footprint (plate drawings come from the real geometry)."""
    pts = sorted({(round((o.matrix_world @ v.co).x, 2), round((o.matrix_world @ v.co).y, 2)) for v in o.data.vertices})

    def cross(o_, a, c):
        return (a[0] - o_[0]) * (c[1] - o_[1]) - (a[1] - o_[1]) * (c[0] - o_[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) > 1 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) > 1 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def text(body, loc, size, material, rot_z=0.0):
    cu = bpy.data.curves.new("txt", "FONT")
    cu.body = body
    cu.size = size
    cu.align_x = "LEFT"
    o = bpy.data.objects.new("txt", cu)
    o.location = loc
    o.rotation_euler = (0, 0, rot_z)
    cu.materials.append(material)
    bpy.context.scene.collection.objects.link(o)
    return o


# ---------------------------------------------------------------- common scene

def clean():
    for o in list(bpy.context.scene.objects):
        if o.type in {"CAMERA", "LIGHT"} or o.name.startswith(("CURV_Env_", "CURV_Basement", "CURV_Podium_Ramp")):
            bpy.data.objects.remove(o, do_unlink=True)


def sun(az_deg, el_deg, energy, color=(1.0, 0.96, 0.9)):
    az, el = math.radians(az_deg), math.radians(el_deg)
    towards = b((math.sin(az) * math.cos(el), math.sin(el), -math.cos(az) * math.cos(el)))
    li = bpy.data.lights.new("sun", "SUN")
    li.energy = energy
    li.color = color
    li.angle = math.radians(2.0)
    o = bpy.data.objects.new("sun", li)
    o.rotation_euler = towards.to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


def world(backdrop, ambient, strength, backdrop_strength=2.6):
    """Camera rays see the backdrop colour, everything else is lit by the ambient colour."""
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    lp = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    amb = nt.nodes.new("ShaderNodeBackground")
    bg = nt.nodes.new("ShaderNodeBackground")
    amb.inputs["Color"].default_value = rgb(ambient)
    amb.inputs["Strength"].default_value = strength
    bg.inputs["Color"].default_value = rgb(backdrop)
    bg.inputs["Strength"].default_value = backdrop_strength
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(amb.outputs[0], mix.inputs[1])
    nt.links.new(bg.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])


def setup_render(a, w, h, exposure, look="None"):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    sc.cycles.device = "GPU"
    sc.cycles.samples = a.samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
    sc.cycles.max_bounces = 6
    sc.render.use_persistent_data = True
    sc.render.resolution_x = round(w * a.scale)
    sc.render.resolution_y = round(h * a.scale)
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.view_settings.view_transform = "AgX"
    if look != "None":
        sc.view_settings.look = look
    sc.view_settings.exposure = exposure


def camera():
    cam = bpy.data.cameras.new("cam")
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 24
    cam.clip_start, cam.clip_end = 1.0, 9000
    o = bpy.data.objects.new("cam", cam)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o
    return o


def aim(cam, pos, target, vfov_deg):
    cam.location = pos
    cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 12 / math.tan(math.radians(vfov_deg) / 2)


def widened(vfov, aspect):
    """Same rule as CameraRig.update: keep the horizontal field on narrow screens."""
    k = min(1.9, max(1.0, 0.62 / aspect))
    return math.degrees(2 * math.atan(math.tan(math.radians(vfov) / 2) * k))


def smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def spline(path, t):
    """Catmull-Rom through (time, pos, target, fov) stops, eased at both ends of the whole path."""
    if t <= path[0][0]:
        return path[0][1:]
    if t >= path[-1][0]:
        return path[-1][1:]
    i = next(k for k in range(len(path) - 1) if path[k][0] <= t <= path[k + 1][0])
    t0, t1 = path[i][0], path[i + 1][0]
    u = (t - t0) / (t1 - t0)

    def tangent(k, j):
        lo, hi = max(0, k - 1), min(len(path) - 1, k + 1)
        if k in (0, len(path) - 1) or (path[k][1] - path[hi][1]).length < 1e-6:
            return path[k][j] * 0
        return (path[hi][j] - path[lo][j]) / (path[hi][0] - path[lo][0])

    def herm(j):
        p0, p1 = path[i][j], path[i + 1][j]
        m0, m1 = tangent(i, j) * (t1 - t0), tangent(i + 1, j) * (t1 - t0)
        u2, u3 = u * u, u * u * u
        return p0 * (2 * u3 - 3 * u2 + 1) + m0 * (u3 - 2 * u2 + u) + p1 * (-2 * u3 + 3 * u2) + m1 * (u3 - u2)

    pos, tgt = V((herm(1).x, herm(1).y, herm(1).z)), V((herm(2).x, herm(2).y, herm(2).z))
    fov = path[i][3] + (path[i + 1][3] - path[i][3]) * smooth(u)
    return pos, tgt, fov


# ---------------------------------------------------------------- hero film

CLAY = {
    "CURV_Frame_White": ("#f1efeb", 0.55),
    "CURV_Glass": ("#4d5358", 0.12, 0.35, 0.8),
    "CURV_Slab": ("#d8d6d1", 0.8),
    "CURV_Core": ("#a9a7a2", 0.85),
    "CURV_Roof": ("#cfcdc8", 0.7),
    "CURV_Mullion": ("#6b7075", 0.4, 0.6),
    "CURV_Frame_DarkMetal": ("#55585c", 0.45, 0.6),
    "CURV_Accent_Warm": ("#8d8b86", 0.6),
    "CURV_Paving": ("#dddbd6", 0.85),
    "CURV_Sculpture": ("#d5d7da", 0.25, 0.8),
}


def drawings(plates):
    """Architect's sheets on the plinth: real floor outlines and an elevation taken from the model."""
    paper = mat("paper", "#f4f2ec", 0.95, spec=0.05)
    ink = mat("ink", "#2f3135", 0.9, spec=0.0)
    faint = mat("ink_faint", "#8b8d90", 0.9, spec=0.0)
    sheets = []

    def sheet(cx, cy, w, h, rot, z):
        c, s = math.cos(rot), math.sin(rot)

        def at(x, y):
            return (cx + c * x - s * y, cy + s * x + c * y)

        box("sheet", cx, cy, z - 0.06, z, w, h, paper, rot)
        strip("border", [at(x * (w / 2 - 1.2), y * (h / 2 - 1.2)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 0.22, z + 0.02, ink, True)
        strip("tb", [at(-w / 2 + 1.2, -h / 2 + 6), at(w / 2 - 1.2, -h / 2 + 6)], 0.18, z + 0.02, ink)
        sheets.append(at)
        return at

    def title(at, w, h, rot, name, z):
        x, y = at(-w / 2 + 2.6, -h / 2 + 2.4)
        text(name, (x, y, z + 0.03), 2.1, ink, rot)

    # plan sheet, left of the tower: every fourth floor outline, rotating, as a twist study
    for cx, cy, w, h, rot, z, name, levels in (
        (-62, -88, 62, 78, math.radians(24), 0.05, "CURV   TWIST STUDY   G+31", range(0, 33, 4)),
        (46, 92, 58, 70, math.radians(58), 0.10, "CURV   TYPICAL FLOOR PLAN", (12,)),
    ):
        at = sheet(cx, cy, w, h, rot, z)
        title(at, w, h, rot, name, z)
        for k in levels:
            pts = [at(x * 0.72, y * 0.72 + 4) for x, y in outline(plates[k])]
            strip("plan", pts, 0.28 if k in (0, 12) else 0.14, z + 0.03 + k * 0.0004, ink if k in (0, 12, 32) else faint, True)
        for i in range(-3, 4):
            strip("gx", [at(i * 7.0, -h / 2 + 8), at(i * 7.0, h / 2 - 3)], 0.07, z + 0.02, faint)
            strip("gy", [at(-w / 2 + 3, i * 8.0 + 4), at(w / 2 - 3, i * 8.0 + 4)], 0.07, z + 0.02, faint)
    # elevation sheet behind
    at = sheet(-70, 74, 96, 60, math.radians(46), 0.02)
    title(at, 96, 60, math.radians(46), "CURV   ELEVATION   STUDY", 0.02)
    ext = [outline(p) for p in plates]
    for k, pts in enumerate(ext):
        xs = [p[0] for p in pts]
        y = -20 + k * 1.35
        strip("floor", [at(min(xs) * 0.55, y), at(max(xs) * 0.55, y)], 0.16, 0.05, ink)
    for side in (min, max):
        strip("edge", [at(side(p[0] for p in pts) * 0.55, -20 + k * 1.35) for k, pts in enumerate(ext)], 0.22, 0.05, ink)
    # site lines around the tower footprint stay on the plinth in the final frame
    for r, wdt in ((48, 0.22), (58, 0.12), (66, 0.1)):
        strip("site", [(r * math.cos(a / 96 * math.tau), r * math.sin(a / 96 * math.tau)) for a in range(96)], wdt, 0.015, faint, True)
    base = outline(plates[0])
    for k, wdt in ((1.12, 0.3), (1.28, 0.14)):
        strip("foot", [(x * k, y * k) for x, y in base], wdt, 0.02, ink, True)


def studio_floor():
    """Endless drawing table: white near the tower, falling to mid grey at the horizon, like the reference film."""
    m = bpy.data.materials.new("studio_floor")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.85
    bsdf.inputs["Specular IOR Level"].default_value = 0.1
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    dist = nt.nodes.new("ShaderNodeVectorMath")
    dist.operation = "LENGTH"
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 90
    ramp.inputs["From Max"].default_value = 2200
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = rgb("#e8e8e6")
    mix.inputs[7].default_value = rgb("#a9a9a8")
    nt.links.new(geo.outputs["Position"], dist.inputs[0])
    nt.links.new(dist.outputs["Value"], ramp.inputs["Value"])
    nt.links.new(ramp.outputs["Result"], mix.inputs[0])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    R = 6000
    obj("floor", [(-R, -R, -0.12), (R, -R, -0.12), (R, R, -0.12), (-R, R, -0.12)], [(0, 1, 2, 3)], m)


def title_block():
    """The strip of lettering under the finished tower, facing the hero camera. No client logos."""
    ink = bpy.data.materials["ink"]
    fwd = V((-252, 112, 0)).normalized()
    right = V((-fwd.y, fwd.x, 0)) * -1
    rot = math.atan2(right.y, right.x)
    centre = -fwd * 118

    def at(u, v):
        return centre + right * u - fwd * -v

    # the floor is seen at a grazing angle, so lettering and rules are stretched in depth to read upright
    stretch = 5.0
    for v in (2.6 * stretch, -1.9 * stretch):
        p, q = at(-26, v), at(26, v)
        strip("tbline", [(p.x, p.y), (q.x, q.y)], 1.3, 0.0, ink)
    for u, body in ((-24, "CURV"), (-9, "GIFT CITY"), (7, "G+31 COMMERCIAL")):
        o = text(body, at(u, -0.9 * stretch) + V((0, 0, 0.02)), 2.6, ink, rot)
        o.data.size = 3.4 if body == "CURV" else 1.9
        o.data.offset = 0.04
        o.scale.y = stretch


def worker(mats):
    body, skin, hat = mats
    root = bpy.data.objects.new("worker", None)
    bpy.context.scene.collection.objects.link(root)
    parts = [
        box("leg", -0.18, 0, 0, 0.8, 0.22, 0.26, body), box("leg", 0.18, 0, 0, 0.8, 0.22, 0.26, body),
        box("torso", 0, 0, 0.8, 1.5, 0.62, 0.34, body), box("head", 0, 0, 1.52, 1.86, 0.3, 0.3, skin),
        box("hat", 0, 0.02, 1.84, 2.02, 0.42, 0.46, hat),
        box("arm", -0.42, 0.05, 0.85, 1.45, 0.16, 0.2, body), box("arm", 0.42, 0.05, 0.85, 1.45, 0.16, 0.2, body),
    ]
    for p in parts:
        p.parent = root
    return root, parts


def lattice(p0, p1, half, step, width, material, parts):
    """Square lattice mast or jib between two points."""
    p0, p1 = V(p0), V(p1)
    d = (p1 - p0)
    n = max(1, int(d.length / step))
    side = d.normalized().orthogonal().normalized()
    up = d.normalized().cross(side)
    corners = [side * half + up * half, -side * half + up * half, -side * half - up * half, side * half - up * half]

    def bar(a, c):
        t = (c - a).normalized()
        u = t.orthogonal().normalized() * width
        w = t.cross(u).normalized() * width
        v = [a + u, a + w, a - u, a - w, c + u, c + w, c - u, c - w]
        parts.append(obj("bar", v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], material))

    for c in corners:
        bar(p0 + c, p1 + c)
    for i in range(n):
        a, c = p0 + d * (i / n), p0 + d * ((i + 1) / n)
        for k in range(4):
            bar(a + corners[k], c + corners[(k + 1) % 4])


def show(o, first, last=None):
    """Visible from frame `first` to `last` (inclusive)."""
    for f, hidden in ((1, first > 1), (first, False)) + (((last + 1, True),) if last else ()):
        o.hide_render = o.hide_viewport = hidden
        o.keyframe_insert("hide_render", frame=max(1, f))
        o.keyframe_insert("hide_viewport", frame=max(1, f))


def level_of(name):
    m = re.search(r"_(\d{3})$", name)
    return int(m.group(1)) if m else None


BUILD_START, BUILD_END = 66, 232


def floor_frame(k, top=32):
    return BUILD_START + (BUILD_END - 20 - BUILD_START) * (k / top) ** 0.92


def film(a):
    keys = rig_keys()
    clean()
    restyle(CLAY)
    scene_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    plates = sorted((o for o in scene_objs if re.match(r"CURV_Plate_\d+$", o.name)), key=lambda o: o.name)

    # construction: each floor drops into place; frame follows slab, glass follows frame
    lag = {"Plate": 0, "Frame_Ring": 4, "Frame_Members": 7, "Glass": 16, "Frame_Mullions": 20}
    for o in scene_objs:
        m = re.match(r"CURV_(Plate|Frame_Ring|Frame_Members|Glass|Frame_Mullions)_\d+$", o.name)
        if m:
            start = int(floor_frame(level_of(o.name)) + lag[m.group(1)])
            show(o, start)
            z = o.location.z
            o.location.z = z + 7.0
            o.keyframe_insert("location", index=2, frame=start)
            o.location.z = z
            o.keyframe_insert("location", index=2, frame=start + 9)
        elif o.name.startswith(("CURV_Core", "CURV_Atrium_Shaft")):
            # the core leads the floors, as it does on a real site; origins are at z = 0
            show(o, BUILD_START - 12)
            o.scale.z = 0.02
            o.keyframe_insert("scale", index=2, frame=BUILD_START - 12)
            o.scale.z = 1.0
            o.keyframe_insert("scale", index=2, frame=BUILD_END - 34)
        elif o.name.startswith("CURV_Roof") or o.name == "CURV_Frame_RefugeBand_020":
            show(o, int(floor_frame(20)) + 6 if "Refuge" in o.name else BUILD_END - 6)
        else:  # podium, atrium floor, sculpture
            show(o, BUILD_END - 40 if "Sculpture" in o.name else BUILD_START - 8)

    studio_floor()
    drawings(plates)
    before = set(bpy.context.scene.objects)
    if a.aspect == "wide":  # on a phone the hero copy sits where the lettering would be
        title_block()
    # anamorphic lettering only reads from the final viewpoint, so it is drawn in
    # there, from the floor tone to full ink, instead of switching on in one frame
    lettering = set(bpy.context.scene.objects) - before
    if lettering:
        ink = bpy.data.materials["ink"].copy()
        ink.name = "lettering_ink"
        colour = next(n for n in ink.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"]
        for frame, tone in ((248, "#e8e8e6"), (268, "#2f3135")):
            colour.default_value = rgb(tone)
            colour.keyframe_insert("default_value", frame=frame)
        for o in lettering:
            o.data.materials.clear()
            o.data.materials.append(ink)
            show(o, 248)
    wire = mat("wire", "#33363b", 0.9, spec=0.0)
    for k, plate in enumerate(plates):
        zk = max((plate.matrix_world @ v.co).z for v in plate.data.vertices)
        ring = strip("ghost", outline(plate), 0.22, 0.0, wire, True)
        rise = 46 + k
        ring.location.z = 0.05
        ring.keyframe_insert("location", index=2, frame=rise)
        ring.location.z = zk
        ring.keyframe_insert("location", index=2, frame=rise + 34)
        show(ring, 40, int(floor_frame(k)) + 8)

    # figures at the base and a tower crane: both leave before the composition settles
    figure_mats = (mat("w_body", "#4a4d52", 0.9), mat("w_skin", "#b9aca0", 0.8), mat("w_hat", "#f7f6f2", 0.4))
    for i in range(34):
        ang = random.uniform(-2.6, 1.0)
        r = random.uniform(30, 56)
        root, parts = worker(figure_mats)
        p = V((r * math.cos(ang), r * math.sin(ang), 0))
        head = random.uniform(0, math.tau)
        q = p + V((math.cos(head), math.sin(head), 0)) * random.uniform(3, 10)
        root.rotation_euler.z = head - math.pi / 2
        first, last = 40 + i % 24, 196 + i % 20
        for f in range(first, last + 1, 6):
            u = (f - first) / (last - first)
            root.location = p.lerp(q, u) + V((0, 0, 0.09 * abs(math.sin(f * 0.9 + i))))
            root.keyframe_insert("location", frame=f)
        for f, k in ((first, 0.0), (first + 8, 1.5), (last - 8, 1.5), (last, 0.0)):
            root.scale = (k,) * 3
            root.keyframe_insert("scale", frame=f)
        for part in parts:
            show(part, first, last)
    steel = mat("crane", "#9b9da0", 0.5, 0.5)
    crane = []
    lattice((-40, 34, 0), (-40, 34, 132), 1.3, 4.0, 0.14, steel, crane)
    lattice((-40, 34, 132), (8, 4, 132), 0.8, 4.0, 0.1, steel, crane)
    lattice((-40, 34, 132), (-58, 45, 132), 0.8, 4.0, 0.1, steel, crane)
    crane.append(box("cw", -56, 44, 129, 133, 7, 5, steel, math.radians(-32)))
    crane.append(box("cable", -4, 11.5, 100, 132, 0.12, 0.12, steel))
    mast = bpy.data.objects.new("crane_rig", None)
    bpy.context.scene.collection.objects.link(mast)
    for f, k in ((56, 0.001), (100, 1.0), (BUILD_END - 2, 1.0), (BUILD_END + 30, 0.001)):
        mast.scale.z = k
        mast.keyframe_insert("scale", index=2, frame=f)
    for o in crane:
        o.parent = mast
        show(o, 56, BUILD_END + 30)

    sun(170, 32, 3.6)
    world("#f4f4f3", "#dfe3e8", 0.42)
    w, h = (1920, 818) if a.aspect == "wide" else (720, 1756)
    setup_render(a, w, h, 0.0, "AgX - Medium High Contrast")
    aspect = w / h
    k0p, k0t, k0f = keys[0]
    path = [
        (0.0, V((2, -14, 330)), V((2, 0, 0)), 34.0),
        (1.4, V((14, -60, 290)), V((2, -4, 0)), 34.0),
        (3.6, b((96, 46, 150)), V((0, 0, 20)), 42.0),
        (5.6, b(keys[2][0]) * 1.55, V((0, 0, 48)), 44.0),
        (7.2, b(keys[1][0]) * 1.12, b(keys[1][1]), 38.0),
        (9.3, b(k0p), b(k0t), k0f),
        (10.0, b(k0p), b(k0t), k0f),
    ]
    cam = camera()

    def pose(frame):
        t = (frame - 1) / FPS
        pos, tgt, fov = spline(path, t)
        if frame >= 280:
            pos, tgt, fov = b(k0p), b(k0t), k0f
        aim(cam, pos, tgt, widened(fov, aspect))
        bpy.context.scene.view_settings.exposure = -1.7 + 1.95 * smooth((frame - 30) / 150)

    return pose, (1, 300)


# ---------------------------------------------------------------- walkthrough film and stills

PHOTO = {
    "CURV_Frame_White": ("#eceae5", 0.42),
    "CURV_Glass": ("#3d5670", 0.04, 0.85, 1.0),
    "CURV_Slab": ("#b9b8b3", 0.85),
    "CURV_Core": ("#8f8e8a", 0.9),
    "CURV_Roof": ("#bdbcb8", 0.7),
    "CURV_Mullion": ("#4a4f55", 0.35, 0.8),
    "CURV_Accent_Warm": ("#c4813f", 0.5),
    "CURV_Paving": ("#a8a59d", 0.85),
}


def context():
    d = json.load(open(os.path.join(ROOT, "web/src/site/site_data.json")))
    ground = mat("ground", "#77785f", 0.95, spec=0.1)
    plaza = mat("plaza", "#b4b0a6", 0.8, spec=0.2)
    road = mat("asphalt", "#3f4044", 0.85, spec=0.2)
    walls = [mat("nb%d" % i, c, r, m) for i, (c, r, m) in enumerate((("#c9c4b9", 0.7, 0.0), ("#7d8e9d", 0.12, 0.7), ("#a9a296", 0.7, 0.0), ("#5f7284", 0.15, 0.7)))]
    band = mat("band", "#d8d5cd", 0.6)
    leaf = [mat("leaf%d" % i, c, 0.9, spec=0.1) for i, c in enumerate(("#4d6a34", "#3f5b30", "#657c3e"))]
    trunk = mat("trunk", "#6a5844", 0.9)
    water = mat("water", "#4d6a72", 0.08, 0.6)
    # break up the flat fill: patches of dry earth and grass, as on the undeveloped plots around the site
    nt = ground.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    geo, noise, ramp = nt.nodes.new("ShaderNodeNewGeometry"), nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeValToRGB")
    noise.inputs["Scale"].default_value = 0.014
    noise.inputs["Detail"].default_value = 9
    noise.inputs["Roughness"].default_value = 0.68
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.40, rgb("#6c7350")
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.62, rgb("#a4916f")
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    R = 5000
    obj("ground", [(-R, -R, -0.7), (R, -R, -0.7), (R, R, -0.7), (-R, R, -0.7)], [(0, 1, 2, 3)], ground)
    box("plaza", -8, -6, -0.7, -0.06, 108, 128, plaza)
    for ar in d["areas"]:
        if ar["kind"] == "water" and len(ar["pts"]) > 2:
            obj("water", [(x, -z, -0.62) for x, z in ar["pts"]], [tuple(range(len(ar["pts"])))], water)
    for i, r in enumerate(d["roads"]):
        if len(r["pts"]) > 1:
            strip("road", [(x, -z) for x, z in r["pts"]], max(4.0, r["width"]), -0.45 + (i % 7) * 0.004, road)
    for i, bd in enumerate(d["buildings"]):
        pts = [(x, -z) for x, z in bd["pts"]]
        if len(pts) < 3:
            continue
        cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if math.hypot(cx, cy) > 1600 or math.hypot(cx, cy) < 80:
            continue
        lv = bd.get("levels") or 0
        hgt = bd.get("height") or (lv * 3.8 + 4 if lv else 14 + (i * 7) % 22)
        n = len(pts)
        verts = [(x, y, -0.6) for x, y in pts] + [(x, y, hgt) for x, y in pts]
        faces = [(k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n)] + [tuple(range(n, 2 * n))]
        obj("nb", verts, faces, walls[i % 4])
        for z in range(4, int(hgt), 4):
            strip("band", pts, 0.5, z, band, True)
    # street and plaza trees: instanced crowns
    crowns = []
    for i in range(3):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=2.2)
        o = bpy.context.object
        for v in o.data.vertices:
            off = V((i * 9, 0, 0))
            v.co *= 1 + 0.42 * mathutils.noise.noise(v.co * 1.1 + off) + 0.30 * mathutils.noise.noise(v.co * 3.4 + off)
        o.data.materials.append(leaf[i])
        o.data.shade_smooth()
        crowns.append(o.data)
        bpy.data.objects.remove(o, do_unlink=True)
    stem = box("stem_proto", 0, 0, 0, 3.0, 0.35, 0.35, trunk)
    stem_data = stem.data
    bpy.data.objects.remove(stem, do_unlink=True)
    spots = []
    for x, z in ((p for r in d["roads"] for p in r["pts"])):
        if math.hypot(x, z) < 620:
            spots.append((x + random.choice((-1, 1)) * 9, -z + random.uniform(-4, 4)))
    for i in range(70):
        side = random.choice((-1, 1))
        spots.append((-8 + side * random.uniform(46, 52), -6 + random.uniform(-60, 56)))
    for i, (x, y) in enumerate(spots):
        if abs(x) < 32 and abs(y) < 50:
            continue
        s = random.uniform(0.7, 1.2)
        for data, z in ((stem_data, 0), (crowns[i % 3], 4.2 * s)):
            o = bpy.data.objects.new("tree", data)
            o.location = (x, y, z - 0.5)
            o.scale = (s, s, s)
            bpy.context.scene.collection.objects.link(o)


def sky():
    w = bpy.data.worlds.new("sky")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(os.path.join(ROOT, "modeling/hdri/kloppenheim_06_puresky.hdr"))
    bg.inputs["Strength"].default_value = 0.95
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs[0], out.inputs["Surface"])


def photo_scene(a, w, h):
    keys = rig_keys()
    clean()
    restyle(PHOTO)
    context()
    sky()
    sun(170, 32, 3.4, (1.0, 0.93, 0.82))
    setup_render(a, w, h, -0.35)
    return keys, camera()


def walk(a):
    keys, cam = photo_scene(a, 1920, 1080)
    stops = [
        (0.0, b((420, 230, 520)), b((0, 40, 0)), 34.0),
        (3.5, b(keys[0][0]), b(keys[0][1]), 34.0),
        (7.0, b((112, 8, 140)), b((0, 56, 0)), 48.0),
        (10.0, b((-64, 14, 96)), b((0, 48, 0)), 46.0),
        (13.5, b((-150, 74, -20)), b((0, 74, 0)), 36.0),
        (15.5, b((-84, 168, -112)), b((0, 100, 0)), 38.0),
        (17.7, b((176, 132, -154)), b((0, 76, 0)), 36.0),
        (20.0, b((236, 64, 150)), b((0, 58, 0)), 33.0),
    ]

    def pose(frame):
        pos, tgt, fov = spline(stops, (frame - 1) / FPS)
        aim(cam, pos, tgt, fov)

    return pose, (1, 600)


STILLS = {
    # name: (width, height, position, target, vertical fov) in three.js axes
    "silhouette": (900, 1200, (205, 30, 190), (0, 58, 0), 36),
    "atrium": (900, 1200, None, None, 96),  # inside the void looking up; position comes from the model
    "floorplate": (900, 1200, (26, 150, 66), (0, 40, 0), 32),
    "facade": (900, 1200, (92, 66, 58), (8, 64, 0), 30),
    "podium": (900, 1200, (44, 7, 36), (6, 11, 0), 52),
    "core": (900, 1200, (112, 96, 118), (0, 52, 0), 42),
    "skyline": (900, 1200, (540, 90, 420), (0, 62, 0), 24),
    "landmark": (1280, 896, (150, 6, 170), (0, 58, 0), 42),
    "workplace": (1280, 896, (-72, 84, 70), (-6, 78, 0), 34),
    "global": (1280, 896, (330, 210, 300), (0, 36, 0), 36),
    "form": (1920, 900, (300, 40, -170), (0, 60, 0), 30),
    "cta": (1920, 900, (-250, 34, 210), (0, 62, 0), 30),
}


def stills(a):
    keys, cam = photo_scene(a, 900, 1200)
    names = [n for n in STILLS if not a.only or n in a.only.split(",")]
    sc = bpy.context.scene

    meshes = [o for o in sc.objects if o.type == "MESH" and o.name.startswith("CURV_")]
    shaft = next(o for o in meshes if o.name.startswith("CURV_Atrium_Shaft"))
    pts = [shaft.matrix_world @ V(c) for c in shaft.bound_box]
    mid = sum(pts, V()) / 8

    def cutaway(name, o):
        """Sectional views: take the building apart above a level to show what is inside."""
        k = level_of(o.name)
        upper = o.name.startswith(("CURV_Roof", "CURV_Parapet"))
        if name == "floorplate":
            return upper or (k is not None and k > 9)
        if name == "core":
            return upper or (k is not None and k > 7)
        return name == "atrium" and o is shaft

    def pose(i):
        name = names[i - 1]
        w, h, p, t, f = STILLS[name]
        sc.render.resolution_x, sc.render.resolution_y = round(w * a.scale), round(h * a.scale)
        for o in meshes:
            o.hide_render = cutaway(name, o)
            if o.name.startswith(("CURV_Core", "CURV_Atrium_Shaft")):
                o.scale.z = 0.33 if name == "floorplate" else 1.0  # section the core at the same level
        for o in sc.objects:
            if o.name.startswith(("tree", "lamp_")):
                o.hide_render = name == "podium" and (o.location - b(p)).length < 17 if o.name.startswith("tree") else name != "atrium"
        if name == "atrium":
            if not any(o.name.startswith("lamp_") for o in sc.objects):
                for k in range(10):
                    li = bpy.data.lights.new("lamp_%d" % k, "AREA")
                    li.energy, li.size, li.color = 260, 2.5, (1.0, 0.93, 0.84)
                    o = bpy.data.objects.new("lamp_%d" % k, li)
                    o.location = (mid.x + (3 if k % 2 else -3), mid.y, 17 + k * 10.5)
                    o.rotation_euler = (math.pi, 0, 0)  # up-light, hidden from the lens below
                    sc.collection.objects.link(o)
            aim(cam, V((mid.x, mid.y - 1.5, 16)), V((mid.x, mid.y + 1.5, 118)), f)
        else:
            aim(cam, b(p), b(t), f)

    return pose, (1, len(names)), names


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    names = None
    if a.mode == "stills":
        pose, rng, names = stills(a)
    else:
        pose, rng = (film if a.mode == "film" else walk)(a)
    frames = []
    if a.frames:
        for part in a.frames.split(","):
            lo, _, hi = part.partition("-")
            frames += range(int(lo), int(hi or lo) + 1)
    else:
        frames = range(rng[0], rng[1] + 1)
    sc = bpy.context.scene
    for f in frames:
        sc.frame_set(f)
        pose(f)
        path = os.path.join(a.out, (names[f - 1] + ".png") if names else "f%04d.png" % f)
        if not names and os.path.exists(path):
            continue  # resumable
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print("rendered", path, flush=True)


main()
