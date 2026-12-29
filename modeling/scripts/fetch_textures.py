#!/usr/bin/env python3
"""Fetch the CC0 PBR source textures used by the exterior-realism pipeline (ambientCG, licence CC0 1.0).
Raw downloads go to modeling/textures/src/ambientcg/<AssetId>/ (git-ignored); processed outputs are made by
modeling/scripts/process_textures.py. Usage: python3 modeling/scripts/fetch_textures.py [--res 2K]"""
import argparse, io, os, sys, urllib.request, zipfile
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ASSETS = {
    "Concrete034": "exoskeleton / cast concrete (light grey, smooth)",
    "Concrete046": "slab edges (plain smooth grey)",
    "Concrete025": "core and parapets (light grey)",
    "Asphalt031": "carriageway asphalt",
    "PavingStones142": "plaza paving (dark city)",
    "PavingStones136": "footway paving (modern grey)",
    "Ground109": "dry dirt verge",
    "Ground096A": "desert / scrub ground",
}
ap = argparse.ArgumentParser(); ap.add_argument("--res", default="2K"); a = ap.parse_args()
for aid, why in ASSETS.items():
    dst = os.path.join(ROOT, "textures/src/ambientcg", aid)
    if os.path.isdir(dst) and os.listdir(dst):
        print("have", aid); continue
    os.makedirs(dst, exist_ok=True)
    url = f"https://ambientcg.com/get?file={aid}_{a.res}-JPG.zip"
    print("get", url, "-", why)
    req = urllib.request.Request(url, headers={"User-Agent": "curv-asset-fetch"})
    data = urllib.request.urlopen(req, timeout=120).read()
    zipfile.ZipFile(io.BytesIO(data)).extractall(dst)
    print("  ->", sorted(os.listdir(dst)))
