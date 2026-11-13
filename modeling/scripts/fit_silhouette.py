"""Fit rotation/lean/outline params to ELEV east+north silhouettes (INI drawing 006). Analysis tool, not part of build.
Run with a python that has numpy+scipy+PIL. Outputs JSON to stdout."""
import json, math, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.optimize import least_squares

IMG = "research/references/02_twisted_geometry/curv_elevations_drawing_006.jpg"
GY, TOP, PPM = 882.0, 128.0, 6.35
im = np.array(Image.open(IMG).convert("L"))
o = ndi.binary_closing(ndi.binary_opening(im < 215, structure=np.ones((7, 1))), structure=np.ones((1, 5)))
east = []
for y in range(150, 805, 12):
    xs = np.nonzero(o[y, 60:650])[0]
    east.append((y, 60 + xs.min(), 60 + xs.max()))
east = np.array(east, float)
north_left = {145: 979, 170: 981, 195: 983, 245: 993, 270: 998, 320: 999, 345: 999, 370: 999, 395: 1000, 420: 1004, 445: 1003,
              470: 1003, 495: 998, 520: 1000, 545: 1003, 570: 997, 645: 999, 670: 997, 695: 995, 745: 992, 770: 989, 795: 985, 820: 982}
NORTH_RIGHT = 1255.0


def outline(aw, ae, L, n=200):
    a = np.linspace(-math.pi / 2, 3 * math.pi / 2, n, endpoint=False)
    r = np.where(np.cos(a) < 0, aw, ae)
    return np.stack([r * np.cos(a), L / 2 * np.sin(a)], 1)


def extents(p, t):
    th0, th1, pw, lx, ly, aw, ae, L = p
    th = math.radians(th0 + (th1 - th0) * t ** pw)
    O = outline(aw, ae, L)
    c, s = math.cos(th), math.sin(th)
    X = O[:, 0] * c - O[:, 1] * s + lx * t
    Y = O[:, 0] * s + O[:, 1] * c + ly * t
    return X.min(), X.max(), Y.min(), Y.max()


def resid(p, offs):
    ey, ny = offs
    r = []
    for y, xl, xr in east:
        t = (GY - y) / (GY - TOP)
        _, _, ymin, ymax = extents(p, t)
        r += [(ymin - (xl / PPM - ey)) / 0.3, (ymax - (xr / PPM - ey)) / 0.3]
    for y, x in north_left.items():
        t = (GY - y) / (GY - TOP)
        xmin, xmax, _, _ = extents(p, t)
        # north view from north: screen right = west (-x). screen x = -world x
        r += [((-xmax) - (x / PPM - ny)) / 0.8, ((-xmin) - (NORTH_RIGHT / PPM - ny)) / 0.8]
    return np.array(r)


def fun(q):
    return resid(q[:8], (q[8], q[9]))


best = None
for sg in (1, -1):
    for th0 in (-30, -19, 0, 19):
        q0 = [th0, th0 + sg * 38, 1.0, 0, -5, 24, 12, 66, 0, 0]
        lb = [-60, -60, 0.4, -25, -25, 18, 6, 56, -200, -200]
        ub = [60, 60, 2.5, 25, 25, 30, 18, 76, 400, 400]
        try:
            r = least_squares(fun, q0, bounds=(lb, ub))
        except Exception as e:  # noqa
            continue
        if best is None or r.cost < best.cost:
            best = r
x = best.x
res = fun(x)
out = dict(theta_base_deg=x[0], theta_top_deg=x[1], rot_exponent=x[2], lean_x_total=x[3], lean_y_total=x[4], west_semi=x[5], east_semi=x[6], length=x[7],
           rms_sigma_units=float(np.sqrt((res ** 2).mean())), cost=float(best.cost))
print(json.dumps(out, indent=1))

if "--compare" in sys.argv:
    for name, th0, th1 in (("plan_sign(-20..+20)", -20, 20), ("fit_sign(+20..-20)", 20, -20)):
        def f2(q, th0=th0, th1=th1):
            p = [th0, th1, q[0], q[1], q[2], q[3], q[4], q[5]]
            return resid(p, (q[6], q[7]))
        r = least_squares(f2, [1, 0, -5, 26, 12, 70, 0, 0], bounds=([.4, -25, -25, 18, 6, 56, -200, -200], [2.5, 25, 25, 30, 18, 76, 400, 400]))
        print(name, "cost", round(r.cost, 1), "rms", round(float(np.sqrt((r.fun ** 2).mean())), 2), "exp,lx,ly,aw,ae,L", [round(v, 2) for v in r.x[:6]])
