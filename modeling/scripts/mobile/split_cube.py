"""Equirectangular PNG -> six cube faces (front=N, right=E, back=S, left=W, up, down).

Each face is what a viewer inside the cube sees looking that way. The up face has
its top edge to the south, the down face its top edge to the north (i.e. tilting
from a north-facing view).

usage: python3 split_cube.py equirect.png out_dir size [size ...]
"""
import os, sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
# (forward, right, up) in Blender axes: +X east, +Y north, +Z up
FACES = {
    "front": ((0, 1, 0), (1, 0, 0), (0, 0, 1)),
    "right": ((1, 0, 0), (0, -1, 0), (0, 0, 1)),
    "back": ((0, -1, 0), (-1, 0, 0), (0, 0, 1)),
    "left": ((-1, 0, 0), (0, 1, 0), (0, 0, 1)),
    "up": ((0, 0, 1), (1, 0, 0), (0, -1, 0)),
    "down": ((0, 0, -1), (1, 0, 0), (0, 1, 0)),
}


def face(src, name, n):
    h, w = src.shape[:2]
    f, r, u = (np.array(v, np.float32) for v in FACES[name])
    t = (np.arange(n, dtype=np.float32) + 0.5) / n * 2 - 1
    a, b = np.meshgrid(t, -t)
    d = f[None, None] + a[..., None] * r + b[..., None] * u
    yaw = np.arctan2(d[..., 0], d[..., 1])
    pitch = np.arctan2(d[..., 2], np.hypot(d[..., 0], d[..., 1]))
    x = (yaw / (2 * np.pi) + 0.5) * w - 0.5
    y = (0.5 - pitch / np.pi) * h - 0.5
    x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    xa, xb = x0 % w, (x0 + 1) % w
    ya, yb = np.clip(y0, 0, h - 1), np.clip(y0 + 1, 0, h - 1)
    top = src[ya, xa] * (1 - fx) + src[ya, xb] * fx
    bot = src[yb, xa] * (1 - fx) + src[yb, xb] * fx
    return Image.fromarray(np.clip(top * (1 - fy) + bot * fy + 0.5, 0, 255).astype(np.uint8))


def split(equirect, out, sizes):
    src = np.asarray(Image.open(equirect).convert("RGB"), np.float32)
    master = max(sizes)
    faces = {k: face(src, k, master) for k in FACES}
    for n in sizes:
        d = os.path.join(out, str(n))
        os.makedirs(d, exist_ok=True)
        for k, im in faces.items():
            (im if n == master else im.resize((n, n), Image.LANCZOS)).save(os.path.join(d, k + ".png"))
    return faces


if __name__ == "__main__":
    split(sys.argv[1], sys.argv[2], [int(s) for s in sys.argv[3:]] or [1536])
