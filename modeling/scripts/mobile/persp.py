"""Phone-viewport previews taken from an equirectangular render (same maths as the viewer).

usage: python3 persp.py equirect.png out.png yaw[:pitch] ...   (390x844, 75 deg vertical FOV)
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None


def view(src, yaw, pitch, w=390, h=844, vfov=75.0):
    H, W = src.shape[:2]
    t = np.tan(np.radians(vfov) / 2)
    x = ((np.arange(w) + 0.5) / w * 2 - 1) * t * w / h
    y = (1 - (np.arange(h) + 0.5) / h * 2) * t
    x, y = np.meshgrid(x, y)
    cy, sy, cp, sp = np.cos(np.radians(yaw)), np.sin(np.radians(yaw)), np.cos(np.radians(pitch)), np.sin(np.radians(pitch))
    fwd = np.array([sy * cp, cy * cp, sp])
    right = np.array([cy, -sy, 0])
    up = np.array([-sy * sp, -cy * sp, cp])
    d = fwd + x[..., None] * right + y[..., None] * up
    u = (np.arctan2(d[..., 0], d[..., 1]) / (2 * np.pi) + 0.5) % 1
    v = 0.5 - np.arctan2(d[..., 2], np.hypot(d[..., 0], d[..., 1])) / np.pi
    return Image.fromarray(src[np.clip((v * H).astype(int), 0, H - 1), (u * W).astype(int) % W])


if __name__ == "__main__":
    src = np.asarray(Image.open(sys.argv[1]).convert("RGB"))
    views = sys.argv[3:]
    sheet = Image.new("RGB", (len(views) * 396, 844), (0, 0, 0))
    for i, s in enumerate(views):
        yaw, _, pitch = s.partition(":")
        im = view(src, float(yaw), float(pitch or 0))
        ImageDraw.Draw(im).text((8, 8), s, fill=(255, 0, 255))
        sheet.paste(im, (i * 396, 0))
    sheet.save(sys.argv[2])
