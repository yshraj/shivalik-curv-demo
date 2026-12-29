#!/usr/bin/env python3
"""Turn the CC0 ambientCG downloads into web-ready PBR sets: albedo (sRGB), normal (OpenGL, tangent space),
ORM (R=ambient occlusion, G=roughness, B=metalness, glTF convention). Deterministic; no random seeds.
Usage: python3 modeling/scripts/process_textures.py --out web/public/textures [--size 1024]
Sets come from SETS below (id -> output name, per-set tweaks). Needs Pillow + numpy."""
import argparse, os
import numpy as np
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "textures/src/ambientcg")
# name: (ambientCG id, size, albedo gain, roughness gain, normal strength 0..1+)
SETS = {
    "concrete_cast": ("Concrete034", 2048, 1.00, 1.00, 0.85),
    "concrete_slab": ("Concrete046", 1024, 1.00, 1.00, 0.85),
    "concrete_core": ("Concrete025", 1024, 1.00, 1.00, 0.85),
    "asphalt": ("Asphalt031", 1024, 1.00, 1.00, 0.9),
    "paving_plaza": ("PavingStones142", 1024, 1.00, 1.00, 0.9),
    "paving_footway": ("PavingStones136", 1024, 1.00, 1.00, 0.9),
    "ground_dirt": ("Ground109", 1024, 1.00, 1.00, 0.8),
    "ground_scrub": ("Ground096A", 1024, 1.00, 1.00, 0.8),
}
def load(aid, kind, size, mode):
    p = os.path.join(SRC, aid, f"{aid}_2K-JPG_{kind}.jpg")
    if not os.path.exists(p):
        return None
    im = Image.open(p).convert(mode)
    return im.resize((size, size), Image.LANCZOS) if im.size != (size, size) else im
ap = argparse.ArgumentParser(); ap.add_argument("--out", required=True); ap.add_argument("--q", type=int, default=88)
ap.add_argument("--max", type=int, default=0, help="cap size (e.g. 1024 for a mobile tier)")
a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
for name, (aid, size, ag, rg, ns) in SETS.items():
    if a.max: size = min(size, a.max)
    col = load(aid, "Color", size, "RGB")
    nrm = load(aid, "NormalGL", size, "RGB")
    rgh = load(aid, "Roughness", size, "L")
    ao = load(aid, "AmbientOcclusion", size, "L")
    if col is None or nrm is None or rgh is None:
        print("skip", name, "missing maps"); continue
    c = np.clip(np.asarray(col, np.float32) * ag, 0, 255).astype(np.uint8)
    Image.fromarray(c).save(os.path.join(a.out, f"{name}_albedo.webp"), quality=a.q, method=6)
    n = np.asarray(nrm, np.float32) / 255 * 2 - 1
    n[..., :2] *= ns
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)).save(os.path.join(a.out, f"{name}_normal.webp"), quality=92, method=6)
    r = np.clip(np.asarray(rgh, np.float32) * rg, 0, 255).astype(np.uint8)
    o = np.asarray(ao, np.uint8) if ao is not None else np.full_like(r, 255)
    orm = np.stack([o, r, np.zeros_like(r)], -1)
    Image.fromarray(orm).save(os.path.join(a.out, f"{name}_orm.webp"), quality=a.q, method=6)
    print("ok", name, aid, size, "ao" if ao is not None else "no-ao")
