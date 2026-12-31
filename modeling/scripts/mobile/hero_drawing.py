"""Hero film "from the drawing": the tower grows out of its own plan, in monochrome.

One continuous parameter, the growth front (a level number), drives the whole
model. A floor above the front rides on it, so every floor, column and pane
leaves the one below; nothing appears without a visible origin. Linework on the
sheets is generated from the same parameters as the meshes.

    Blender -b -noaudio --factory-startup --python hero_drawing.py -- --out DIR
        [--frames 90,120 | --range 72 144] [--portrait] [--width 3840] [--samples 96] [--preview]

Frames that already exist are skipped, so a long render can be resumed.
"""
import argparse
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "modeling", "scripts"))
import gen_geometry as G  # noqa: E402

PARAMS = os.path.join(ROOT, "modeling", "params", "curv_params_v5.json")
BLEND = os.path.join(ROOT, "modeling", "blend", "shivalik_curv_v5.blend")
FPS = 24
# Same ratios as PLATE_ASPECT in web/src/rig.ts.
ASPECT = 3840 / 1636
PORTRAIT_ASPECT = 1440 / 3512
TABLE_Z = -1.0

# Timeline in seconds: (start, end) of each growth front.
FRAME_GROWTH = (3.3, 6.1)
GLASS_GROWTH = (4.1, 6.8)
# Camera keys: time, azimuth (deg, from +X), elevation (deg), distance, target, vertical fov, aperture radius.
# The last pose looks from the south, where the twist and one glass strip read clearly. It keeps the distance,
# height and target of KEYS[0] in web/src/rig.ts; in three.js axes it is p (0, 18, 276), t (0, 56, 0), fov 32.
END = (-90.0, math.degrees(math.atan2(18 - 56, 276)), math.hypot(276, 38), (0, 0, 56), 32.0)
CAMERA = [
    (0.0, -124, 62, 430, (-120, 25, 0), 30, 6.0),
    (2.0, -108, 56, 300, (-30, -5, 0), 30, 4.0),
    (3.4, -98, 40, 245, (0, 0, 8), 31, 2.5),
    (5.0, -93, 16, 315, (0, 0, 52), 32, 1.2),
    (7.0, END[0], END[1], END[2], END[3], END[4], 0.0),
    (8.0, END[0], END[1], END[2], END[3], END[4], 0.0),
]
# A narrow frame cannot hold the wide opening's offsets: these keys aim at a sheet's centre instead.
PORTRAIT_TARGETS = {0: (-104, 14, 0), 1: (0, -5, 0)}


def smooth(a, b, t):
    u = min(1.0, max(0.0, (t - a) / (b - a)))
    return u * u * u * (u * (6 * u - 15) + 10)


# ------------------------------------------------------------ growth
class Tower:
    def __init__(self, M):
        self.M = M
        self.top = M.n_levels - 1
        crown = M.P["roof"].get("open_crown")
        self.zs = list(M.z) + ([M.z[-1] + crown["value"]["height_m"]] if crown else [])
        self.last = len(self.zs) - 1
        self.items = []
        for o in bpy.data.objects:
            if o.type == "MESH" and o.name.startswith("CURV_"):
                self._add(o)

    def _add(self, o):
        n = len(o.data.vertices)
        co = np.empty(n * 3)
        o.data.vertices.foreach_get("co", co)
        co = co.reshape(n, 3)
        parts = o.name.split("_")
        k = int(parts[-1]) if parts[-1].isdigit() else None
        z = co[:, 2]
        glass = "Glass" in o.name or "Mullions" in o.name
        if o.name.startswith(("CURV_Core", "CURV_Atrium")):
            kind, s = "shaft", None
        elif o.name.startswith("CURV_Roof"):
            kind, s = "plant", None
        elif k is None:
            bpy.data.objects.remove(o)  # podium, sculpture: not part of a study model
            return
        elif "RefugeBand" in o.name:
            kind, s = "glass", k + np.clip((z - self.zs[k]) / (self.zs[k + 1] - self.zs[k]), 0, 1)
            k += 0.0
        elif "Members" in o.name or glass:
            mid = (z.max() + z.min()) / 2
            kind, s = ("glass" if glass else "span"), k + (z > mid).astype(float)
        else:  # plates and ring beams
            kind, s = "level", np.full(n, float(k))
        self.items.append((o, co, kind, s, k))

    def _pose(self, s):
        """Plan rotation, lean offset and height of level(s) `s`."""
        t = np.minimum(s, self.top) / float(self.M.n_above)
        th = np.array([self.M.theta(v) for v in t])
        off = np.array([tuple(self.M.offset(v)) for v in t])
        return th, off, np.interp(s, range(len(self.zs)), self.zs)

    def set(self, front, glass_front):
        zf = float(np.interp(front, range(len(self.zs)), self.zs))
        plant = min(1.0, max(0.0, front - self.top))
        # Before the first floor the model lies under the table top; it surfaces out of its own plan.
        sunk = 1.3 * (1.0 - min(1.0, front))
        for o, co, kind, s, k in self.items:
            new = co.copy()
            if kind == "shaft":
                new[:, 2] = np.minimum(co[:, 2], zf - 0.05)
                o.hide_render = front <= 0.05
            elif kind == "plant":
                z0 = self.zs[self.top]
                new[:, 2] = z0 + (co[:, 2] - z0) * plant
                o.hide_render = plant <= 0.0
            else:
                f = glass_front if kind == "glass" else front
                o.hide_render = not (k - 1 < f) if kind == "level" else not (k < f)
                if o.hide_render:
                    continue
                th0, off0, z0 = self._pose(s)
                th1, off1, z1 = self._pose(np.minimum(s, f))
                p = co[:, :2] - off0
                d = th1 - th0
                c, sn = np.cos(d), np.sin(d)
                # rotate the offset-free point by the change of plan angle
                new[:, 0] = p[:, 0] * c - p[:, 1] * sn + off1[:, 0]
                new[:, 1] = p[:, 0] * sn + p[:, 1] * c + off1[:, 1]
                new[:, 2] = co[:, 2] - z0 + z1
            new[:, 2] -= sunk
            o.data.vertices.foreach_set("co", new.ravel())
            o.data.update()
            o.hide_viewport = o.hide_render


# ------------------------------------------------------------ materials and drawing
def material(name, value, rough=0.6, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = (value, value, value, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def light_band(m, centre=20.0, half=75.0, low=0.5):
    """A soft diagonal pool of light across the table: full value in the band, falling away either side."""
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    value = bsdf.inputs["Base Color"].default_value[0]
    pos = nt.nodes.new("ShaderNodeNewGeometry")
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = (0.82, -0.57, 0.0)
    nt.links.new(pos.outputs["Position"], dot.inputs[0])
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.interpolation_type = "SMOOTHSTEP"
    away = nt.nodes.new("ShaderNodeMath")
    away.operation = "ABSOLUTE"
    shift = nt.nodes.new("ShaderNodeMath")
    shift.operation = "SUBTRACT"
    shift.inputs[1].default_value = centre
    nt.links.new(dot.outputs["Value"], shift.inputs[0])
    nt.links.new(shift.outputs[0], away.inputs[0])
    nt.links.new(away.outputs[0], ramp.inputs["Value"])
    ramp.inputs["From Min"].default_value = half * 0.4
    ramp.inputs["From Max"].default_value = half * 2.6
    ramp.inputs["To Min"].default_value = value
    ramp.inputs["To Max"].default_value = value * low
    nt.links.new(ramp.outputs["Result"], bsdf.inputs["Base Color"])


def line(points, width, mat, closed=False, z=TABLE_Z + 0.06):
    cu = bpy.data.curves.new("ink", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = width / 2
    cu.bevel_resolution = 0
    sp = cu.splines.new("POLY")
    sp.points.add(len(points) - 1)
    for i, p in enumerate(points):
        sp.points[i].co = (p[0], p[1], 0, 1)
    sp.use_cyclic_u = closed
    o = bpy.data.objects.new("ink", cu)
    o.location.z = z
    o.scale.z = 0.08  # printed, not a wire lying on the paper
    cu.materials.append(mat)
    bpy.context.scene.collection.objects.link(o)
    return o


def quad(x0, y0, x1, y1, z, mat, name="sheet"):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [], [(0, 1, 2, 3)])
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def sheet(cx, cy, w, h, angle, paper, ink, draw):
    """A drawing sheet with a double border and title strip; `draw` adds linework in sheet coordinates."""
    c, s = math.cos(angle), math.sin(angle)

    def T(p):
        return (cx + p[0] * c - p[1] * s, cy + p[0] * s + p[1] * c)

    me = bpy.data.meshes.new("sheet")
    corners = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    me.from_pydata([(*T(p), TABLE_Z + 0.04) for p in corners], [], [(0, 1, 2, 3)])
    me.materials.append(paper)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("sheet", me))
    for inset, lw in ((3.0, 0.22), (4.4, 0.1)):
        x, y = w / 2 - inset, h / 2 - inset
        line([T(p) for p in ((-x, -y), (x, -y), (x, y), (-x, y))], lw, ink, closed=True)
    x, y = w / 2 - 4.4, h / 2 - 4.4
    line([T((-x, -y + 10)), T((x, -y + 10))], 0.14, ink)
    draw(T)


def lettering(text, at, size, mat):
    cu = bpy.data.curves.new("title", "FONT")
    cu.body = text
    cu.size = size
    cu.align_x = "CENTER"
    cu.materials.append(mat)
    o = bpy.data.objects.new("title", cu)
    o.location = (at[0], at[1], TABLE_Z + 0.08)
    bpy.context.scene.collection.objects.link(o)


def drawings(M, paper, ink, soft):
    base = M.outline_at(0.0)
    cols = M.column_indices()

    def plan(T):
        line([T(p) for p in base], 0.55, ink, closed=True)
        line([T(p) for p in M.outline_inset(0.0, 0.9)], 0.16, ink, closed=True)
        line([T(p) for p in M.atrium_poly()], 0.28, ink, closed=True)
        for poly in M.core_polys().values():
            line([T(p) for p in poly], 0.28, ink, closed=True)
        for i in cols:
            x, y = base[i]
            r = math.hypot(x, y)
            line([T((x * 0.55, y * 0.55)), T((x * (1 + 6 / r), y * (1 + 6 / r)))], 0.16, soft)
            line([T((x * (1 + 6 / r) + 0.9 * math.cos(a), y * (1 + 6 / r) + 0.9 * math.sin(a)))
                  for a in np.linspace(0, 2 * math.pi, 13)[:-1]], 0.2, ink, closed=True)

    def elevation(view):
        def draw(T):
            zs = M.z
            rings = [M.outline_at(M.t(k)) for k in range(M.n_levels)]
            u = (lambda p: p[0]) if view == "south" else (lambda p: p[1])
            y0 = -zs[-1] / 2
            for k, o in enumerate(rings):
                vals = [u(p) for p in o]
                line([T((min(vals), y0 + zs[k])), T((max(vals), y0 + zs[k]))], 0.24, ink)
            for i in cols:
                line([T((u(rings[k][i]), y0 + zs[k])) for k in range(M.n_levels)], 0.3, ink)
            line([T((-34, y0)), T((34, y0))], 0.5, ink)
        return draw

    sheet(0, 0, 80, 96, 0.0, paper, ink, plan)
    lettering("SHIVALIK  CURV", (0, -38.8), 4.2, ink)
    lettering("GIFT CITY, GANDHINAGAR   |   TYPICAL FLOOR PLAN", (0, -42.6), 1.5, ink)
    sheet(-104, 14, 92, 142, math.radians(9), paper, ink, elevation("south"))
    sheet(-214, -8, 92, 142, math.radians(-6), paper, ink, elevation("east"))
    sheet(118, 70, 92, 142, math.radians(-14), paper, ink, elevation("east"))


def aspect_of(args):
    return PORTRAIT_ASPECT if args.portrait else ASPECT


def build(args):
    bpy.ops.wm.open_mainfile(filepath=BLEND, load_ui=False)
    for o in list(bpy.data.objects):
        if o.type in {"LIGHT", "CAMERA"} or o.name.startswith(("CURV_Env", "CURV_Basement", "CURV_Ground", "CURV_Site")):
            bpy.data.objects.remove(o)
    for name, value, rough, metal in (("CURV_Frame_White", 0.78, 0.42, 0.0), ("CURV_Slab", 0.55, 0.6, 0.0),
                                      ("CURV_Core", 0.3, 0.7, 0.0), ("CURV_Roof", 0.4, 0.6, 0.0),
                                      ("CURV_Mullion", 0.25, 0.35, 1.0), ("CURV_Frame_DarkMetal", 0.1, 0.45, 1.0),
                                      ("CURV_Accent_Warm", 0.35, 0.4, 1.0), ("CURV_Paving", 0.5, 0.6, 0.0)):
        material(name, value, rough, metal)
    glass = material("hero_glass", 0.11, 0.07, 1.0)
    for o in bpy.data.objects:
        if o.name.startswith("CURV_Glass") or o.name == "CURV_Atrium_Shaft":
            o.data.materials[0] = glass
    with open(PARAMS) as fh:
        M = G.Model(json.load(fh))
    tower = Tower(M)

    paper = material("paper", 0.8, 0.85)
    table = material("table", 0.5, 0.7)
    ink = material("ink", 0.035, 0.9)
    soft = material("ink_soft", 0.25, 0.9)
    light_band(paper)
    light_band(table)
    quad(-2500, -2500, 2500, 2500, TABLE_Z, table, "table")
    drawings(M, paper, ink, soft)

    scene = bpy.context.scene
    world = bpy.data.worlds.new("studio")  # a fresh one: the saved world carries a coloured sky
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.75, 0.75, 0.75, 1)
    bg.inputs["Strength"].default_value = 0.45
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 2.4
    sun.angle = math.radians(2.5)
    so = bpy.data.objects.new("sun", sun)
    so.rotation_euler = (math.radians(58), 0, math.radians(-38))
    scene.collection.objects.link(so)

    cam = bpy.data.cameras.new("cam")
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 24
    cam.clip_end = 20000
    co = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(co)
    scene.camera = co

    scene.render.resolution_x = args.width
    scene.render.resolution_y = round(args.width / aspect_of(args) / 2) * 2
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.75
    if args.preview:
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.show_shadows = True
        for m in bpy.data.materials:
            n = m.node_tree and m.node_tree.nodes.get("Principled BSDF")
            if n:
                m.diffuse_color = tuple(n.inputs["Base Color"].default_value)
    else:
        scene.render.engine = "CYCLES"
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = "GPU"
        scene.cycles.samples = args.samples
        scene.cycles.adaptive_threshold = 0.01
        scene.cycles.use_denoising = True
        scene.cycles.seed = 7  # fixed seed: less crawl after denoising on a locked camera
        scene.render.use_persistent_data = True
    return scene, tower, co


def interp(keys, t, i):
    """Monotone cubic through column i of the camera keys (zero slope at holds)."""
    ts = [k[0] for k in keys]
    vs = [k[i] for k in keys]
    j = max(0, min(len(ts) - 2, int(np.searchsorted(ts, t, side="right")) - 1))

    def slope(a):
        if a == 0 or a == len(ts) - 1:
            return 0.0
        d0 = (vs[a] - vs[a - 1]) / (ts[a] - ts[a - 1])
        d1 = (vs[a + 1] - vs[a]) / (ts[a + 1] - ts[a])
        return 0.0 if d0 * d1 <= 0 else 2 * d0 * d1 / (d0 + d1)

    h = ts[j + 1] - ts[j]
    u = (t - ts[j]) / h
    return ((2 * u**3 - 3 * u**2 + 1) * vs[j] + (u**3 - 2 * u**2 + u) * h * slope(j)
            + (-2 * u**3 + 3 * u**2) * vs[j + 1] + (u**3 - u**2) * h * slope(j + 1))


def pose(co, t, aspect):
    keys = [(k[0], k[1], k[2], k[3], k[4][0], k[4][1], k[4][2], k[5], k[6]) for k in CAMERA]
    if aspect < 1:
        for i, target in PORTRAIT_TARGETS.items():
            keys[i] = keys[i][:4] + target + keys[i][7:]
    az, el, dist, tx, ty, tz, fov, ap = (interp(keys, t, i) for i in range(1, 9))
    a, e = math.radians(az), math.radians(el)
    target = Vector((tx, ty, tz))
    co.location = target + Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e))) * dist
    co.rotation_euler = (target - co.location).to_track_quat("-Z", "Y").to_euler()
    cam = co.data
    # A narrow frame gets a taller field of view, as the live camera does in rig.ts.
    widen = min(1.9, max(1.0, 0.62 / aspect))
    cam.lens = 12 / (math.tan(math.radians(fov) / 2) * widen)
    cam.dof.use_dof = ap > 0.02
    if cam.dof.use_dof:
        cam.dof.focus_distance = (target - co.location).length
        cam.dof.aperture_fstop = cam.lens / 1000 / (2 * ap)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--frames")
    ap.add_argument("--range", type=int, nargs=2)
    ap.add_argument("--width", type=int)
    ap.add_argument("--portrait", action="store_true")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--preview", action="store_true")
    args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
    args.width = args.width or (1440 if args.portrait else 3840)
    scene, tower, co = build(args)
    if args.frames:
        frames = [int(f) for f in args.frames.split(",")]
    else:
        a, b = args.range or (0, int(CAMERA[-1][0] * FPS))
        frames = range(a, b)
    os.makedirs(args.out, exist_ok=True)
    for f in frames:
        path = os.path.join(os.path.abspath(args.out), f"f{f:04d}.png")
        if os.path.exists(path):
            continue
        t = f / FPS
        tower.set(tower.last * smooth(*FRAME_GROWTH, t), tower.last * smooth(*GLASS_GROWTH, t))
        pose(co, t, aspect_of(args))
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)


main()
