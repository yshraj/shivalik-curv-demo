"""Office floor and rooftop terrace built into the v3 tower (artist's interpretation).

Plate outlines, levels, lean and twist come from curv_params.json through gen_geometry.
Layouts, finishes and furniture are invented: no interior views are published.

usage: blender -b -noaudio -P interiors.py -- --scene office|roof --mode pano|still --out PATH
"""
import argparse, json, math, os, random, sys
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import common as C
import lib as L
import exterior as X
import gen_geometry as G

P = json.load(open(os.path.join(HERE, "..", "..", "params", "curv_params.json")))
MODEL = G.Model(P)
LEVEL = 18
ZO = MODEL.z[LEVEL]
ZR = MODEL.z_roof
CEIL = ZO + MODEL.ftf - MODEL.slab_t - 0.05
EYE = 1.6
TOFF = MODEL.offset(MODEL.t(LEVEL))
ROFF = MODEL.offset(1.0)

OFFICE_PANO = (TOFF.x - 14.0, TOFF.y - 3.0, ZO + EYE)
ROOF_PANO = (ROFF.x - 12.0, ROFF.y - 2.0, ZR + EYE)


def common_materials():
    return dict(
        wood=L.textured("iw_wood", "oak_veneer_01", 1.8, rough=0.32, sat=0.75, val=1.25),
        terrazzo=L.textured("iw_terr", "terrazzo_tiles", 2.4, rough=0.25, sat=0.4, val=1.1),
        deck=L.textured("iw_deck", "wood_floor_deck", 2.2, rough=0.5, sat=0.72, val=0.8, tint="#fff0dc"),
        oak=L.textured("iw_oak", "oak_veneer_01", 1.6, rough=0.4),
        walnut=L.textured("iw_walnut", "walnut_veneer", 1.8, rough=0.38),
        stone=L.textured("iw_stone", "marble_01", 2.4, rough=0.25, sat=0.55),
        dstone=L.textured("iw_dstone", "granite_tile_04", 2.2, rough=0.25, sat=0.3, val=0.45),
        white=L.mat("iw_white", "#e9e8e3", 0.55),
        ceil=L.mat("iw_ceil", "#eeebe4", 0.85),
        bronze=L.mat("iw_bronze", "#6e5b44", 0.32, metal=1.0),
        dark=L.mat("iw_dark", "#18191c", 0.4),
        screen=L.mat("iw_screen", "#05070a", 0.15, emit="#7fa4c4", strength=0.5),
        felt=L.fabric("iw_felt", "#3c5531"),
        sofa=L.fabric("iw_sofa", "#d8d2c6"),
        chair=L.fabric("iw_chair", "#3a3c40"),
        rug=L.fabric("iw_rug", "#9d968b", scale=90, bump=0.8),
        glass=L.glass("iw_glass"),
        cove=L.mat("iw_cove", "#000000", 1.0, emit="#ffdcb0", strength=7),
        soil=L.mat("iw_soil", "#2a211a", 0.95),
    )


def chair(x, y, z, yaw, M):
    """Simple task chair, facing local +Y."""
    root = bpy.data.objects.new("chair", None)
    bpy.context.scene.collection.objects.link(root)
    parts = [L.box("c_seat", -0.24, 0.24, -0.23, 0.23, 0.44, 0.52, M["chair"], 0.03),
             L.box("c_back", -0.22, 0.22, -0.28, -0.21, 0.58, 1.02, M["chair"], 0.03),
             L.box("c_spine", -0.03, 0.03, -0.29, -0.25, 0.45, 0.65, M["dark"]),
             L.cyl("c_stem", 0, 0, 0.08, 0.45, 0.03, M["dark"], 10),
             L.box("c_base1", -0.3, 0.3, -0.03, 0.03, 0.04, 0.08, M["dark"]),
             L.box("c_base2", -0.03, 0.03, -0.3, 0.3, 0.04, 0.08, M["dark"])]
    for p in parts:
        p.parent = root
    root.location = (x, y, z)
    root.rotation_euler.z = math.radians(yaw)


def bench(x, y, z, M, rnd):
    """Four desks back to back with screens and chairs."""
    for dx in (-0.8, 0.8):
        for s in (-1, 1):
            cx, cy = x + dx, y + s * 0.42
            L.box("desk", cx - 0.78, cx + 0.78, cy - 0.4, cy + 0.4, z + 0.72, z + 0.75, M["oak"], 0.006)
            L.box("mon", cx - 0.28, cx + 0.28, y + s * 0.14 - 0.012, y + s * 0.14 + 0.012, z + 0.86, z + 1.19, M["screen"], 0.004)
            L.box("mon_stem", cx - 0.03, cx + 0.03, y + s * 0.14 - 0.02, y + s * 0.14 + 0.02, z + 0.75, z + 0.87, M["dark"])
            L.box("kbd", cx - 0.2, cx + 0.2, y + s * 0.5 - 0.07, y + s * 0.5 + 0.07, z + 0.75, z + 0.765, M["dark"])
            chair(cx + rnd.uniform(-0.12, 0.12), y + s * (1.05 + rnd.uniform(-0.05, 0.15)), z,
                  (180 if s > 0 else 0) + rnd.uniform(-20, 20), M)
    for dx in (-1.6, 0, 1.6):
        L.box("leg", x + dx - 0.02, x + dx + 0.02, y - 0.75, y + 0.75, z, z + 0.72, M["dark"])
    L.box("divider", x - 1.55, x + 1.55, y - 0.015, y + 0.015, z + 0.75, z + 1.12, M["felt"], 0.01)


def inside(poly, x, y, margin):
    if not G.Model._inside((x, y), poly):
        return False
    return G.Model._dist_in((x, y), poly) > margin


def office():
    M = common_materials()
    leaves = L.leaf_materials()
    rnd = random.Random(31)
    z = ZO
    outline = MODEL.outline_at(MODEL.t(LEVEL))
    # swap the reflective facade at this level for clear glazing so the city is visible
    for name in (f"CURV_Glass_{LEVEL:03d}",):
        o = bpy.data.objects.get(name)
        if o:
            o.data.materials.clear()
            o.data.materials.append(M["glass"])
    atr = bpy.data.objects.get("CURV_Atrium_Shaft")
    if atr:
        bpy.data.objects.remove(atr)

    west = [(x, y) for x, y in outline if x < TOFF.x - 6 and abs(y - TOFF.y) < 24]
    zone = [(x, y) for x, y in outline]
    # floor and ceiling finishes across the west bay
    floor_poly = sorted(west, key=lambda p: -p[1])
    floor_poly += [(TOFF.x - 7.9, floor_poly[-1][1]), (TOFF.x - 7.9, floor_poly[0][1])]
    L.prism("o_floor", floor_poly, z, z + 0.015, M["wood"])
    L.prism("o_ceil", floor_poly, CEIL, CEIL + 0.02, M["ceil"])
    for x in [TOFF.x - 10.5 - i * 2.8 for i in range(6)]:
        for y in (TOFF.y - 9, TOFF.y - 3, TOFF.y + 3, TOFF.y + 9):
            if inside(zone, x, y, 1.4):
                L.box("lin", x - 0.04, x + 0.04, y - 1.6, y + 1.6, CEIL - 0.035, CEIL - 0.005, M["cove"])
    # perimeter mullions
    n = len(outline)
    for i in range(0, n, 2):
        x, y = outline[i]
        if x < TOFF.x - 5:
            L.box("mull", x * 0.995 - 0.035, x * 0.995 + 0.035, y - 0.035, y + 0.035, z, CEIL, M["bronze"])

    # core-side wall with a timber screen and a planted shelf
    y = TOFF.y - 13.0
    while y < TOFF.y + 13:
        L.box("fin", TOFF.x - 8.0, TOFF.x - 7.8, y, y + 0.07, z, CEIL, M["oak"], 0.008, 1)
        y += 0.19

    # workstations to the north of the viewpoint, along the glazing
    px, py = OFFICE_PANO[0], OFFICE_PANO[1]
    for bx, by in ((-4.6, 5.4), (-0.4, 5.4), (-4.6, 9.4), (-0.4, 9.4), (-9.0, 4.2), (-9.0, -0.4)):
        if all(inside(zone, px + bx + sx, py + by + sy, 0.5) for sx in (-1.6, 1.6) for sy in (-1.3, 1.3)):
            bench(px + bx, py + by, z, M, rnd)

    # glass meeting room to the south
    x0, x1, y0, y1 = px - 5.0, px + 3.6, py - 9.6, py - 4.6
    while not inside(zone, x0, y0, 0.4):
        x0 += 0.5
    for a, b in (((x0, y1), (px - 1.2, y1)), ((px - 0.1, y1), (x1, y1)), ((x0, y0), (x0, y1)), ((x1, y0), (x1, y1))):
        L.ribbon("m_glass", [a, b], z + 0.05, CEIL - 0.05, 0.012, M["glass"])
        L.ribbon("m_head", [a, b], CEIL - 0.08, CEIL, 0.06, M["dark"])
        L.ribbon("m_sill", [a, b], z, z + 0.05, 0.06, M["dark"])
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    L.prism("m_rug", L.ellipse(mx, my, 3.0, 2.0, 48), z + 0.015, z + 0.022, M["rug"])
    L.prism("m_table", L.ellipse(mx, my, 1.9, 0.75, 48), z + 0.72, z + 0.76, M["walnut"])
    for dx in (-0.9, 0.9):
        L.cyl("m_leg", mx + dx, my, z, z + 0.72, 0.09, M["bronze"])
    for dx in (-1.2, -0.4, 0.4, 1.2):
        chair(mx + dx, my + 1.05, z + 0.015, 180 + rnd.uniform(-12, 12), M)
        chair(mx + dx, my - 1.05, z + 0.015, rnd.uniform(-12, 12), M)
    L.box("m_tv", mx - 0.9, mx + 0.9, y0 + 0.05, y0 + 0.09, z + 0.95, z + 1.95, M["screen"])
    for dx in (-0.6, 0.6):
        L.cyl("pendant", mx + dx, my, CEIL - 0.75, CEIL - 0.62, 0.22, M["cove"], 24)
        L.cyl("pend_rod", mx + dx, my, CEIL - 0.62, CEIL, 0.008, M["dark"], 8)

    # lounge beside the glazing
    L.prism("l_rug", L.ellipse(px - 3.6, py + 0.6, 2.1, 1.7, 48), z + 0.015, z + 0.022, M["rug"])
    s = L.sofa("o_sofa", px - 4.8, py + 0.6, 90, 2.4, M["sofa"], M["bronze"], 3)
    s.location.z = z
    L.asset("modern_coffee_table_01", px - 3.3, py + 0.6, z + 0.022, yaw=90)
    L.asset("modern_arm_chair_01", px - 2.0, py + 1.3, z + 0.022, yaw=250)
    L.asset("modern_arm_chair_01", px - 2.1, py - 0.3, z + 0.022, yaw=292)
    for dx, dy, sc in ((3.6, 2.6, 2.0), (-6.4, -2.6, 2.2), (2.8, -3.6, 1.7), (-2.4, 3.2, 1.5)):
        if inside(zone, px + dx, py + dy, 0.6):
            L.asset("potted_plant_01" if sc > 1.8 else "potted_plant_02", px + dx, py + dy, z, yaw=rnd.uniform(0, 360), scale=sc)
    # reception bar near the core
    L.box("bar", px + 4.4, px + 5.0, py - 1.4, py + 2.2, z, z + 1.05, M["walnut"], 0.02)
    L.box("bar_top", px + 4.3, px + 5.1, py - 1.5, py + 2.3, z + 1.05, z + 1.09, M["stone"], 0.008)

    L.area("o_fill", (px - 4, py + 2, CEIL - 0.1), 700, "#fff6ec", 9, 16)
    L.area("o_fill2", (px, py - 7, CEIL - 0.1), 220, "#ffe8d0", 6, 4)
    L.area("o_fill3", (px + 3, py + 8, CEIL - 0.1), 220, "#ffe8d0", 5, 8)
    L.area("o_window", (px - 9.0, py, z + 1.9), 420, "#e4eeff", 2.6, 18.0, rot=(0, -90, 0))
    return OFFICE_PANO


def roof():
    M = common_materials()
    leaves = L.leaf_materials()
    rnd = random.Random(41)
    z = ZR
    outline = MODEL.outline_at(1.0)
    inner = MODEL.outline_inset(1.0, 0.35)
    for name in ("CURV_Roof_PlantScreen",):
        o = bpy.data.objects.get(name)
        if o:
            bpy.data.objects.remove(o)
    L.prism("r_deck", inner, z, z + 0.04, M["deck"])
    L.prism("r_path", L.ellipse(ROOF_PANO[0], ROOF_PANO[1], 3.4, 3.4, 64), z + 0.04, z + 0.046, M["terrazzo"])
    px, py = ROOF_PANO[0], ROOF_PANO[1]
    zd = z + 0.045
    ok = lambda x, y, m=0.9: inside(outline, x, y, m)

    # dining tables along the west edge
    for dx, dy in ((-5.6, -5.0), (-6.8, -0.4), (-6.2, 4.4), (-4.4, 9.0), (-3.6, -9.6)):
        if ok(px + dx, py + dy, 1.6):
            L.asset("outdoor_table_chair_set_01", px + dx, py + dy, zd, yaw=rnd.uniform(0, 360))
    # timber pergola with a bar
    x0, x1, y0, y1 = px + 3.2, px + 9.4, py - 5.0, py + 5.0
    for x in (x0, x1):
        for y in (y0, y1):
            L.box("p_post", x - 0.07, x + 0.07, y - 0.07, y + 0.07, z, z + 3.2, M["bronze"])
        L.box("p_beam", x - 0.09, x + 0.09, y0 - 0.3, y1 + 0.3, z + 3.2, z + 3.42, M["walnut"], 0.01)
    y = y0
    while y <= y1:
        L.box("p_slat", x0 - 0.5, x1 + 0.5, y - 0.04, y + 0.04, z + 3.42, z + 3.52, M["oak"], 0.006, 1)
        y += 0.45
    L.box("bar", x1 - 1.4, x1 - 0.7, y0 + 0.8, y1 - 0.8, z, z + 1.1, M["walnut"], 0.02)
    L.box("bar_top", x1 - 1.5, x1 - 0.6, y0 + 0.7, y1 - 0.7, z + 1.1, z + 1.15, M["stone"], 0.008)
    L.box("bar_glow", x1 - 1.43, x1 - 1.4, y0 + 0.9, y1 - 0.9, z + 0.08, z + 0.12, M["cove"])
    for i in range(6):
        y = y0 + 1.4 + i * 1.3
        L.cyl("stool_seat", x1 - 2.0, y, z + 0.72, z + 0.78, 0.19, M["chair"], 20)
        L.cyl("stool_leg", x1 - 2.0, y, z, z + 0.72, 0.025, M["dark"], 8)
        L.cyl("pendant", x1 - 1.05, y, z + 2.45, z + 2.62, 0.13, M["cove"], 16)
        L.cyl("pendant_rod", x1 - 1.05, y, z + 2.62, z + 3.44, 0.008, M["dark"], 8)
    # lounge to the south
    s = L.sofa("r_sofa", px + 0.6, py - 7.4, 180, 2.6, M["sofa"], M["bronze"], 3)
    s.location.z = z
    L.asset("coffee_table_round_01", px + 0.6, py - 5.9, zd)
    L.asset("mid_century_lounge_chair", px - 1.2, py - 5.6, zd, yaw=60)
    L.asset("mid_century_lounge_chair", px + 2.4, py - 5.6, zd, yaw=-60)
    # glass parapet with a bronze cap along the roof edge
    edge = MODEL.outline_inset(1.0, 0.12)
    for i in range(len(edge)):
        a, b = edge[i], edge[(i + 1) % len(edge)]
        L.ribbon("r_glass", [a, b], z, z + 1.25, 0.02, M["glass"])
        L.ribbon("r_cap", [a, b], z + 1.25, z + 1.3, 0.08, M["bronze"])
    # second lounge to the north and long planters that frame the seating
    s = L.sofa("r_sofa2", px - 0.4, py + 8.6, 0, 2.6, M["sofa"], M["bronze"], 3)
    s.location.z = z
    L.asset("modern_coffee_table_01", px - 0.4, py + 7.1, zd)
    L.asset("modern_arm_chair_01", px - 2.2, py + 6.8, zd, yaw=70)
    L.asset("modern_arm_chair_01", px + 1.4, py + 6.8, zd, yaw=-70)
    for bx, by, lx, ly in ((-3.4, -3.2, 0.45, 2.4), (-3.4, 2.8, 0.45, 2.4)):
        L.box("r_long", px + bx - lx, px + bx + lx, py + by - ly / 2, py + by + ly / 2, z, z + 0.5, M["dstone"], 0.02)
        for k in range(3):
            L.vegetation("r_longveg", px + bx, py + by - 0.8 + k * 0.8, 0.45, z + 0.46, 50, leaves,
                         seed=int(by * 10 + k) & 255, size=(0.14, 0.3))
    # planting troughs round the perimeter
    n = len(inner)
    for i in range(0, n, 3):
        x, y = MODEL.outline_inset(1.0, 1.0)[i]
        L.box("trough", x - 0.6, x + 0.6, y - 0.6, y + 0.6, z, z + 0.5, M["dstone"], 0.02)
        L.vegetation("r_veg", x, y, 0.7, z + 0.45, 46, leaves, seed=i + 3, size=(0.16, 0.34))
    for dx, dy in ((2.0, 6.4), (-1.6, -2.8), (2.2, -2.4), (-4.6, 6.0)):
        L.cyl("r_pot", px + dx, py + dy, z, z + 0.55, 0.5, M["dstone"])
        L.asset("tree_small_02", px + dx, py + dy, z + 0.45, yaw=rnd.uniform(0, 360), scale=0.75)
    return ROOF_PANO


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--scene", required=True, choices=["office", "roof"])
    ap.add_argument("--mode", default="pano", choices=["pano", "still"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--width", type=int, default=4096)
    ap.add_argument("--exposure", type=float, default=None)
    ap.add_argument("--yaw", type=float, default=270)
    ap.add_argument("--pitch", type=float, default=0)
    ap.add_argument("--vfov", type=float, default=66)
    a = ap.parse_args(argv)
    X.load_tower()
    random.seed(5)
    X.context()
    # office looks west into the evening sun; the roof gets a slightly higher sun
    X.light(248, 14 if a.scene == "office" else 20, 0.0)
    pos = office() if a.scene == "office" else roof()
    scene = bpy.context.scene
    C.enable_gpu(scene)
    exposure = a.exposure if a.exposure is not None else (0.15 if a.scene == "office" else -0.1)
    C.render_settings(scene, a.samples, exposure=exposure)
    if a.mode == "pano":
        C.render(scene, C.pano_camera("pano", pos), a.out, a.width, a.width // 2)
    else:
        cam = C.persp_camera("still", pos, a.yaw, a.pitch, a.vfov)
        C.render(scene, cam, a.out, a.width, round(a.width * 1612 / 1290))


main()
