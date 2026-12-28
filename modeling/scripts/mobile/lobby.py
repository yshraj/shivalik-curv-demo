"""Arrival lobby: an artist's interpretation (no published interior exists).

A double-height hall on the east (entrance) side of the ground floor: curved glazing,
stone floor, timber fin wall, mezzanine, and light rings that turn 38 degrees from the
lowest to the highest, echoing the tower's own total twist (read from curv_params.json).

usage: blender -b -noaudio -P lobby.py -- --mode pano|plaza|clip --out PATH [--samples N] [--width W]
"""
import argparse, json, math, os, random, sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C
import lib as L

PARAMS = json.load(open(os.path.join(HERE, "..", "..", "params", "curv_params.json")))
TWIST = PARAMS["twist"]["total_rotation_deg"]["value"]

H = 7.4                       # clear height (double height; interpretation)
XW, XE = -11.0, 9.0           # west wall, east glazing (before curve)
YS, YN = -12.0, 12.0
EYE = 1.6
PANO = (3.2, 0.0, EYE)
INITIAL_YAW = 270.0


def facade_x(y):
    return XE + 1.8 * (1 - (y / 13.0) ** 2)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(7)
    M = dict(
        floor=L.textured("floor", "marble_01", 3.2, rough=0.09, sat=0.55, val=1.0, bump=0.0),
        stone=L.textured("stone", "marble_01", 2.6, rough=0.45, sat=0.6, val=0.9),
        dstone=L.textured("dstone", "granite_tile_04", 2.4, rough=0.22, sat=0.3, val=0.42),
        oak=L.textured("oak", "oak_veneer_01", 1.6, rough=0.42, sat=0.85),
        walnut=L.textured("walnut", "walnut_veneer", 1.8, rough=0.38),
        plaza=L.textured("plaza", "granite_tile_04", 3.0, sat=0.4, val=1.1),
        white=L.mat("white", "#e9e9e5", 0.42),
        ceil=L.mat("ceil", "#d9d5cc", 0.8),
        bronze=L.mat("bronze", "#6e5b44", 0.32, metal=1.0),
        steel=L.mat("steel", "#b9bbbd", 0.22, metal=1.0),
        dark=L.mat("dark", "#16171a", 0.5),
        glass=L.glass("glass"),
        cove=L.mat("cove", "#000000", 1.0, emit="#ffcf9a", strength=14),
        ring=L.mat("ring", "#000000", 1.0, emit="#ffe2bd", strength=9),
        sofa=L.fabric("sofa", "#d8d2c6"),
        sofag=L.fabric("sofag", "#3c5531"),
        rug=L.fabric("rug", "#a9a196", scale=90, bump=0.8),
        rug2=L.fabric("rug2", "#8f877b", scale=90, bump=0.8),
        soil=L.mat("soil", "#2a211a", 0.95),
        sculpt=L.mat("sculpt", "#c9ccd1", 0.12, metal=1.0),
        road=L.mat("road", "#3a3b3d", 0.9),
        bldg=L.mat("bldg", "#7d8894", 0.15, metal=0.6),
        bldg2=L.mat("bldg2", "#c9c3b8", 0.6),
    )
    leaves = L.leaf_materials()

    # ---- floor, walls, ceiling
    facade = [(facade_x(y), y) for y in [YN - i * (YN - YS) / 32 for i in range(33)]]
    floor_poly = [(XW, YN), (XW, YS)] + list(reversed(facade))
    L.prism("floor", floor_poly, -0.3, 0.0, M["floor"])
    L.prism("ceiling", floor_poly, H, H + 0.4, M["ceil"])
    # inlaid bronze lines in the floor, turning with the tower
    for i in range(3):
        L.ribbon(f"inlay{i}", L.ellipse(-1.0, 0, 3.0 + i * 1.5, 4.6 + i * 2.0, 96, rot=i * TWIST / 4),
                 0.0005, 0.002, 0.025, M["bronze"], closed=True)

    # west wall: timber fins around a dark stone panel with the wordmark
    L.box("wall_w", XW - 0.4, XW - 0.1, YS, YN, 0, H, M["dark"])
    y = YS + 0.1
    while y < YN - 0.1:
        if abs(y) > 3.6:
            L.box("fin", XW - 0.1, XW + 0.12, y, y + 0.09, 0, H, M["oak"], bevel=0.012, seg=2)
        y += 0.17
    L.box("panel", XW - 0.1, XW + 0.05, -3.6, 3.6, 0, H, M["dstone"])
    for yy in (-3.66, 3.6):
        L.box("panel_light", XW + 0.02, XW + 0.06, yy, yy + 0.06, 0, H, M["cove"])
    brass = L.mat("letters", "#f1e6d2", 0.3, metal=0.6, emit="#ffe6c4", strength=1.2)
    L.text("CURV", (XW + 0.1, 0, 3.05), 1.15, brass, yaw_face=90, spacing=1.25)
    L.text("SHIVALIK", (XW + 0.1, 0, 3.95), 0.34, brass, yaw_face=90, spacing=1.6)

    # mezzanine along the west side and both return corners
    mz0, mz1 = 4.15, 4.5
    edge = [(-7.9, YN)] + [(-7.9 - 0.9 * math.cos(math.radians(a)), a / 90 * 8.0) for a in range(75, -76, -5)] + [(-7.9, YS)]
    slab = edge + [(XW + 0.12, YS), (XW + 0.12, YN)]
    L.prism("mezz", list(reversed(slab)), mz0, mz1, M["white"], bevel=0.03)
    L.ribbon("mezz_cove", [(x - 0.14, y) for x, y in edge], mz0 - 0.012, mz0, 0.05, M["cove"])
    L.ribbon("mezz_glass", [(x - 0.07, y) for x, y in edge], mz1, mz1 + 1.05, 0.015, M["glass"])
    L.tube("mezz_rail", [(x - 0.07, y, mz1 + 1.08) for x, y in edge], 0.028, M["bronze"])
    for yy in (-9.5, -6.5, 6.5, 9.5):
        L.asset("potted_plant_02", -9.6, yy, mz1, yaw=random.uniform(0, 360), scale=2.2)
    L.area("mezz_up", (-9.6, 0, H - 0.15), 110, "#ffd4a3", 1.6, 18.0)

    # south wall: stone with three lift doors
    L.box("wall_s", XW, facade_x(YS), YS - 0.4, YS, 0, H, M["stone"])
    for x in (-5.0, -2.2, 0.6):
        L.box("lift_frame", x - 0.86, x + 0.86, YS, YS + 0.07, 0, 2.95, M["bronze"], bevel=0.01)
        L.box("lift_l", x - 0.72, x - 0.006, YS + 0.07, YS + 0.085, 0, 2.75, M["steel"])
        L.box("lift_r", x + 0.006, x + 0.72, YS + 0.07, YS + 0.085, 0, 2.75, M["steel"])
        L.box("lift_lamp", x - 0.18, x + 0.18, YS + 0.07, YS + 0.082, 3.05, 3.1, M["cove"])
    L.box("s_cove", XW, facade_x(YS) - 0.3, YS + 0.02, YS + 0.08, 4.14, 4.17, M["cove"])
    for x in (-7.8, 3.6, 6.4):
        planter(x, YS + 0.9, 0.55, M, leaves)

    # north and east glazing with slim bronze mullions and white columns
    for i in range(len(facade) - 1):
        glaze(facade[i + 1], facade[i], M, door=abs((facade[i][1] + facade[i + 1][1]) / 2) < 1.9)
    north = [(XW + 0.1 + i * (facade_x(YN) - XW - 0.1) / 14, YN) for i in range(15)]
    for a, b in zip(north, north[1:]):
        glaze(a, b, M)
    for yy in (-9.4, -4.7, 4.7, 9.4):
        L.cyl("col", facade_x(yy) - 0.75, yy, 0, H, 0.3, M["white"])
    for x in (-4.5, 0.8, 6.0):
        L.cyl("col_n", x, YN - 0.8, 0, H, 0.3, M["white"])
    # door frame and canopy
    for yy in (-1.92, 1.86):
        L.box("jamb", facade_x(0) - 0.12, facade_x(0) + 0.06, yy, yy + 0.06, 0, 3.0, M["bronze"])
    L.box("door_head", facade_x(0) - 0.14, facade_x(0) + 0.08, -1.92, 1.92, 3.0, 3.14, M["bronze"])
    L.box("canopy", XE + 1.6, XE + 6.8, -5.5, 5.5, 4.2, 4.5, M["dstone"], bevel=0.06)
    L.box("canopy_cove", XE + 2.2, XE + 6.2, -4.8, -4.4, 4.185, 4.2, M["cove"])
    L.box("canopy_cove", XE + 2.2, XE + 6.2, 4.4, 4.8, 4.185, 4.2, M["cove"])
    for yy in (-5.0, 5.0):
        L.cyl("canopy_col", XE + 6.2, yy, 0, 4.2, 0.14, M["bronze"])

    # ---- the turning light rings (lowest to highest = the tower's total twist)
    n = 5
    for i in range(n):
        z = 5.35 + i * 0.4
        rx, ry = 3.5 - i * 0.34, 5.6 - i * 0.6
        pts = L.ellipse(-0.6, 0, rx, ry, 120, rot=i * TWIST / (n - 1) - TWIST / 2)
        L.ribbon(f"ring{i}", pts, z, z + 0.11, 0.09, M["white"], closed=True)
        L.ribbon(f"ringl{i}", pts, z - 0.012, z, 0.055, M["ring"], closed=True)
        for k in (0, 40, 80):
            L.tube(f"wire{i}{k}", [(*pts[k], z + 0.1), (*pts[k], H)], 0.005, M["steel"])
    # oak slats on the ceiling, running towards the entrance
    y = YS + 0.2
    while y < YN - 0.2:
        L.box("slat", XW + 0.3, facade_x(y) - 0.4, y, y + 0.1, H - 0.1, H, M["oak"])
        y += 0.42

    # ---- reception: curved fluted desk
    arc = [(-7.0 + 1.3 * math.cos(math.radians(a)), 2.9 * math.sin(math.radians(a))) for a in range(-78, 79, 3)]
    L.ribbon("desk_body", arc, 0.09, 1.02, 0.34, M["walnut"])
    for k in range(1, len(arc) - 1):
        x, yy = arc[k]
        d = Vector((x + 7.0, yy * 1.3 / 2.9 * 1.3 / 2.9)).normalized()
        L.cyl("flute", x + d.x * 0.17, yy + d.y * 0.17, 0.09, 1.02, 0.045, M["walnut"], 12)
    L.ribbon("desk_top", [(x + 0.05, yy) for x, yy in arc], 1.02, 1.09, 0.58, M["floor"])
    L.ribbon("desk_glow", [(x + 0.12, yy) for x, yy in arc], 0.02, 0.08, 0.06, M["cove"])
    for yy in (-1.4, 1.4):
        L.box("screen", -6.35, -6.31, yy - 0.3, yy + 0.3, 1.14, 1.52, M["dark"], bevel=0.008)
        L.box("screen_foot", -6.36, -6.3, yy - 0.04, yy + 0.04, 1.09, 1.15, M["steel"])

    # ---- lounge, north side
    L.prism("rug_n", L.ellipse(-1.2, 7.2, 3.5, 3.0, 64, rot=12), 0.001, 0.014, M["rug"])
    L.sofa("sofa_a", -1.2, 9.1, 0, 3.1, M["sofa"], M["dark"])
    L.sofa("sofa_b", -3.9, 7.0, 90, 2.3, M["sofa"], M["dark"], seats=2)
    L.asset("modern_coffee_table_01", -1.3, 7.1, 0.014, yaw=0)
    L.asset("modern_arm_chair_01", -0.2, 5.0, 0.014, yaw=196)
    L.asset("modern_arm_chair_01", -2.2, 5.0, 0.014, yaw=162)
    L.asset("potted_plant_01", -4.2, 9.6, 0.0, scale=1.6)
    books(-1.0, 7.1, 0.46, M)
    # ---- lounge, south side
    L.prism("rug_s", L.ellipse(-2.0, -6.4, 3.0, 2.6, 64, rot=-18), 0.001, 0.014, M["rug2"])
    L.sofa("sofa_c", -2.0, -8.2, 180, 2.6, M["sofag"], M["dark"])
    L.asset("coffee_table_round_01", -2.0, -6.4, 0.014)
    L.asset("mid_century_lounge_chair", -3.4, -4.9, 0.014, yaw=38)
    L.asset("mid_century_lounge_chair", -0.5, -4.8, 0.014, yaw=-35)
    # floor lamps beside both lounges
    for x, yy in ((1.0, 9.2), (-4.2, -8.0)):
        L.cyl("lamp_base", x, yy, 0, 0.03, 0.2, M["bronze"])
        L.cyl("lamp_stem", x, yy, 0.03, 1.55, 0.014, M["bronze"], 12)
        L.cyl("lamp_shade", x, yy, 1.5, 1.82, 0.19, L.mat(f"shade{x}", "#f3e7d3", 0.9, emit="#ffd9a8", strength=2.2))

    # ---- planted islands with trees flanking the entrance route
    for x, yy, s in ((5.4, 5.9, 1.0), (5.0, -6.2, 0.95)):
        L.ribbon("seat_ring", L.ellipse(x, yy, 1.45, 1.45, 72), 0.0, 0.45, 0.34, M["stone"], closed=True)
        L.ribbon("seat_top", L.ellipse(x, yy, 1.47, 1.47, 72), 0.45, 0.5, 0.42, M["oak"], closed=True)
        L.prism("soil", L.ellipse(x, yy, 1.3, 1.3, 48), 0.0, 0.34, M["soil"])
        L.vegetation("under", x, yy, 1.1, 0.34, 70, leaves, seed=int(x * 10 + yy), size=(0.1, 0.22))
        L.asset("tree_small_02", x, yy, 0.3, yaw=random.uniform(0, 360), scale=s)

    exterior(M, leaves)

    # ---- light: low morning sun through the east glazing, warm interior layers
    L.hdri("kloppenheim_06_puresky", strength=1.1, rot=0.0)
    L.sun(112, 21, 4.2, "#ffd3a0")
    L.area("fill_e", (XE - 0.6, 0, 3.6), 260, "#cfe0ff", 22.0, 6.0, rot=(0, 90, 0))
    L.area("fill_n", (0, YN - 0.5, 3.6), 120, "#dbe6ff", 18.0, 6.0, rot=(-90, 0, 0))
    L.area("warm_c", (-2.0, 0, H - 0.5), 150, "#ffd9ae", 7.0, 12.0)
    L.area("warm_desk", (-7.2, 0, 3.9), 70, "#ffd2a0", 1.0, 5.0)
    for y0 in (-6.5, 7.0):
        L.area("warm_lounge", (-2.0, y0, 5.6), 70, "#ffdcb4", 2.5)


def planter(x, y, r, M, leaves):
    L.cyl("planter", x, y, 0, 0.6, r, M["dstone"])
    L.vegetation("pl", x, y, r * 0.7, 0.58, 26, leaves, seed=int(x * 100) & 1023, size=(0.14, 0.3))


def glaze(a, b, M, door=False):
    """One glazing bay between plan points a and b."""
    t = Vector((b[0] - a[0], b[1] - a[1])).normalized()
    pts = [a, b]
    if not door:
        L.ribbon("pane", pts, 0.08, H - 0.05, 0.012, M["glass"])
        L.ribbon("sill", pts, 0.0, 0.08, 0.1, M["bronze"])
        L.ribbon("transom", pts, 3.0, 3.07, 0.09, M["bronze"])
    else:
        L.ribbon("pane_over", pts, 3.14, H - 0.05, 0.012, M["glass"])
    L.ribbon("head", pts, H - 0.12, H, 0.14, M["bronze"])
    if not door:
        L.box("mullion", a[0] - 0.035, a[0] + 0.035, a[1] - 0.035, a[1] + 0.035, 0, H, M["bronze"])


def books(x, y, z, M):
    cols = ["#38572b", "#e9e4da", "#7b5b3c"]
    h = z
    for i, c in enumerate(cols):
        L.rbox("book", x, y, h, 0.34 - i * 0.03, 0.25 - i * 0.02, 0.035, 12 * i, L.mat("book" + c, c, 0.6), bevel=0.004)
        h += 0.035


def exterior(M, leaves):
    """Entrance plaza, planting, the drop-off sculpture and a soft distant skyline."""
    L.box("ground", -600, 600, -600, 600, -0.6, -0.31, M["road"])
    L.box("plaza_e", 9.0, 46, -40, 40, -0.3, -0.012, M["plaza"])
    L.box("plaza_n", -30, 9.0, 12.0, 40, -0.3, -0.012, M["plaza"])
    for y in (-20, -13, -8, 8, 13, 20):
        L.ribbon("bed", L.ellipse(19.5, y, 1.5, 1.5, 40), -0.02, 0.4, 0.2, M["dstone"], closed=True)
        L.vegetation("bedv", 19.5, y, 1.25, 0.2, 40, leaves, seed=y + 50, size=(0.16, 0.34))
        L.asset("tree_small_02", 19.5, y, 0.1, yaw=random.uniform(0, 360), scale=1.25)
    for x in (-6, 0, 6, 12):
        L.asset("island_tree_02", x * 1.6, 22 + (x % 4), 0.0, yaw=random.uniform(0, 360), scale=1.5)
    for i, y in enumerate((-30, -22, -16, 4, 12, 18, 26, 33)):
        L.asset("island_tree_02" if i % 2 else "tree_small_02", 40 + (i % 3) * 2.5, y, 0.0, yaw=(i * 67) % 360, scale=1.5)
    # flowing silver ribbon (same construction as the desktop model's entrance sculpture)
    E = PARAMS["entrance"]
    hgt = E.get("sculpture_height_m", 7.5)
    rad = E.get("sculpture_radius_m", 4.2)
    hgt = hgt["value"] if isinstance(hgt, dict) else hgt
    rad = rad["value"] if isinstance(rad, dict) else rad
    cx, cy = 28.0, -7.0
    n, verts, faces = 64, [], []
    for i in range(n + 1):
        u = i / n
        a = math.radians(-120 + 300 * u)
        r = rad * (0.42 + 0.58 * math.sin(math.pi * (0.18 + 0.82 * u)))
        z = hgt * (u ** 0.82) + 0.4
        tw = math.radians(20 + 150 * u)
        w = 1.9 * (1 - 0.45 * u)
        ux, uy, uz = -math.sin(a) * math.cos(tw), math.cos(a) * math.cos(tw), math.sin(tw)
        for s in (-1, 1):
            verts.append((cx + r * math.cos(a) + ux * w / 2 * s, cy + r * math.sin(a) + uy * w / 2 * s, z + uz * w / 2 * s))
    for i in range(n):
        faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    ob = L.obj("sculpture", verts, faces, M["sculpt"], smooth=True)
    md = ob.modifiers.new("solid", "SOLIDIFY")
    md.thickness = 0.08
    L.cyl("pool", cx, cy, -0.01, 0.28, rad + 0.8, M["dstone"], 64)
    # distant skyline, deliberately plain: context only, not a claim about real buildings
    rnd = random.Random(3)
    for i in range(46):
        a = rnd.uniform(0, 2 * math.pi)
        d = rnd.uniform(220, 480)
        x, y = d * math.cos(a), d * math.sin(a)
        w, h = rnd.uniform(12, 26), rnd.uniform(14, 70)
        L.box("far", x - w / 2, x + w / 2, y - w / 2, y + w / 2, -0.4, h, M["bldg" if i % 3 else "bldg2"])
        for k in range(1, int(h // 3.8)):
            L.box("far_band", x - w / 2 - 0.1, x + w / 2 + 0.1, y - w / 2 - 0.1, y + w / 2 + 0.1,
                  k * 3.8, k * 3.8 + 0.35, M["bldg2"])


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", default="pano", choices=["pano", "still", "plaza", "clip", "none"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--width", type=int, default=4096)
    ap.add_argument("--exposure", type=float, default=0.0)
    ap.add_argument("--yaw", type=float, default=INITIAL_YAW)
    ap.add_argument("--blend")
    ap.add_argument("--frames", type=int, default=105)
    ap.add_argument("--only", help="clip mode: comma-separated frame numbers, for tests")
    a = ap.parse_args(argv)
    build()
    scene = bpy.context.scene
    C.enable_gpu(scene)
    C.render_settings(scene, a.samples, exposure=a.exposure)
    scene.render.use_persistent_data = True
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=a.blend)
    if a.mode == "pano":
        cam = C.pano_camera("pano", PANO)
        C.render(scene, cam, a.out, a.width, a.width // 2)
    elif a.mode == "still":
        cam = C.persp_camera("still", PANO, a.yaw, 0, 75)
        C.render(scene, cam, a.out, a.width, round(a.width * 16 / 9))
    elif a.mode == "clip":
        # Step-inside clip: walk from under the canopy to the panorama viewpoint. The last
        # frame is exactly the walkthrough's opening view (PANO, INITIAL_YAW, 75 deg).
        cam = C.persp_camera("clip", PANO, INITIAL_YAW, 0, 75)
        start = (19.0, 0.0, 1.75)
        for i in [int(v) for v in a.only.split(",")] if a.only else range(a.frames):
            u = i / (a.frames - 1)
            e = u * u * u * (u * (u * 6 - 15) + 10)          # ease in and out
            cam.location = [s0 + (s1 - s0) * e for s0, s1 in zip(start, PANO)]
            cam.rotation_euler.x = math.radians(90 + 5.0 * (1 - e))
            C.render(scene, cam, os.path.join(a.out, f"f{i:04d}.png"), a.width, round(a.width * 16 / 9))


main()
