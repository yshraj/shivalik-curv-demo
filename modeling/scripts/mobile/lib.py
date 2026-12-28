"""Scene-building helpers for the mobile interior renders. Metres, Z up, +X east, +Y north.

Mesh vertices are written in world coordinates (object origin at 0), so box-projected
textures line up across objects.
"""
import math, os, random
import bpy
from mathutils import Vector

ASSETS = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "renders", "mobile", "assets"))


def hexlin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], 1.0)


# ------------------------------------------------------------ materials
def _new(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree, next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def mat(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, spec=0.5):
    m, nt, b = _new(name)
    b.inputs["Base Color"].default_value = hexlin(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Specular IOR Level"].default_value = spec
    if emit:
        b.inputs["Emission Color"].default_value = hexlin(emit)
        b.inputs["Emission Strength"].default_value = strength
    return m


def fabric(name, color, rough=0.95, scale=220, bump=0.35):
    m, nt, b = _new(name)
    b.inputs["Base Color"].default_value = hexlin(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = 0.2
    tc = nt.nodes.new("ShaderNodeTexCoord")
    no = nt.nodes.new("ShaderNodeTexNoise")
    no.inputs["Scale"].default_value = scale
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = bump
    bp.inputs["Distance"].default_value = 0.01
    nt.links.new(tc.outputs["Object"], no.inputs["Vector"])
    nt.links.new(no.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def textured(name, tex, tile_m, rough=None, tint=None, bump=0.15, rot=0.0, sat=1.0, val=1.0):
    """Box-projected PBR texture set; `tile_m` = metres covered by one repeat."""
    m, nt, b = _new(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / tile_m,) * 3
    mp.inputs["Rotation"].default_value = (0, 0, rot)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    def img(kind, data):
        p = os.path.join(ASSETS, "textures", tex, kind + ".jpg")
        if not os.path.exists(p):
            return None
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(p, check_existing=True)
        if data:
            n.image.colorspace_settings.name = "Non-Color"
        n.projection = "BOX"
        n.projection_blend = 0.15
        nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
        return n

    d = img("diff", False)
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Saturation"].default_value = sat
    hsv.inputs["Value"].default_value = val
    nt.links.new(d.outputs["Color"], hsv.inputs["Color"])
    out = hsv.outputs["Color"]
    if tint:
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        mx.blend_type = "MULTIPLY"
        mx.inputs[0].default_value = 1.0
        nt.links.new(out, mx.inputs[6])
        mx.inputs[7].default_value = hexlin(tint)
        out = mx.outputs[2]
    nt.links.new(out, b.inputs["Base Color"])
    r = img("rough", True)
    if rough is not None:
        b.inputs["Roughness"].default_value = rough
    elif r:
        nt.links.new(r.outputs["Color"], b.inputs["Roughness"])
    if bump and r:
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump
        bp.inputs["Distance"].default_value = 0.005
        nt.links.new(d.outputs["Color"], bp.inputs["Height"])
        nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def glass(name, tint="#e8f2ee", reflect=0.06):
    """Thin architectural glass: transparent plus a fresnel-weighted reflection."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    tr.inputs["Color"].default_value = hexlin(tint)
    gl = nt.nodes.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.01
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.25
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = reflect
    mr.inputs["To Max"].default_value = 0.7
    mix = nt.nodes.new("ShaderNodeMixShader")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(lw.outputs["Facing"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], mix.inputs["Fac"])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


# ------------------------------------------------------------ geometry
def obj(name, verts, faces, m, smooth=False, coll=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    if m:
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def box(name, x0, x1, y0, y1, z0, z1, m, bevel=0.0, seg=3):
    v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    ob = obj(name, v, f, m)
    if bevel:
        md = ob.modifiers.new("bevel", "BEVEL")
        md.width = bevel
        md.segments = seg
        md.limit_method = "ANGLE"
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def rbox(name, cx, cy, z0, sx, sy, sz, yaw, m, bevel=0.0, seg=4):
    """Box of size sx*sy*sz centred at (cx,cy), rotated about its own centre (degrees CCW)."""
    ob = box(name, -sx / 2, sx / 2, -sy / 2, sy / 2, 0, sz, m, bevel, seg)
    ob.location = (cx, cy, z0)
    ob.rotation_euler.z = math.radians(yaw)
    return ob


def prism(name, poly, z0, z1, m, smooth=False, bevel=0.0):
    """Extrude a simple CCW polygon."""
    n = len(poly)
    v = [(x, y, z0) for x, y in poly] + [(x, y, z1) for x, y in poly]
    f = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    f += [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    ob = obj(name, v, f, m, smooth=False)
    if bevel:
        md = ob.modifiers.new("bevel", "BEVEL")
        md.width = bevel
        md.segments = 3
        md.limit_method = "ANGLE"
    return ob


def ellipse(cx, cy, rx, ry, n=64, rot=0.0, a0=0.0, a1=360.0):
    out = []
    steps = n if a1 - a0 >= 360 else n + 1
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    for i in range(steps):
        a = math.radians(a0 + (a1 - a0) * i / n)
        x, y = rx * math.cos(a), ry * math.sin(a)
        out.append((cx + x * c - y * s, cy + x * s + y * c))
    return out


def cyl(name, cx, cy, z0, z1, r, m, n=40):
    ob = prism(name, ellipse(cx, cy, r, r, n), z0, z1, m)
    for p in ob.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return ob


def ribbon(name, pts, z0, z1, thick, m, closed=False):
    """Wall of thickness `thick` following a plan polyline (for curved desks, rails, rings)."""
    n = len(pts)
    inner, outer = [], []
    for i, (x, y) in enumerate(pts):
        a = pts[(i - 1) % n] if (closed or i) else pts[i]
        b = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        t = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        nx, ny = -t.y, t.x
        inner.append((x + nx * thick / 2, y + ny * thick / 2))
        outer.append((x - nx * thick / 2, y - ny * thick / 2))
    v = [(x, y, z) for ring, z in ((outer, z0), (outer, z1), (inner, z1), (inner, z0)) for x, y in ring]
    f = []
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for k in range(4):
            a, b = k * n, ((k + 1) % 4) * n
            f.append((a + i, a + j, b + j, b + i))
    if not closed:
        f.append((0, n, 2 * n, 3 * n))
        f.append((n - 1, 4 * n - 1, 3 * n - 1, 2 * n - 1))
    return obj(name, v, f, m)


def tube(name, pts3, radius, m, closed=False):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 4
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts3) - 1)
    for i, p in enumerate(pts3):
        sp.points[i].co = (*p, 1)
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    cu.materials.append(m)
    return ob


# ------------------------------------------------------------ furniture built here
def sofa(name, cx, cy, yaw, length, m_fab, m_base, seats=3, depth=0.98):
    """Low modern sofa; faces local -Y before rotation."""
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    parts = []
    L, D = length, depth
    arm = 0.2
    parts.append(box(name + "_plinth", -L / 2 + 0.08, L / 2 - 0.08, -D / 2 + 0.08, D / 2 - 0.08, 0.0, 0.11, m_base))
    parts.append(box(name + "_base", -L / 2, L / 2, -D / 2, D / 2, 0.11, 0.3, m_fab, 0.05))
    w = (L - 2 * arm) / seats
    for i in range(seats):
        x = -L / 2 + arm + i * w
        parts.append(box(f"{name}_seat{i}", x + 0.006, x + w - 0.006, -D / 2 + 0.01, D / 2 - 0.24, 0.29, 0.46, m_fab, 0.07))
        b = box(f"{name}_back{i}", -w / 2 + 0.01, w / 2 - 0.01, -0.11, 0.11, -0.22, 0.22, m_fab, 0.1)
        b.location = (x + w / 2, D / 2 - 0.27, 0.65)
        b.rotation_euler.x = math.radians(-9)
        parts.append(b)
    parts.append(box(name + "_rear", -L / 2 + 0.02, L / 2 - 0.02, D / 2 - 0.17, D / 2, 0.29, 0.72, m_fab, 0.07))
    for s in (-1, 1):
        xa = s * L / 2
        parts.append(box(f"{name}_arm{s}", min(xa, xa - s * arm), max(xa, xa - s * arm), -D / 2, D / 2 - 0.02, 0.29, 0.62, m_fab, 0.08))
    for p in parts:
        p.parent = root
    root.location = (cx, cy, 0)
    root.rotation_euler.z = math.radians(yaw)
    return root


# ------------------------------------------------------------ CC0 assets
_cache = {}
_pivot = {}


def _base_centre(coll):
    """Centre of the lowest 4 % of the geometry: where the pot or trunk meets the floor."""
    pts = []
    for o in coll.objects:
        if o.type == "MESH":
            mw = o.matrix_basis
            pts += [mw @ v.co for v in o.data.vertices]
    zmin, zmax = min(p.z for p in pts), max(p.z for p in pts)
    low = [p for p in pts if p.z <= zmin + 0.04 * (zmax - zmin)]
    xs, ys = [p.x for p in low], [p.y for p in low]
    c = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, zmin))
    print("asset", coll.name, "pivot", tuple(round(v, 2) for v in c), "height", round(zmax - zmin, 2))
    return c


def asset(name, x, y, z=0.0, yaw=0.0, scale=1.0, jitter=None):
    """Instance a Poly Haven model (collection instance, so repeats are cheap)."""
    if name not in _cache:
        path = os.path.join(ASSETS, "models", name, name + ".blend")
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            # Files with LODs also carry duplicates and loose leaf sources; keep only LOD0.
            main = name + "_LOD0"
            dst.objects = [main] if main in src.objects else src.objects
        coll = bpy.data.collections.new("asset_" + name)
        for o in dst.objects:
            if o is not None and o.type in {"MESH", "EMPTY", "CURVE"}:
                coll.objects.link(o)
        _cache[name] = coll
        _pivot[name] = _base_centre(coll)
    e = bpy.data.objects.new("i_" + name, None)
    e.instance_type = "COLLECTION"
    e.instance_collection = _cache[name]
    bpy.context.scene.collection.objects.link(e)
    e.instance_collection.instance_offset = _pivot[name]
    e.location = (x, y, z)
    e.rotation_euler.z = math.radians(yaw)
    e.scale = (scale,) * 3
    return e


def vegetation(name, x, y, r, z, count, leaf_mats, seed=1, size=(0.12, 0.3), h=(0.25, 0.7)):
    """Dense low planting from instanced leaf clusters (cheap, reads well from standing height)."""
    rnd = random.Random(seed)
    meshes = []
    for k, m in enumerate(leaf_mats):
        verts, faces = [], []
        for i in range(70):
            a, e = rnd.uniform(0, 2 * math.pi), rnd.uniform(0.15, 1.4)
            d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
            base = d * rnd.uniform(0.1, 0.55)
            side = d.cross(Vector((0, 0, 1))).normalized() * rnd.uniform(0.07, 0.14)
            tip = base + d * rnd.uniform(0.3, 0.5) + Vector((0, 0, -0.08))
            mid = base.lerp(tip, 0.5) + Vector((0, 0, 0.05))
            n = len(verts)
            verts += [base, mid + side, tip, mid - side]
            faces.append((n, n + 1, n + 2, n + 3))
        me = bpy.data.meshes.new(f"leaf_{name}_{k}")
        me.from_pydata([tuple(v) for v in verts], [], faces)
        me.materials.append(m)
        meshes.append(me)
    for i in range(count):
        a, d = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * r
        o = bpy.data.objects.new(f"{name}_{i}", meshes[rnd.randrange(len(meshes))])
        bpy.context.scene.collection.objects.link(o)
        s = rnd.uniform(*size) * 1.8
        o.location = (x + math.cos(a) * d, y + math.sin(a) * d, z)
        o.rotation_euler.z = rnd.uniform(0, 6.3)
        o.scale = (s, s, s * rnd.uniform(*h) * 3)


def leaf_materials():
    out = []
    for i, c in enumerate(("#3d5a2a", "#4d6e33", "#2f4a24")):
        m, nt, b = _new(f"leaf{i}")
        b.inputs["Base Color"].default_value = hexlin(c)
        b.inputs["Roughness"].default_value = 0.55
        out.append(m)
    return out


# ------------------------------------------------------------ light
def area(name, loc, energy, color, size, size_y=None, rot=(0, 0, 0), camera=False):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.color = hexlin(color)[:3]
    ld.shape = "RECTANGLE"
    ld.size = size
    ld.size_y = size_y or size
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = tuple(math.radians(a) for a in rot)
    ob.visible_camera = camera
    ob.visible_glossy = camera
    return ob


def sun(azimuth, elevation, energy, color="#ffd9ad", angle=0.6):
    ld = bpy.data.lights.new("sun", "SUN")
    ld.energy = energy
    ld.color = hexlin(color)[:3]
    ld.angle = math.radians(angle)
    ob = bpy.data.objects.new("sun", ld)
    bpy.context.scene.collection.objects.link(ob)
    az, el = math.radians(azimuth), math.radians(elevation)
    to_sun = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    ob.rotation_euler = to_sun.to_track_quat("Z", "Y").to_euler()
    return ob


def hdri(name, strength=1.0, rot=0.0, camera_strength=None):
    w = bpy.data.worlds.new("world")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(rot))
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(os.path.join(ASSETS, "hdri", name + ".hdr"))
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs[0], out.inputs["Surface"])


def text(body, loc, size, m, yaw_face=90, spacing=1.15, extrude=0.012, font="/System/Library/Fonts/Avenir Next.ttc"):
    """Upright lettering facing heading `yaw_face` (degrees, 90 = east)."""
    cu = bpy.data.curves.new(body, "FONT")
    cu.body = body
    cu.size = size
    cu.align_x = cu.align_y = "CENTER"
    cu.space_character = spacing
    cu.extrude = extrude
    if os.path.exists(font):
        cu.font = bpy.data.fonts.load(font, check_existing=True)
    ob = bpy.data.objects.new(body, cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (math.radians(90), 0, math.radians(180 - yaw_face))
    cu.materials.append(m)
    return ob
