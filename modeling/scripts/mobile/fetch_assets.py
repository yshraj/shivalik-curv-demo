"""Download the CC0 Poly Haven assets used by the mobile renders.

Files go to modeling/renders/mobile/assets/ (not tracked). The tracked manifest
records every file's source, licence and checksum.
"""
import hashlib, json, os, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "renders", "mobile", "assets"))
MODELS = ["mid_century_lounge_chair", "modern_arm_chair_01", "modern_coffee_table_01",
          "coffee_table_round_01", "potted_plant_01", "potted_plant_02", "potted_plant_04",
          "tree_small_02", "island_tree_02", "modern_ceiling_lamp_01", "outdoor_table_chair_set_01"]
TEXTURES = ["marble_01", "oak_veneer_01", "walnut_veneer", "granite_tile_04", "rectangular_paving",
            "wood_floor_deck", "terrazzo_tiles"]
HDRIS = ["kloppenheim_06_puresky", "belfast_sunset_puresky", "autumn_field_puresky"]


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "asset-fetch"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def save(url, rel, manifest, asset):
    path = os.path.join(ROOT, rel)
    if not os.path.abspath(path).startswith(ROOT + os.sep):
        raise ValueError("unsafe path " + rel)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        data = get(url)
        open(path, "wb").write(data)
    data = open(path, "rb").read()
    manifest.append(dict(asset=asset, file=rel, url=url, bytes=len(data),
                         sha256=hashlib.sha256(data).hexdigest()))


def main():
    files = []
    for a in MODELS:
        d = json.loads(get(f"https://api.polyhaven.com/files/{a}"))["blend"]["1k"]["blend"]
        save(d["url"], f"models/{a}/{a}.blend", files, a)
        for rel, inc in d.get("include", {}).items():
            save(inc["url"], f"models/{a}/{rel}", files, a)
        print("model", a)
    for a in TEXTURES:
        d = json.loads(get(f"https://api.polyhaven.com/files/{a}"))
        for key, short in (("Diffuse", "diff"), ("Rough", "rough"), ("nor_gl", "nor")):
            if key in d:
                save(d[key]["2k"]["jpg"]["url"], f"textures/{a}/{short}.jpg", files, a)
        print("texture", a)
    for a in HDRIS:
        d = json.loads(get(f"https://api.polyhaven.com/files/{a}"))["hdri"]["4k"]["hdr"]
        save(d["url"], f"hdri/{a}.hdr", files, a)
        print("hdri", a)
    json.dump(dict(source="https://polyhaven.com", licence="CC0 1.0",
                   files=files), open(os.path.join(HERE, "assets_manifest.json"), "w"), indent=1)
    print("total MB", round(sum(f["bytes"] for f in files) / 1e6, 1))


if __name__ == "__main__":
    main()
