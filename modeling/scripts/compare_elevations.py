"""Overlay model silhouette on INI elevation drawing + numeric discrepancy table.
python compare_elevations.py <render_dir> <tag> <out_dir>   (needs numpy, PIL, scipy)"""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

rd, tag, out = sys.argv[1:4]
PPM, GY, TOP = 6.35, 882, 128
drw = Image.open("research/references/02_twisted_geometry/curv_elevations_drawing_006.jpg").convert("RGB")
da = np.array(drw.convert("L"))
o = ndi.binary_closing(ndi.binary_opening(da < 215, structure=np.ones((7, 1))), structure=np.ones((1, 5)))


def drawing_edges(view):
    rows = {}
    if view == "east":
        for y in range(150, 806, 4):
            xs = np.nonzero(o[y, 60:650])[0]
            rows[y] = (60 + xs.min(), 60 + xs.max())
    else:  # north: noisy left edge (hand-checked samples), right edge constant ~1255
        ls = {145: 979, 170: 981, 195: 983, 245: 993, 270: 998, 320: 999, 345: 999, 370: 999, 395: 1000, 420: 1004, 445: 1003, 470: 1003,
              495: 998, 520: 1000, 545: 1003, 570: 997, 645: 999, 670: 997, 695: 995, 745: 992, 770: 989, 795: 985, 820: 982}
        for y, x in ls.items():
            rows[y] = (x, 1255)
    return rows


def model_mask(view):
    im = np.array(Image.open(f"{rd}/{tag}elev_{view}_daytime.png").convert("RGBA"))
    return im[..., 3] > 40, im


def edges(mask, y):
    xs = np.nonzero(mask[y])[0]
    return (xs.min(), xs.max()) if len(xs) else (None, None)


report = ["# Elevation discrepancy report (model vs INI drawing 006)", "", "Scale 6.35 px/m (levels labels), ground row 882, top row 128. Positive = model larger/right of drawing. Drawing north-left edge is hand-sampled (noisy)."]
summary = {}
for view, x0 in (("east", 0), ("north", 720)):
    mask, mim = model_mask(view)
    dr = drawing_edges(view)
    ys = sorted(dr)
    rows = []
    for y in ys:
        ml, mr = edges(mask, y)
        if ml is None:
            continue
        dl, dR = dr[y]
        rows.append((y, ml - dl, mr - dR, (mr - ml) - (dR - dl)))
    A = np.array(rows, float)
    wm = []
    for y in range(140, 880):
        l, r = edges(mask, y)
        if l is not None:
            wm.append((y, r - l))
    wm = np.array(wm)
    waist_y = wm[np.argmin(wm[:, 1]), 0]
    top_row = int(np.nonzero(mask.any(1))[0].min())
    summary[view] = dict(left_edge_mean_px=float(A[:, 1].mean()), left_edge_max_abs_px=float(np.abs(A[:, 1]).max()),
                         right_edge_mean_px=float(A[:, 2].mean()), right_edge_max_abs_px=float(np.abs(A[:, 2]).max()),
                         width_diff_mean_px=float(A[:, 3].mean()), model_min_width_row=int(waist_y), model_top_row=top_row)
    report += ["", f"## {view.upper()} elevation", "", f"- mean edge error L/R: {A[:,1].mean()/PPM:+.2f} m / {A[:,2].mean()/PPM:+.2f} m; worst |L| {np.abs(A[:,1]).max()/PPM:.2f} m, |R| {np.abs(A[:,2]).max()/PPM:.2f} m",
               f"- mean width difference (model - drawing): {A[:,3].mean()/PPM:+.2f} m",
               f"- model narrowest row {waist_y} = {(GY-waist_y)/PPM:.1f} m above ground; model top row {top_row} = {(GY-top_row)/PPM:.1f} m (drawing top ~row {TOP} = {(GY-TOP)/PPM:.1f} m)", "",
               "| row | height m | left err m | right err m | width err m |", "|---|---|---|---|---|"]
    for r in A[:: max(1, len(A) // 12)]:
        report.append(f"| {int(r[0])} | {(GY-r[0])/PPM:.1f} | {r[1]/PPM:+.2f} | {r[2]/PPM:+.2f} | {r[3]/PPM:+.2f} |")
    # overlay
    base = drw.crop((x0, 0, x0 + 720 if view == "north" else 720, 1027)) if False else drw
    ov = np.array(drw.copy())
    edge = mask ^ ndi.binary_erosion(mask, iterations=2)
    ov[edge] = (255, 0, 0)
    tint = np.zeros_like(ov); tint[mask] = (255, 0, 0)
    ov = (0.82 * ov + 0.18 * tint).astype(np.uint8) if False else ov
    crop = (0, 100, 720, 900) if view == "east" else (720, 100, 1440, 900)
    Image.fromarray(ov).crop(crop).save(f"{out}/overlay_{view}.png")
    # side-by-side model render over white next to drawing crop
    bg = Image.new("RGBA", (1440, 1027), (255, 255, 255, 255)); bg.alpha_composite(Image.fromarray(mim))
    sbs = Image.new("RGB", (1440, 800), "white")
    sbs.paste(drw.crop(crop), (0, 0)); sbs.paste(bg.convert("RGB").crop(crop), (720, 0))
    sbs.save(f"{out}/sidebyside_{view}.png")
open(f"{out}/elevation_discrepancy.md", "w").write("\n".join(report))
json.dump(summary, open(f"{out}/elevation_summary.json", "w"), indent=1)
print(json.dumps(summary, indent=1))
