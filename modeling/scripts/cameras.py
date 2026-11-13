"""Camera presets. Look-at target = building mid-height (incl. mean lean offset)."""
import math
import bpy
from mathutils import Vector


def _look(cam, target):
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def _mk(name, loc, target, coll, ortho=None, lens=50, clip=(1, 2000)):
    cd = bpy.data.cameras.new(name)
    cd.clip_start, cd.clip_end = clip
    if ortho:
        cd.type = "ORTHO"
        cd.ortho_scale = ortho
    else:
        cd.lens = lens
    co = bpy.data.objects.new(name, cd)
    co.location = loc
    coll.objects.link(co)
    _look(co, target)
    return co


def build_cameras(M, coll):
    H = M.z_roof
    lean_mid = M.offset(0.5)
    tgt = (lean_mid.x, lean_mid.y, H * 0.5)
    R = 260.0
    cams = {}
    cams["front_elevation"] = _mk("CAM_front_elevation", (R, 0, H * 0.5), tgt, coll, ortho=170)       # from east
    cams["side_elevation"] = _mk("CAM_side_elevation", (0, R, H * 0.5), tgt, coll, ortho=170)         # from north
    cams["rear_perspective"] = _mk("CAM_rear_perspective", (-170, -40, 40), (lean_mid.x, lean_mid.y, H * 0.45), coll, lens=35)
    cams["three_quarter"] = _mk("CAM_three_quarter", (150, -130, 38), (lean_mid.x, lean_mid.y, H * 0.45), coll, lens=40)
    cams["birdseye"] = _mk("CAM_birdseye", (130, -150, 190), (0, 0, H * 0.25), coll, lens=35)
    cams["ground_approach"] = _mk("CAM_ground_approach", (70, -55, 2.0), (lean_mid.x, lean_mid.y, H * 0.55), coll, lens=22)
    cams["top_down"] = _mk("CAM_top_down", (0, 0, 400), (0, 0, 0), coll, ortho=140)
    cams["top_down"].rotation_euler = (0, 0, 0)
    return cams


def build_elevations(M, coll, cal):
    """Orthographic cameras matching the INI elevation drawing framing (px/m, ground row, centre column).
    Render at 1440x1027. Returns dict."""
    ppm = cal["elev_px_per_m"]
    zc = (cal["elev_ground_row"] - 1027 / 2.0) / ppm
    yc = 720 / ppm - cal["east_offset_ey_m"]        # east view: screen right = north
    xc = cal["north_offset_ny_m"] - 720 / ppm       # north view: screen right = west
    scale = 1440 / ppm
    R = 400.0
    cams = {}
    cams["elev_east"] = _mk("CAM_elev_east", (R, yc, zc), (0, yc, zc), coll, ortho=scale, clip=(1, 2000))
    cams["elev_west"] = _mk("CAM_elev_west", (-R, yc, zc), (0, yc, zc), coll, ortho=scale, clip=(1, 2000))
    cams["elev_north"] = _mk("CAM_elev_north", (xc, R, zc), (xc, 0, zc), coll, ortho=scale, clip=(1, 2000))
    cams["elev_south"] = _mk("CAM_elev_south", (xc, -R, zc), (xc, 0, zc), coll, ortho=scale, clip=(1, 2000))
    return cams
