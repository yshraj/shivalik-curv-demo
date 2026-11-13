"""Pixel checks for iteration 1 (glass and night lighting).

usage: python3 tests/pixelcheck.py <new_dir> <baseline_dir>

Checks, on desktop 1440x900 captures:
  1. see-through: share of foliage-green and sky-blue pixels inside the tower's window zone in the
     close-up day shot. v4 showed trees and sky through the lower floors, so the new value should be
     near zero and clearly below the v4 value.
  2. lit-bay share at night: tower box split into a floor x column grid; a cell counts as lit when
     enough of it is bright. Target 15 to 25 percent (INI night render, ESTIMATED by eye).
  3. edge sharpness: median 20 to 80 percent rise width, in pixels, across lit-window edges in the
     night hero. Smaller is crisper.
All box coordinates are for the standard camera keys in tests/iter.mjs; they are approximate and are
reported alongside the numbers so a human can judge them.
"""
import sys
import numpy as np
from PIL import Image

new_dir, base_dir = sys.argv[1], sys.argv[2]


def load(path):
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float32)


def lum(a):
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


def see_through(a, box):
    x0, y0, x1, y1 = box
    r, g, b = (a[y0:y1, x0:x1, i] for i in range(3))
    foliage = (g > r + 20) & (g > b + 12) & (g > 70)
    # open sky is saturated blue; shaded white frame is only slightly blue-grey, so require a strong margin
    sky = (b - r > 70) & (b > 180) & (b > g + 20)
    n = foliage.size
    return float(foliage.sum()) / n, float(sky.sum()) / n


def lit_share(a, box, rows=33, cols=17, thr=150.0, need=0.2):
    x0, y0, x1, y1 = box
    L = lum(a[y0:y1, x0:x1])
    h, w = L.shape
    lit = 0
    for i in range(rows):
        for j in range(cols):
            cell = L[i * h // rows:(i + 1) * h // rows, j * w // cols:(j + 1) * w // cols]
            if (cell > thr).mean() > need:
                lit += 1
    return lit / (rows * cols)


def rise_width(a, box, min_range=70.0):
    x0, y0, x1, y1 = box
    L = lum(a[y0:y1, x0:x1])
    widths = []
    for row in L[::3]:
        d = np.abs(np.diff(row))
        for i in np.where(d > 12)[0][::6]:
            lo, hi = max(0, i - 12), min(len(row) - 1, i + 13)
            seg = row[lo:hi + 1]
            rng = seg.max() - seg.min()
            if rng < min_range:
                continue
            a20, a80 = seg.min() + 0.2 * rng, seg.min() + 0.8 * rng
            up = seg[-1] > seg[0]
            idx = np.arange(len(seg))
            if up:
                p20, p80 = idx[seg >= a20][0], idx[seg >= a80][0]
            else:
                p20, p80 = idx[seg <= a80][0], idx[seg <= a20][0]
            widths.append(abs(p80 - p20))
    return float(np.median(widths)) if widths else float('nan'), len(widths)


# window zone of the lowest floors in the day_close key, inside the tower silhouette (v4 showed pink and green trees at x 400-600, y 750-780)
CLOSE_BOX = (400, 640, 650, 790)
# whole tower in the night hero
HERO_BOX = (500, 90, 900, 750)

# same camera key in both builds, so the two numbers are comparable
new_close = load(f'{new_dir}/desk_day_close.png')
base_close = load(f'{base_dir}/desk_day_close.png')
print('1. see-through (foliage share, sky share) in lower window zone', CLOSE_BOX)
print('   v4  desk_day_close  :', '%.4f %.4f' % see_through(base_close, CLOSE_BOX))
print('   new desk_day_close  :', '%.4f %.4f' % see_through(new_close, CLOSE_BOX))
print('   new desk_glass_close (zoomed, not comparable to v4):', '%.4f %.4f' % see_through(load(f'{new_dir}/desk_glass_close.png'), CLOSE_BOX))

new_night = load(f'{new_dir}/desk_night_hero.png')
base_night = load(f'{base_dir}/desk_night_hero.png')
print('2. lit-bay share, tower box', HERO_BOX, '(target 0.15 to 0.25)')
print('   v4 :', '%.3f' % lit_share(base_night, HERO_BOX))
print('   new:', '%.3f' % lit_share(new_night, HERO_BOX))

print('3. median 20-80 percent edge rise width in px (smaller is crisper), tower box; v4 has few edges because its lit bays never reach the contrast threshold')
print('   v4 : %.2f px over %d edges' % rise_width(base_night, HERO_BOX))
print('   new: %.2f px over %d edges' % rise_width(new_night, HERO_BOX))
