"""Exterior renders of the v5 tower: golden-hour sky, curtain-wall glazing, planted ground,
road and surrounding towers. The .blend is opened read-only.

The "anat1" shot matches the composition of the client's hero card. Its camera was solved from
silhouette points of that render (RMS 12 px at 1280 x 1800). Surrounding towers, planting and
roads are generic scenery placed to the same composition; they are not real neighbours.

usage: blender -b -noaudio -P exterior_v5.py -- --out PATH [--width 1280] [--samples 128]
"""
import argparse, json, math, os, random, sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import common as C
import lib as L
import gen_geometry as G

BLEND = os.path.join(HERE, "..", "..", "blend", "shivalik_curv_v5.blend")
M = G.Model(json.load(open(os.path.join(HERE, "..", "..", "params", "curv_params_v5.json"))))

# azimuth of the camera (clockwise from north), distance from the core axis, height, extra yaw,
# vertical field of view and lens shift. Pixel coordinates below refer to REF.
CAM = dict(az=35.18, dist=181.8, h=25.05, yaw=-8.74, vfov=53.21, sx=0.217, sy=0.173)
REF = (1280, 1800)
HAZE = (0.68, 0.62, 0.60)


# ------------------------------------------------------------ camera-space placement
def frame():
    a = math.radians(CAM["az"])
    pos = Vector((CAM["dist"] * math.sin(a), CAM["dist"] * math.cos(a), CAM["h"]))
    head = math.atan2(-pos.x, -pos.y) + math.radians(CAM["yaw"])
    fwd = Vector((math.sin(head), math.cos(head), 0))
    rgt = Vector((math.cos(head), -math.sin(head), 0))
    f = (REF[1] / 2) / math.tan(math.radians(CAM["vfov"]) / 2)
    return pos, fwd, rgt, f, head


def at_depth(u, depth):
    """World (x, y) seen at reference column `u`, `depth` metres ahead of the camera."""
    pos, fwd, rgt, f, _ = frame()
    x = (u - REF[0] / 2 + CAM["sx"] * REF[1]) * depth / f
    p = pos + fwd * depth + rgt * x
    return p.x, p.y


def height_at(v, depth):
    f = frame()[3]
    return CAM["h"] - (v - REF[1] / 2 - CAM["sy"] * REF[1]) * depth / f


def on_ground(u, v):
    f = frame()[3]
    return at_depth(u, CAM["h"] * f / (v - REF[1] / 2 - CAM["sy"] * REF[1]))


# ------------------------------------------------------------ node helpers
def nodes(m):
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    return nt, nt.nodes.new


def math_node(nt, op, a, b=None):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def curtain_wall(name, tint, lit=0.05, bay=1.45, floor=None, radius=28.0, origin=(0.0, 0.0), rough=0.015,
                 frame_col=None, fins=False):
    """Reflective glazing that varies pane by pane: slight tilt, blind tone and a few lit rooms.

    `frame_col` also draws mullions and floor bands, for towers that have no modelled frame.
    """
    floor = floor or M.ftf
    m = bpy.data.materials.new(name)
    nt, N = nodes(m)
    geo = N("ShaderNodeNewGeometry")
    sep = N("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs[0])
    x = math_node(nt, "SUBTRACT", sep.outputs["X"], origin[0])
    y = math_node(nt, "SUBTRACT", sep.outputs["Y"], origin[1])
    u = math_node(nt, "MULTIPLY", math_node(nt, "ARCTAN2", y, x), radius / bay)
    v = math_node(nt, "DIVIDE", math_node(nt, "SUBTRACT", sep.outputs["Z"], M.gh), floor)

    def noise(scale_u, seed):
        comb = N("ShaderNodeCombineXYZ")
        nt.links.new(math_node(nt, "FLOOR", math_node(nt, "DIVIDE", u, scale_u)), comb.inputs["X"])
        nt.links.new(math_node(nt, "FLOOR", v), comb.inputs["Y"])
        comb.inputs["Z"].default_value = seed
        wn = N("ShaderNodeTexWhiteNoise")
        nt.links.new(comb.outputs[0], wn.inputs["Vector"])
        return wn

    pane = noise(1.0, 1.0)
    # pane tilt: real units never sit in one plane, so reflections break from pane to pane
    off = N("ShaderNodeVectorMath")
    off.operation = "SUBTRACT"
    nt.links.new(pane.outputs["Color"], off.inputs[0])
    off.inputs[1].default_value = (0.5, 0.5, 0.5)
    sc = N("ShaderNodeVectorMath")
    sc.operation = "SCALE"
    nt.links.new(off.outputs[0], sc.inputs[0])
    sc.inputs["Scale"].default_value = 0.035
    add = N("ShaderNodeVectorMath")
    nt.links.new(geo.outputs["Normal"], add.inputs[0])
    nt.links.new(sc.outputs[0], add.inputs[1])

    b = N("ShaderNodeBsdfPrincipled")
    tone = N("ShaderNodeMapRange")
    tone.inputs["To Min"].default_value = 0.75
    tone.inputs["To Max"].default_value = 1.2
    nt.links.new(noise(3.0, 2.0).outputs["Value"], tone.inputs["Value"])
    col = N("ShaderNodeVectorMath")
    col.operation = "SCALE"
    col.inputs[0].default_value = L.hexlin(tint)[:3]
    nt.links.new(tone.outputs["Result"], col.inputs["Scale"])
    base = col.outputs[0]
    b.inputs["Metallic"].default_value = 1.0
    b.inputs["Roughness"].default_value = rough
    nt.links.new(add.outputs[0], b.inputs["Normal"])
    b.inputs["Emission Color"].default_value = L.hexlin("#ffb774")
    glow = math_node(nt, "GREATER_THAN", noise(4.0, 3.0).outputs["Value"], 1.0 - lit)
    glow = math_node(nt, "MULTIPLY", glow, math_node(nt, "MULTIPLY", pane.outputs["Value"], 0.4))
    if frame_col:
        line = math_node(nt, "MAXIMUM",
                         math_node(nt, "GREATER_THAN", math_node(nt, "FRACT", u), 0.78 if fins else 0.9),
                         math_node(nt, "LESS_THAN", math_node(nt, "FRACT", v), 0.05 if fins else 0.1))
        mx = N("ShaderNodeMix")
        mx.data_type = "RGBA"
        nt.links.new(line, mx.inputs[0])
        nt.links.new(base, mx.inputs[6])
        mx.inputs[7].default_value = L.hexlin(frame_col)
        base = mx.outputs[2]
        nt.links.new(math_node(nt, "ADD", rough, math_node(nt, "MULTIPLY", line, 0.4)), b.inputs["Roughness"])
        nt.links.new(math_node(nt, "SUBTRACT", 1.0, math_node(nt, "MULTIPLY", line, 0.6)), b.inputs["Metallic"])
        glow = math_node(nt, "MULTIPLY", glow, math_node(nt, "SUBTRACT", 1.0, line))
    nt.links.new(base, b.inputs["Base Color"])
    nt.links.new(glow, b.inputs["Emission Strength"])
    out = N("ShaderNodeOutputMaterial")
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def surface(name, color, rough, metal=0.0, scale=0.0, vary=0.0, bump=0.0):
    """Principled surface with soft tonal variation and grain so large areas never look flat."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt, N = nodes(m)
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = L.hexlin(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if scale:
        geo = N("ShaderNodeNewGeometry")
        noise = N("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = scale
        noise.inputs["Detail"].default_value = 6.0
        nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
        mr = N("ShaderNodeMapRange")
        mr.inputs["From Min"].default_value = 0.3
        mr.inputs["From Max"].default_value = 0.7
        mr.inputs["To Min"].default_value = 1.0 - vary
        mr.inputs["To Max"].default_value = 1.0 + vary
        nt.links.new(noise.outputs["Fac"], mr.inputs["Value"])
        col = N("ShaderNodeVectorMath")
        col.operation = "SCALE"
        col.inputs[0].default_value = L.hexlin(color)[:3]
        nt.links.new(mr.outputs["Result"], col.inputs["Scale"])
        nt.links.new(col.outputs[0], b.inputs["Base Color"])
        if bump:
            bp = N("ShaderNodeBump")
            bp.inputs["Strength"].default_value = bump
            bp.inputs["Distance"].default_value = 0.03
            nt.links.new(noise.outputs["Fac"], bp.inputs["Height"])
            nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    out = N("ShaderNodeOutputMaterial")
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def sun_side():
    """Direction of the sunset glow: just outside the right edge of the composed frame."""
    _, fwd, rgt, _, _ = frame()
    return (fwd * 0.85 + rgt * 0.53).normalized()


def add_haze(m, start=190.0, full=1100.0, most=0.82):
    """Aerial perspective inside the shader, so stills and film frames share one method."""
    if not m or not m.use_nodes:
        return
    nt = m.node_tree
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.inputs["Surface"].is_linked), None)
    if not out:
        return
    src = out.inputs["Surface"].links[0].from_socket
    cam = nt.nodes.new("ShaderNodeCameraData")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = start
    mr.inputs["From Max"].default_value = full
    mr.inputs["To Max"].default_value = most
    nt.links.new(cam.outputs["View Distance"], mr.inputs["Value"])
    lp = nt.nodes.new("ShaderNodeLightPath")
    fac = math_node(nt, "MULTIPLY", mr.outputs["Result"], lp.outputs["Is Camera Ray"])
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf and bsdf.inputs["Alpha"].is_linked:   # leaf cards stay see-through
        fac = math_node(nt, "MULTIPLY", fac, bsdf.inputs["Alpha"].links[0].from_socket)
    em = nt.nodes.new("ShaderNodeEmission")
    # haze turns gold towards the low sun
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    nt.links.new(geo.outputs["Incoming"], dot.inputs[0])
    dot.inputs[1].default_value = -sun_side()
    warm = math_node(nt, "POWER", math_node(nt, "MAXIMUM", dot.outputs["Value"], 0.0), 7.0)
    col = nt.nodes.new("ShaderNodeMix")
    col.data_type = "RGBA"
    nt.links.new(warm, col.inputs[0])
    col.inputs[6].default_value = (*HAZE, 1.0)
    col.inputs[7].default_value = (1.6, 1.05, 0.55, 1.0)
    nt.links.new(col.outputs[2], em.inputs["Color"])
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(fac, mix.inputs["Fac"])
    nt.links.new(src, mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])


# ------------------------------------------------------------ scene
def load_tower():
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(BLEND), load_ui=False)
    for o in list(bpy.data.objects):
        if o.type in {"LIGHT", "CAMERA"} or o.name.startswith(("CURV_Env", "CURV_Basement")):
            bpy.data.objects.remove(o)
    surface("CURV_Frame_White", "#e9e4da", 0.42, scale=0.35, vary=0.05)
    surface("CURV_Slab", "#b9b4aa", 0.6)
    surface("CURV_Core", "#4a4844", 0.8)
    surface("CURV_Roof", "#77756f", 0.6, scale=0.8, vary=0.1)
    surface("CURV_Mullion", "#3a3d42", 0.35, 1.0)
    surface("CURV_Frame_DarkMetal", "#1d1f23", 0.45, 1.0)
    surface("CURV_Accent_Warm", "#8a6a48", 0.35, 1.0)
    surface("CURV_Paving", "#a59e92", 0.6, scale=0.5, vary=0.12)
    glass = curtain_wall("v5_glass", "#6f87a6")
    for o in bpy.data.objects:
        if o.name.startswith("CURV_Glass"):
            o.data.materials[0] = glass
    sc = bpy.data.objects.get("CURV_Sculpture")
    if sc:
        sc.hide_render = True


def rounded_tower(u0, u1, v_top, depth, mat, roof, rnd):
    """A generic glass tower filling reference columns u0..u1 with its top at row v_top."""
    f = frame()[3]
    cx, cy = at_depth((u0 + u1) / 2, depth)
    w = (u1 - u0) * depth / f
    d = w * rnd.uniform(0.55, 0.8)
    h = height_at(v_top, depth)
    head = frame()[4]
    n, pts = 48, []
    for i in range(n):
        a = math.tau * i / n
        c, s = math.cos(a), math.sin(a)
        x = math.copysign(abs(c) ** 0.45, c) * w / 2       # superellipse: soft corners
        y = math.copysign(abs(s) ** 0.45, s) * d / 2
        pts.append((cx + x * math.cos(head) + y * math.sin(head), cy - x * math.sin(head) + y * math.cos(head)))
    L.prism("x_tower", pts, -0.5, h, mat)
    L.prism("x_tower_cap", [(cx + (x - cx) * 0.8, cy + (y - cy) * 0.8) for x, y in pts], h, h + 2.5, roof)


def city():
    rnd = random.Random(21)
    roof = surface("x_roof", "#8d939b", 0.6)
    # (left column, right column, top row, depth, glass tint, frame colour, vertical fins)
    for i, (u0, u1, vt, depth, tint, fr, fins) in enumerate((
            (-90, 82, 800, 430, "#2c3d52", "#59636f", False),
            (82, 262, 742, 370, "#22324a", "#4d5663", True),
            (232, 345, 930, 520, "#3d5472", "#7d858e", True),
            (822, 925, 828, 470, "#3f566f", "#c9cdd1", False),
            (898, 1162, 958, 390, "#3c6470", "#8fa0a2", False),
            (1160, 1262, 996, 640, "#a9bdd3", "#e4e8ee", True),
            (1262, 1440, 930, 540, "#46587a", "#848c96", True))):
        x, y = at_depth((u0 + u1) / 2, depth)
        mat = curtain_wall(f"x_cw{i}", tint, lit=0.02, bay=1.8, floor=3.9, radius=40.0,
                           origin=(x * 1.3, y * 1.3), rough=0.06, frame_col=fr, fins=fins)
        rounded_tower(u0, u1, vt, depth, mat, roof, rnd)
    for i in range(46):                               # low blocks closing the gap at the horizon
        u, depth = rnd.uniform(-200, 1500), rnd.uniform(560, 900)
        x, y = at_depth(u, depth)
        w, h = rnd.uniform(18, 45), rnd.uniform(9, 34)
        low = curtain_wall(f"x_low{i}", rnd.choice(("#3f4c5e", "#55606e", "#6b6257")), bay=2.6, floor=3.8,
                           origin=(x * 1.3, y * 1.3), rough=0.15, frame_col="#a8a69f")
        L.box("x_lowb", x - w / 2, x + w / 2, y - w / 2, y + w / 2, -0.5, h, low)
    # the city behind the camera and to the sides: what the tower glass reflects
    mats = [curtain_wall(f"x_far{i}", t, bay=3.0, floor=4.0, radius=60.0, rough=0.05, frame_col=fr)
            for i, (t, fr) in enumerate((("#4a5d78", "#9aa0a8"), ("#8496ac", "#cdd2d8"), ("#6b6660", "#b9b0a2")))]
    pos = frame()[0]
    for i in range(70):
        a, d = rnd.uniform(0, math.tau), rnd.uniform(260, 750)
        x, y = d * math.cos(a), d * math.sin(a)
        rel = Vector((x - pos.x, y - pos.y, 0))
        if rel.normalized().dot(frame()[1]) > 0.8:      # keep the composed skyline clean
            continue
        w, h = rnd.uniform(20, 40), rnd.uniform(25, 110)
        L.box("x_far", x - w / 2, x + w / 2, y - w / 2, y + w / 2, -0.5, h, mats[i % 3])
    # viaduct behind the right side
    deck = surface("x_viaduct", "#6e6c68", 0.7)
    a, b = Vector((*at_depth(830, 330), 0)), Vector((*at_depth(1500, 300), 0))
    z = height_at(1390, 320)
    L.ribbon("x_deck", [(a.x, a.y), (b.x, b.y)], z - 1.6, z, 7.0, deck)
    for i in range(9):
        p = a.lerp(b, i / 8)
        L.cyl("x_pier", p.x, p.y, -0.5, z - 1.5, 1.1, deck, 16)


def smooth_line(pts, step=8):
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = (Vector(pts[max(0, min(len(pts) - 1, j))]) for j in (i - 1, i, i + 1, i + 2))
        for k in range(step):
            t = k / step
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(Vector(pts[-1]))
    return [(p.x, p.y) for p in out]


def ground():
    soil = surface("x_ground", "#3f4232", 0.95, scale=0.05, vary=0.3)
    asphalt = surface("x_road", "#2b2c30", 0.62, scale=1.6, vary=0.18, bump=0.3)
    paint = surface("x_paint", "#d8d4c8", 0.5)
    kerb = surface("x_kerb", "#b7b1a4", 0.6)
    lawn = surface("x_lawn", "#3d5426", 0.9, scale=2.5, vary=0.35, bump=0.5)
    paving = surface("x_plaza", "#8f877a", 0.45, scale=0.9, vary=0.18)
    L.box("x_ground", -1800, 1800, -1800, 1800, -1.2, -0.5, soil)
    L.cyl("x_plaza", 0, -2, -0.5, -0.05, 50, paving, 96)
    roads = [
        [(-200, 1640), (80, 1668), (330, 1722), (640, 1722), (900, 1682), (1080, 1612), (1185, 1535), (1230, 1488)],
        [(1000, 1500), (1180, 1535), (1500, 1575)],
    ]
    for r, pix in enumerate(roads):
        line = smooth_line([on_ground(u, v) for u, v in pix])
        L.ribbon("x_road", line, -0.5, -0.02 + r * 0.004, 11.0, asphalt)
        for i, (x, y) in enumerate(line):
            if i % 3 == 0 and i + 1 < len(line):
                L.ribbon("x_lane", [(x, y), line[i + 1]], 0.0, 0.015 + r * 0.004, 0.18, paint)
        for side in (-5.8, 5.8):
            edge = []
            for i, (x, y) in enumerate(line):
                a, b = Vector(line[max(0, i - 1)]), Vector(line[min(len(line) - 1, i + 1)])
                t = (b - a).normalized()
                edge.append((x - t.y * side, y + t.x * side))
            L.ribbon("x_kerb", edge, -0.3, 0.14, 0.35, kerb)
    for u, v, r in ((110, 1585, 16.0), (290, 1600, 9.0), (1010, 1520, 12.0)):
        x, y = on_ground(u, v)
        L.cyl("x_lawn", x, y, -0.3, 0.02, r, lawn, 48)
    for i, u in enumerate(range(1180, 1275, 16)):       # pedestrian crossing
        a, b = on_ground(u, 1578), on_ground(u + 6, 1592)
        L.ribbon("x_zebra", [a, b], 0.0, 0.02, 0.55, paint)


def car(x, y, heading, paint, glass, tyre):
    """Saloon built from a side profile: bevelled body, glazed cabin and four wheels."""
    def part(name, prof, half, m, bevel):
        n = len(prof)
        v = [(px, s * half, pz) for s in (-1, 1) for px, pz in prof]
        f = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))]
        f += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
        ob = L.obj(name, v, f, m)
        md = ob.modifiers.new("bevel", "BEVEL")
        md.width, md.segments = bevel, 3
        ob.parent = root
        for poly in ob.data.polygons:
            poly.use_smooth = True
        return ob

    root = bpy.data.objects.new("x_car", None)
    bpy.context.scene.collection.objects.link(root)
    part("x_body", [(-2.35, 0.3), (2.3, 0.3), (2.38, 0.68), (1.5, 0.86), (-1.7, 0.95), (-2.35, 0.85)], 0.92, paint, 0.22)
    part("x_cabin", [(-1.55, 0.9), (1.0, 0.84), (0.2, 1.45), (-0.95, 1.46)], 0.78, glass, 0.14)
    for px in (-1.5, 1.5):
        for s in (-1, 1):
            pts = [(px + 0.36 * math.cos(math.tau * k / 16), 0.36 + 0.36 * math.sin(math.tau * k / 16)) for k in range(16)]
            w = part("x_wheel", pts, 0.13, tyre, 0.05)
            w.location.y = s * 0.84
    root.location = (x, y, 0.0)
    root.rotation_euler.z = heading
    root.scale = (1.15,) * 3


def traffic():
    glass = surface("x_carglass", "#1b222b", 0.05, 1.0)
    tyre = surface("x_tyre", "#101010", 0.8)
    paints = [surface(f"x_paint{i}", c, 0.18, 0.8) for i, c in enumerate(("#d9dbdd", "#22262c", "#8b9096"))]
    for i, (a, b) in enumerate((((690, 1735), (760, 1728)), ((1045, 1660), (1000, 1678)),
                                ((1210, 1555), (1180, 1572)), ((180, 1692), (250, 1710)))):
        p, q = Vector(on_ground(*a)), Vector(on_ground(*b))
        car(p.x, p.y, math.atan2(q.y - p.y, q.x - p.x), paints[i % 3], glass, tyre)


def planting():
    rnd = random.Random(8)
    leaves = L.leaf_materials()
    f = frame()[3]

    def tree(x, y, scale):
        L.asset("island_tree_02" if rnd.random() < 0.4 else "tree_small_02", x, y, -0.1,
                yaw=rnd.uniform(0, 360), scale=scale * rnd.uniform(0.85, 1.15))

    # reference-pixel regions: (columns, rows, count, height in metres)
    for (u0, u1), (v0, v1), n, hgt in (
            ((0, 340), (1505, 1545), 55, 9.0),       # left background belt
            ((830, 1280), (1478, 1515), 75, 9.0),    # right background belt
            ((0, 120), (1560, 1620), 8, 7.0),
            ((230, 330), (1548, 1575), 7, 6.0),
            ((860, 1100), (1540, 1590), 18, 7.0),
            ((380, 800), (1602, 1640), 22, 5.0),     # row in front of the tower
            ((0, 560), (1668, 1690), 9, 5.0),
            ((0, 420), (1795, 1900), 20, 7.0),       # foreground canopy
            ((760, 1400), (1780, 1900), 30, 7.0),
            ((1120, 1300), (1615, 1700), 16, 7.0)):
        for _ in range(n):
            x, y = on_ground(rnd.uniform(u0, u1), rnd.uniform(v0, v1))
            if math.hypot(x, y) < 40:
                continue
            tree(x, y, hgt / 5.0)
    for _ in range(500):                              # belt behind the site
        x, y = at_depth(rnd.uniform(-300, 1600), rnd.uniform(235, 340))
        tree(x, y, 2.1)
    for _ in range(1100):                             # distant cover
        x, y = at_depth(rnd.uniform(-600, 1900), rnd.uniform(250, 900))
        tree(x, y, 1.8)
    for i in range(170):
        x, y = on_ground(rnd.uniform(0, 1280), rnd.uniform(1545, 1700))
        if math.hypot(x, y) < 42:
            continue
        L.vegetation(f"x_shrub{i}", x, y, rnd.uniform(0.8, 2.0), -0.1, 14, leaves, seed=i + 1, size=(0.25, 0.55))


def grade_sky():
    """Deeper blue overhead and a warm band at the horizon towards the sun side of the frame."""
    nt = bpy.context.scene.world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    src = bg.inputs["Color"].links[0].from_socket
    geo = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Generated"], sep.inputs[0])

    def ramp(frm, a, b):
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.interpolation_type = "SMOOTHSTEP"
        mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = frm
        mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = a, b
        nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
        return mr.outputs["Result"]

    def tint(prev, color, fac):
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type, mx.blend_type = "RGBA", "MULTIPLY"
        nt.links.new(fac, mx.inputs[0])
        nt.links.new(prev, mx.inputs[6])
        mx.inputs[7].default_value = (*color, 1.0)
        return mx.outputs[2]

    out = tint(src, (0.55, 0.78, 1.15), ramp((0.08, 0.55), 0.0, 1.0))
    out = tint(out, (1.35, 1.0, 0.68), ramp((0.02, 0.28), 1.0, 0.0))
    # low glow where the sun sits, just outside the right of the composed frame
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    nt.links.new(geo.outputs["Generated"], dot.inputs[0])
    dot.inputs[1].default_value = sun_side()
    glow = math_node(nt, "POWER", math_node(nt, "MAXIMUM", dot.outputs["Value"], 0.0), 8.0)
    glow = math_node(nt, "MULTIPLY", glow, ramp((0.0, 0.4), 1.0, 0.0))
    add = nt.nodes.new("ShaderNodeMix")
    add.data_type, add.blend_type, add.clamp_result = "RGBA", "ADD", False
    nt.links.new(glow, add.inputs[0])
    nt.links.new(out, add.inputs[6])
    add.inputs[7].default_value = (4.5, 2.6, 1.0, 1.0)
    nt.links.new(add.outputs[2], bg.inputs["Color"])


def sky_and_sun(rot, sun_az, sun_el):
    L.hdri("kloppenheim_06_puresky", strength=1.0, rot=rot)
    grade_sky()
    L.sun(sun_az, sun_el, 8.0, "#ffa850", 0.8)


def camera(width):
    pos, _, _, _, head = frame()
    cam = C.persp_camera("v5", pos, math.degrees(head), 0.0, CAM["vfov"])
    cam.data.shift_x, cam.data.shift_y = CAM["sx"], CAM["sy"]
    return cam, width, round(width * REF[1] / REF[0])


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--exposure", type=float, default=0.15)
    ap.add_argument("--sky-rot", type=float, default=270.0)
    ap.add_argument("--sun", type=float, nargs=2, default=(322.0, 10.0))
    a = ap.parse_args(argv)
    random.seed(5)
    load_tower()
    city()
    ground()
    traffic()
    planting()
    sky_and_sun(a.sky_rot, *a.sun)
    bpy.context.view_layer.update()
    tower = {m for o in bpy.data.objects if o.name.startswith("CURV_") and o.type == "MESH" for m in o.data.materials}
    for m in bpy.data.materials:
        if m not in tower:
            add_haze(m)
    scene = bpy.context.scene
    C.enable_gpu(scene)
    C.render_settings(scene, a.samples, exposure=a.exposure)
    cam, w, h = camera(a.width)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.color_depth = "PNG", "RGB", "16"
    scene.render.filepath = os.path.abspath(a.out)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
