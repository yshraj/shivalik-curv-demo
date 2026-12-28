"""Level-3 garden at the foot of the 107 m atrium (artist's interpretation).

Void size, centre, base level and height come from curv_params.json. Finishes,
planting, furniture and balcony detail are invented: no interior views are published.

usage: blender -b -noaudio -P atrium.py -- --mode pano|still --out PATH [--width W] [--samples N]
"""
import argparse, math, os, random, sys
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import common as C
import lib as L
import gen_geometry as G
import json

P = json.load(open(os.path.join(HERE, "..", "..", "params", "curv_params.json")))
M_ = G.Model(P)
AX, AY = M_.atr_wid, M_.atr_len          # 13.2 (E-W) x 16.6 (N-S)
CX = M_.atr_cx
Z0 = M_.z[G.pv(P["atrium"], "base_level")]
TOP = Z0 + G.pv(P["atrium"], "height_m")
FTF = M_.ftf
EYE = 1.6
PANO = (CX - 2.6, -4.2, Z0 + EYE)


def rrect(dx=0.0, r=2.2, n=8):
    """Rounded rectangle of the void, grown outward by dx."""
    hx, hy = AX / 2 + dx, AY / 2 + dx
    rr = r + dx
    pts = []
    for cx, cy, a0 in ((hx - rr, hy - rr, 0), (-hx + rr, hy - rr, 90), (-hx + rr, -hy + rr, 180), (hx - rr, -hy + rr, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((CX + cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return pts


def band(name, z0, z1, inner, outer, m):
    """Flat ring between two plan loops of equal length."""
    a, b = rrect(inner), rrect(outer)
    n = len(a)
    V = [(x, y, z) for z in (z0, z1) for loop in (a, b) for x, y in loop]
    F = []
    for i in range(n):
        j = (i + 1) % n
        F += [(i, j, n + j, n + i), (2 * n + i, 3 * n + i, 3 * n + j, 2 * n + j),
              (i, 2 * n + i, 2 * n + j, j), (n + i, n + j, 3 * n + j, 3 * n + i)]
    return L.obj(name, V, F, m)


def segments(loop):
    return [(loop[i], loop[(i + 1) % len(loop)]) for i in range(len(loop))]


def is_east(a, b):
    """Bays of the east / north-east side, which open to daylight."""
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    return mx - CX > AX / 2 - 0.9 and -3.5 < my < 7.5


def open_ring(name, z0, z1, dx, thick, m, skip_east=True):
    loop = rrect(dx)
    for a, b in segments(loop):
        if skip_east and is_east(a, b):
            continue
        L.ribbon(name, [a, b], z0, z1, thick, m)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(9)
    M = dict(
        deck=L.textured("deck", "wood_floor_deck", 2.2, rough=0.4, sat=0.62, val=0.95),
        stone=L.textured("stone", "marble_01", 2.6, rough=0.3, sat=0.55),
        dstone=L.textured("dstone", "granite_tile_04", 2.4, rough=0.25, sat=0.3, val=0.45),
        oak=L.textured("oak", "oak_veneer_01", 1.6, rough=0.45),
        white=L.mat("white", "#e8e6e0", 0.45),
        bronze=L.mat("bronze", "#6e5b44", 0.32, metal=1.0),
        dark=L.mat("dark", "#1d2024", 0.4),
        glass=L.glass("glass"),
        office=L.mat("office", "#66727e", 0.08, metal=0.7),
        lit=L.mat("lit", "#000000", 1.0, emit="#ffd2a0", strength=0.8),
        cove=L.mat("cove", "#000000", 1.0, emit="#ffcf9a", strength=7),
        soil=L.mat("soil", "#2a211a", 0.95),
        sofa=L.fabric("sofa", "#d8d2c6"),
        water=L.mat("water", "#1b2a2a", 0.02, metal=0.4),
        bldg=L.mat("bldg", "#7d8894", 0.15, metal=0.6),
    )
    leaves = L.leaf_materials()
    rnd = random.Random(21)

    # garden floor and the lobby of the level around it
    L.prism("floor", rrect(5.0), Z0 - 0.35, Z0, M["stone"])
    L.prism("deck", rrect(-2.4), Z0, Z0 + 0.012, M["deck"])

    levels = int((TOP - Z0) / FTF)
    for k in range(levels + 1):
        z = Z0 + k * FTF
        if k:
            band("slab", z - 0.38, z, 0.0, 3.4, M["white"])
            open_ring("cove", z - 0.4, z - 0.38, 0.12, 0.05, M["cove"], skip_east=False)
            open_ring("rail_glass", z, z + 1.05, 0.08, 0.015, M["glass"], skip_east=False)
            open_ring("rail_cap", z + 1.05, z + 1.09, 0.08, 0.06, M["bronze"], skip_east=False)
        if k == levels:
            break
        # set-back office glazing, some rooms lit
        for a, b in segments(rrect(2.1)):
            if is_east(a, b):
                L.ribbon("e_glass", [a, b], z, z + FTF - 0.38, 0.012, M["glass"])
                L.ribbon("e_mull", [a, ((a[0] * 3 + b[0]) / 4, (a[1] * 3 + b[1]) / 4)], z, z + FTF - 0.38, 0.07, M["bronze"])
                continue
            length = math.dist(a, b)
            if k == 0:
                # garden level: stone wall with a timber slat screen, not dark glazing
                L.ribbon("g_wall", [a, b], z, z + FTF - 0.38, 0.05, M["stone"])
                for i in range(int(length / 0.22)):
                    u, v = i * 0.22 / length, (i * 0.22 + 0.09) / length
                    L.ribbon("g_fin", [(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u),
                                       (a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v)],
                             z + 0.1, z + FTF - 0.6, 0.18, M["oak"])
                L.ribbon("g_cove", [a, b], z + 0.02, z + 0.08, 0.2, M["cove"])
                continue
            L.ribbon("o_wall", [a, b], z, z + FTF - 0.38, 0.05, M["office"])
            for i in range(int(length // 1.5)):
                u, v = (i + 0.08) * 1.5 / length, (i + 0.92) * 1.5 / length
                pa = (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
                pb = (a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v)
                roll = rnd.random()
                if roll < 0.3:
                    L.ribbon("o_lit", [pa, pb], z + 0.15, z + 2.7, 0.07, M["lit"])
                elif roll < 0.5:
                    L.ribbon("o_fin", [pa, ((pa[0] * 9 + pb[0]) / 10, (pa[1] * 9 + pb[1]) / 10)], z, z + FTF - 0.38, 0.16, M["oak"])
        # balcony planting on alternating sides
        if k:
            loop = rrect(0.5)
            for i in range(3):
                x, y = loop[(k * 11 + i * 13) % len(loop)]
                if not (x - CX > AX / 2 - 1.5):
                    L.box("trough", x - 0.45, x + 0.45, y - 0.45, y + 0.45, z, z + 0.35, M["dstone"])
                    L.vegetation("bal", x, y, 0.55, z + 0.3, 36, leaves, seed=k * 7 + i, size=(0.18, 0.34))

    # skylight grid closing the void
    for x in [CX - AX / 2 + i * 2.2 for i in range(7)]:
        L.box("sky_x", x - 0.06, x + 0.06, -AY / 2 - 0.5, AY / 2 + 0.5, TOP, TOP + 0.25, M["white"])
    for y in [-AY / 2 + i * 2.77 for i in range(7)]:
        L.box("sky_y", CX - AX / 2 - 0.5, CX + AX / 2 + 0.5, y - 0.05, y + 0.05, TOP, TOP + 0.2, M["white"])

    # garden: planters with trees, water strip, timber benches, seating
    for x, y, r, s in ((CX - 3.2, 3.4, 1.5, 1.35), (CX + 2.9, -2.6, 1.25, 1.1), (CX + 2.4, 5.6, 1.0, 0.9)):
        L.ribbon("bed", L.ellipse(x, y, r, r, 48), Z0, Z0 + 0.42, 0.3, M["stone"], closed=True)
        L.ribbon("bench", L.ellipse(x, y, r + 0.02, r + 0.02, 48), Z0 + 0.42, Z0 + 0.47, 0.42, M["oak"], closed=True)
        L.prism("soil", L.ellipse(x, y, r - 0.14, r - 0.14, 32), Z0, Z0 + 0.32, M["soil"])
        L.vegetation("under", x, y, r * 0.8, Z0 + 0.32, 60, leaves, seed=int(y * 10) & 255, size=(0.12, 0.26))
        L.asset("tree_small_02", x, y, Z0 + 0.28, yaw=rnd.uniform(0, 360), scale=s)
    L.box("pool_edge", CX - 5.0, CX - 0.6, -7.0, -5.9, Z0, Z0 + 0.3, M["dstone"])
    L.box("pool_water", CX - 4.85, CX - 0.75, -6.85, -6.05, Z0 + 0.3, Z0 + 0.305, M["water"])
    L.asset("coffee_table_round_01", CX - 3.6, -1.2, Z0 + 0.012)
    L.asset("mid_century_lounge_chair", CX - 4.6, -0.2, Z0 + 0.012, yaw=50)
    L.asset("mid_century_lounge_chair", CX - 4.4, -2.5, Z0 + 0.012, yaw=130)
    L.sofa("sofa_a", CX + 0.4, 6.9, 0, 2.6, M["sofa"], M["bronze"], 3)
    s = L.sofa("sofa_w", CX - 7.3, 1.2, 90, 2.8, M["sofa"], M["bronze"], 3)
    s.location.z = Z0
    L.asset("modern_coffee_table_01", CX - 6.0, 1.2, Z0, yaw=90)
    L.asset("potted_plant_01", CX - 7.4, 3.6, Z0, scale=1.8)
    L.asset("potted_plant_01", CX - 7.4, -1.4, Z0, yaw=140, scale=1.5)
    L.asset("potted_plant_02", CX - 2.0, -8.6, Z0, scale=2.2)
    L.asset("potted_plant_02", CX - 4.2, -8.6, Z0, yaw=80, scale=1.8)
    for x, y in ((CX - 5.6, -7.2), (CX - 5.6, 7.2), (CX + 5.4, -7.0)):
        L.cyl("pot", x, y, Z0, Z0 + 0.6, 0.45, M["dstone"])
        L.vegetation("potv", x, y, 0.4, Z0 + 0.58, 40, leaves, seed=int(x * 9 + y) & 511, size=(0.16, 0.34))

    # distant context seen through the east opening
    for i in range(60):
        a = rnd.uniform(math.radians(20), math.radians(160))
        d = rnd.uniform(120, 420)
        x, y = d * math.sin(a), d * math.cos(a)
        w, h = rnd.uniform(14, 30), rnd.uniform(8, 48)
        L.box("far", x - w / 2, x + w / 2, y - w / 2, y + w / 2, -1, h, M["bldg"])
    L.box("ground", -700, 700, -700, 700, -2, -1, M["dstone"])

    L.hdri("kloppenheim_06_puresky", strength=1.5, rot=0.0)
    L.sun(70, 52, 4.0, "#ffe2bd")
    L.area("sky_fill", (CX, 0, TOP - 1.0), 9000, "#dbe8ff", AX - 1, AY - 1)
    for z, e in ((Z0 + 34, 2200), (Z0 + 68, 2600)):
        L.area("mid_fill", (CX, 0, z), e, "#e6eeff", AX - 4, AY - 4)
    # warm downlights under the first balcony, plus a soft fill over the garden
    for x, y in rrect(1.1, n=1):
        L.area("g_down", (x, y, Z0 + FTF - 0.5), 70, "#ffd9b0", 1.2, 1.2)
    L.area("garden_fill", (CX, 0, Z0 + 10.0), 650, "#fff0dc", 9.0, 12.0)
    L.area("east_day", (CX + AX / 2 + 1.6, 2.0, Z0 + 9), 700, "#dfeaff", 9.0, 14.0, rot=(0, 90, 0))


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", default="pano", choices=["pano", "still"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--width", type=int, default=4096)
    ap.add_argument("--exposure", type=float, default=0.35)
    ap.add_argument("--yaw", type=float, default=25)
    ap.add_argument("--pitch", type=float, default=58)
    ap.add_argument("--vfov", type=float, default=80)
    a = ap.parse_args(argv)
    build()
    scene = bpy.context.scene
    C.enable_gpu(scene)
    C.render_settings(scene, a.samples, exposure=a.exposure)
    if a.mode == "pano":
        C.render(scene, C.pano_camera("pano", PANO), a.out, a.width, a.width // 2)
    else:
        cam = C.persp_camera("still", (PANO[0], PANO[1] - 1.0, PANO[2]), a.yaw, a.pitch, a.vfov)
        C.render(scene, cam, a.out, a.width, round(a.width * 1612 / 1290))


main()
