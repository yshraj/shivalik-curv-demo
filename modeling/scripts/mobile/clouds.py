"""Two soft transparent cloud banks for the opening animation (procedural, no third-party art).

usage: python3 clouds.py out_dir
"""
import os, sys
import numpy as np
from PIL import Image


def noise(w, h, cell, rng):
    g = rng.random((h // cell + 3, w // cell + 3)).astype(np.float32)
    im = Image.fromarray(g, "F").resize((g.shape[1] * cell, g.shape[0] * cell), Image.BICUBIC)
    return np.asarray(im)[cell:cell + h, cell:cell + w]


def fbm(w, h, rng, base=320):
    out, amp, tot, cell = np.zeros((h, w), np.float32), 1.0, 0.0, base
    while cell >= 5:
        out += noise(w, h, cell, rng) * amp
        tot += amp
        amp *= 0.56
        cell //= 2
    return out / tot


def bank(w, h, seed, density, lit, shade):
    rng = np.random.default_rng(seed)
    n = fbm(w, h, rng)
    warp = fbm(w, h, rng, 160)
    yy = np.linspace(0, 1, h)[:, None]
    # a soft horizontal mass, ragged above and below, faded to nothing at every edge
    mass = np.exp(-(((yy - 0.55 + (warp - 0.5) * 0.5) / 0.2) ** 2))
    a = np.clip((n - 0.5) * 2.6 + mass * 1.15 - (1 - density), 0, 1)
    a = a * a * (3 - 2 * a)
    edge = np.clip(np.minimum(yy, 1 - yy) / 0.14, 0, 1)
    a = a * edge * np.clip(np.minimum(np.arange(w), w - 1 - np.arange(w)) / (w * 0.06), 0, 1)[None, :]
    # light from above: compare density a little higher up
    up = np.roll(n, 22, axis=0)
    t = np.clip(0.55 + (n - up) * 4.0 - (yy - 0.55) * 1.1, 0, 1)[..., None]
    rgb = np.array(shade, np.float32) * (1 - t) + np.array(lit, np.float32) * t
    return Image.fromarray(np.dstack([rgb, a * 255]).astype(np.uint8), "RGBA")


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    bank(1600, 900, 4, 0.62, (255, 236, 214), (170, 164, 178)).resize((960, 540), Image.LANCZOS).save(os.path.join(out, "cloud-back.webp"), quality=60, alpha_quality=60, method=6)
    bank(1600, 900, 12, 0.78, (255, 244, 230), (188, 182, 192)).resize((960, 540), Image.LANCZOS).save(os.path.join(out, "cloud-front.webp"), quality=60, alpha_quality=60, method=6)


if __name__ == "__main__":
    main()
