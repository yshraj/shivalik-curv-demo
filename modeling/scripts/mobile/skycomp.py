"""Put a golden-hour sky behind an exterior render that has a transparent background.

usage: python3 skycomp.py in_rgba.png out.png horizon
horizon: image height fraction of the true horizon (0 top, 1 bottom; may exceed 1).
"""
import os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from clouds import fbm

# distance above the horizon (in image heights) -> sRGB
STOPS = [(0.0, (240, 196, 152)), (0.10, (232, 198, 170)), (0.28, (186, 180, 188)),
         (0.55, (128, 148, 178)), (1.0, (84, 108, 148)), (2.0, (62, 84, 122))]


def sky(w, h, horizon, seed=8):
    up = horizon - np.linspace(0, 1, h)
    xs, cols = zip(*STOPS)
    base = np.stack([np.interp(up, xs, [c[i] for c in cols]) for i in range(3)], axis=1)
    img = np.repeat(base[:, None, :], w, axis=1).astype(np.float32)
    # thin streaked cloud, strongest low down so the headline area stays calm
    rng = np.random.default_rng(seed)
    n = fbm(w // 4 + 4, h, rng, 160)
    n = np.asarray(Image.fromarray(n).resize(((w // 4 + 4) * 4, h), Image.BICUBIC))[:, :w]
    band = np.exp(-(((up - 0.18) / 0.17) ** 2))[:, None]
    a = (np.clip((n - 0.5) * 3.2, 0, 1) * band * 0.75)[..., None]
    lit = np.array((255, 214, 176), np.float32)
    img = img * (1 - a) + lit * a
    img += rng.random((h, w, 1)) - 0.5           # dither against banding
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def main():
    src, out, horizon = sys.argv[1], sys.argv[2], float(sys.argv[3])
    fg = Image.open(src).convert("RGBA")
    bg = sky(*fg.size, horizon).convert("RGBA")
    bg.alpha_composite(fg)
    bg.convert("RGB").save(out)


if __name__ == "__main__":
    main()
