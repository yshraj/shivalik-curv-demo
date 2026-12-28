"""Master equirectangular render -> the files the mobile viewer loads for one tour stop.

usage: python3 publish_stop.py master.png stop_id [--yaw 0] [--pitch 0] [--size 1536] [--quality 82]

Writes mobile/public/media/tour/<stop_id>/{front,right,back,left,up,down}.webp,
preview.webp (six 256 px faces in that order) and still.webp (9:16, initial view).
"""
import argparse, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import persp, split_cube

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ORDER = ["front", "right", "back", "left", "up", "down"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("master")
    ap.add_argument("stop")
    ap.add_argument("--yaw", type=float, default=0.0)
    ap.add_argument("--pitch", type=float, default=0.0)
    ap.add_argument("--size", type=int, default=1536)
    ap.add_argument("--quality", type=int, default=82)
    a = ap.parse_args()
    out = os.path.join(ROOT, "mobile", "public", "media", "tour", a.stop)
    os.makedirs(out, exist_ok=True)

    src = np.asarray(Image.open(a.master).convert("RGB"), np.float32)
    faces = {k: split_cube.face(src, k, 2048) for k in ORDER}
    for k, im in faces.items():
        if a.size != 2048:
            im = im.resize((a.size, a.size), Image.LANCZOS)
        im.save(os.path.join(out, k + ".webp"), quality=a.quality, method=6)
    strip = Image.new("RGB", (1536, 256))
    for i, k in enumerate(ORDER):
        strip.paste(faces[k].resize((256, 256), Image.LANCZOS), (i * 256, 0))
    strip.save(os.path.join(out, "preview.webp"), quality=70, method=6)
    # sample the still from a half-size copy so it is not aliased
    small = np.asarray(Image.open(a.master).convert("RGB").resize((4096, 2048), Image.LANCZOS))
    persp.view(small, a.yaw, a.pitch, 1080, 1920).save(os.path.join(out, "still.webp"), quality=82, method=6)

    total = sum(os.path.getsize(os.path.join(out, k + ".webp")) for k in ORDER)
    print(f"{a.stop}: faces {a.size}px {total / 1024:.0f} KiB")


Image.MAX_IMAGE_PIXELS = None
main()
