"""Fit 'circular segment' plate model (west arc fixed circle about pivot, chord rotates) to ELEV silhouettes."""
import json, math, sys
import numpy as np
exec(open("modeling/scripts/fit_silhouette.py").read().split("def outline")[0])
from scipy.optimize import least_squares


def seg_outline(R, d, s, n=240):
    pt = math.acos(max(-1, min(1, d / R)))
    a = np.linspace(pt, 2 * math.pi - pt, n)          # west arc: N tip -> west -> S tip (CCW)
    W = np.stack([R * np.cos(a), R * np.sin(a)], 1)
    ys = np.linspace(-R * math.sin(pt), R * math.sin(pt), 80)[1:-1]
    hh = R * math.sin(pt)
    E = np.stack([d + s * (1 - (ys / hh) ** 2), ys], 1)  # S->N shallow arc, sagitta s
    return W, E


def seg_ext(p, t):
    th0, th1, pw, lx, ly, R, d, s, = p[:8]
    th = math.radians(th0 + (th1 - th0) * t ** pw)
    W, E = seg_outline(R, d, s)
    O = np.vstack([W, E])
    c, sn = math.cos(th), math.sin(th)
    X = O[:, 0] * c - O[:, 1] * sn + lx * t
    Y = O[:, 0] * sn + O[:, 1] * c + ly * t
    return X.min(), X.max(), Y.min(), Y.max()


def make_res(pivx):
    def r(q):
        p = q[:8]
        ey, ny = q[8], q[9]
        out = []
        for y, xl, xr in east:
            t = (GY - y) / (GY - TOP)
            _, _, a, b = seg_ext(p, t)
            a, b = a, b
            out += [(a - (xl / PPM - ey)) / 0.3, (b - (xr / PPM - ey)) / 0.3]
        for y, x in north_left.items():
            t = (GY - y) / (GY - TOP)
            xmin, xmax, _, _ = seg_ext(p, t)
            out += [((-xmax) - (x / PPM - ny)) / 0.8, ((-xmin) - (NORTH_RIGHT / PPM - ny)) / 0.8]
        return np.array(out)
    return r


best = None
for th0 in (-20, 20):
    for R in (30, 35, 38):
        q0 = [th0, -th0, 1.0, 0, -6, R, 4, 8, 0, 0]
        lb = [-60, -60, .5, -25, -25, 24, -15, 0, -300, -300]
        ub = [60, 60, 2, 25, 25, 45, 20, 25, 400, 400]
        r = least_squares(make_res(0), q0, bounds=(lb, ub))
        if best is None or r.cost < best.cost:
            best = r
x = best.x
print(json.dumps(dict(theta_base=x[0], theta_top=x[1], exp=x[2], lean_x=x[3], lean_y=x[4], R=x[5], d=x[6], sagitta=x[7], ey=x[8], ny=x[9], rms=float(np.sqrt((best.fun**2).mean())), cost=float(best.cost)), indent=1))
