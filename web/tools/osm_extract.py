#!/usr/bin/env python3
"""
Build the single spatial source of truth for the web scene from an OpenStreetMap snapshot.

Input : research/osm/site_raw.json  (Overpass `out geom tags`, radius 1300 m round the plot)
Output: web/src/site/site_data.json

Coordinate chain (documented in deliverables/web/SPATIAL_ARCHITECTURE.md):
  WGS84 (lat, lon)  ->  local tangent plane, metres, origin = Plot 37C centre (geo.ts ORIGIN)
                        x = (lon - lon0) * 102430      (+x east)
                        z = -(lat - lat0) * 111320     (+z south, so -z is north)
                    ->  Three.js world: (x, y=0, z), +Y up. No further transform.

Everything that places geometry (roads, junctions, kerbs, plots, buildings, trees, lamps,
parking, traffic lanes) reads this file through web/src/site/network.ts.

Road widths: OSM here carries lane counts but almost never widths, so carriageway width is
derived from class and lane count (3.3 m per lane plus a 0.4 m edge). These are engineering
defaults, not survey data, and are flagged `widthSource: "derived"`.

Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'research', 'osm', 'site_raw.json')
DST = os.path.join(ROOT, 'web', 'src', 'site', 'site_data.json')

LAT0, LON0 = 23.15914, 72.68935   # keep in sync with web/src/site/geo.ts
KX, KZ = 102430.0, 111320.0
ROAD_RADIUS = 1250.0              # clip extent for drivable roads
AREA_RADIUS = 1300.0

LANE = 3.3
# class -> (default lanes total, sidewalk width each side, drivable, render priority)
CLASS = {
    'trunk':          (2, 0.0, True, 5),
    'trunk_link':     (1, 0.0, True, 4),
    'tertiary':       (2, 3.0, True, 4),
    'tertiary_link':  (1, 2.0, True, 3),
    'residential':    (2, 2.5, True, 2),
    'service':        (1.7, 1.5, True, 1),
    'construction':   (2, 0.0, False, 0),
    'track':          (1, 0.0, False, 0),
    'footway':        (0, 0.0, False, 0),
}


def local(p):
    return (round((p['lon'] - LON0) * KX, 2), round(-(p['lat'] - LAT0) * KZ, 2))


def key(p):
    return (round(p['lat'], 7), round(p['lon'], 7))


def turn(a, b, c):
    """Absolute heading change at b, degrees."""
    h0 = math.atan2(b[1] - a[1], b[0] - a[0]); h1 = math.atan2(c[1] - b[1], c[0] - b[0])
    d = abs(h1 - h0)
    return math.degrees(min(d, 2 * math.pi - d))


def smooth(pts, refs, step=6.0, max_turn=50.0):
    """
    OSM ways in this area are thinned (a 70 m radius arc carries 4 vertices), so their chords
    cut inside the true curve. Densify with a centripetal Catmull-Rom spline through the
    original vertices. Original vertices (and therefore junction nodes) are kept exactly;
    segments next to a sharp corner (> max_turn) stay straight.
    """
    if len(pts) < 3:
        return pts, refs
    out, oref = [pts[0]], [refs[0]]
    n = len(pts)
    for i in range(n - 1):
        p0 = pts[i - 1] if i > 0 else pts[i]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[i + 2] if i + 2 < n else pts[i + 1]
        L = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        sharp = (i > 0 and turn(p0, p1, p2) > max_turn) or (i + 2 < n and turn(p1, p2, p3) > max_turn)
        k = int(L // step)
        if k >= 1 and not sharp:
            def tj(t, a, b):
                return t + max(1e-6, math.hypot(b[0] - a[0], b[1] - a[1])) ** 0.5
            t0 = 0.0; t1 = tj(t0, p0, p1); t2 = tj(t1, p1, p2); t3 = tj(t2, p2, p3)
            for j in range(1, k + 1):
                t = t1 + (t2 - t1) * j / (k + 1)
                def lerp(a, b, ta, tb):
                    if tb - ta < 1e-9:
                        return a
                    u = (t - ta) / (tb - ta)
                    return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
                A1 = lerp(p0, p1, t0, t1); A2 = lerp(p1, p2, t1, t2); A3 = lerp(p2, p3, t2, t3)
                B1 = lerp(A1, A2, t0, t2); B2 = lerp(A2, A3, t1, t3)
                C = lerp(B1, B2, t1, t2)
                out.append((round(C[0], 2), round(C[1], 2))); oref.append(-1)
        out.append(p2); oref.append(refs[i + 1])
    return out, oref


def area(poly):
    a = 0.0
    for i in range(len(poly)):
        x0, z0 = poly[i]; x1, z1 = poly[(i + 1) % len(poly)]
        a += x0 * z1 - x1 * z0
    return a / 2


def main():
    raw = json.load(open(SRC))
    els = raw['elements']
    stamp = raw['osm3s']['timestamp_osm_base']

    # ---------- road graph ----------
    use = {}
    for e in els:
        t = e.get('tags', {})
        hw = t.get('highway')
        if hw not in CLASS:
            continue
        if t.get('tunnel') == 'yes' or t.get('layer', '0').startswith('-'):
            continue  # below grade: not visible in the surface model
        pts = [local(p) for p in e['geometry']]
        if min(math.hypot(x, z) for x, z in pts) > ROAD_RADIUS:
            continue
        use[e['id']] = (e, t, hw, pts)

    count = {}
    for e, t, hw, pts in use.values():
        ks = [key(p) for p in e['geometry']]
        for i, k in enumerate(ks):
            count[k] = count.get(k, 0) + (1 if 0 < i < len(ks) - 1 else 1)
        for k in (ks[0], ks[-1]):
            count[k] = count.get(k, 0) + 1  # endpoints always become graph nodes

    nodes, node_of = [], {}
    def node(k, xz):
        if k not in node_of:
            node_of[k] = len(nodes)
            nodes.append({'id': len(nodes), 'x': xz[0], 'z': xz[1]})
        return node_of[k]

    roads = []
    for wid, (e, t, hw, pts) in sorted(use.items()):
        ks = [key(p) for p in e['geometry']]
        lanes_default, walk, drivable, prio = CLASS[hw]
        oneway = t.get('oneway') == 'yes' or t.get('junction') == 'roundabout'
        if hw == 'footway':
            width, lanes = 2.0, 0
        elif hw == 'track':
            width, lanes = 3.5, 0
        else:
            lanes = int(t['lanes']) if t.get('lanes', '').isdigit() else (1 if (oneway and hw != 'trunk') else lanes_default)
            if hw == 'trunk' and not t.get('lanes'):
                lanes = 3 if oneway else 4
            width = round(max(1, lanes) * LANE + 0.4, 2) if hw != 'service' else 5.5
        refs = [node(k, pts[i]) if (count.get(k, 0) > 1 or i in (0, len(ks) - 1)) else -1 for i, k in enumerate(ks)]
        if hw not in ('footway', 'track'):
            pts, refs = smooth(pts, refs)
        roads.append({
            'id': wid, 'cls': hw, 'name': t.get('name', ''), 'oneway': oneway,
            'lanes': lanes, 'width': width, 'widthSource': 'tag' if t.get('width') else 'derived',
            'sidewalk': walk, 'drivable': drivable and hw not in ('construction',), 'priority': prio,
            'construction': hw == 'construction', 'bridge': t.get('bridge') == 'yes',
            'pts': [list(p) for p in pts], 'nodes': refs,
        })

    # node degree = number of road ends/passes touching the node
    deg = [0] * len(nodes)
    for r in roads:
        for i, n in enumerate(r['nodes']):
            if n >= 0:
                deg[n] += 1 if i in (0, len(r['nodes']) - 1) else 2
    for n in nodes:
        n['degree'] = deg[n['id']]

    # ---------- buildings ----------
    buildings = []
    for e in els:
        t = e.get('tags', {})
        if 'building' not in t:
            continue
        pts = [local(p) for p in e['geometry']]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if min(math.hypot(x, z) for x, z in pts) > AREA_RADIUS:
            continue
        lv = t.get('building:levels', '')
        h = t.get('height', '')
        height, src = None, None
        if h.replace('.', '').isdigit():
            height, src = float(h), 'tag:height'
        elif lv.isdigit():
            height, src = round(int(lv) * 3.8 + 4, 1), 'tag:levels'
        buildings.append({
            'id': e['id'], 'kind': t['building'], 'name': t.get('name', ''), 'levels': int(lv) if lv.isdigit() else None,
            'height': height, 'heightSource': src, 'pts': [list(p) for p in pts],
            'areaM2': round(abs(area(pts)), 1),
        })

    # ---------- land cover ----------
    areas = []
    for e in els:
        t = e.get('tags', {})
        kind = None
        if t.get('landuse') in ('grass', 'construction', 'commercial', 'retail', 'residential'):
            kind = t['landuse']
        elif t.get('leisure') in ('park', 'pitch', 'swimming_pool'):
            kind = t['leisure']
        elif t.get('natural') == 'water':
            kind = 'water'
        elif t.get('amenity') == 'parking':
            kind = 'parking'
        if not kind or 'building' in t:
            continue
        pts = [local(p) for p in e['geometry']]
        if len(pts) < 4 or pts[0] != pts[-1]:
            continue  # open ways or multipolygon fragments are not usable as areas
        pts = pts[:-1]
        if min(math.hypot(x, z) for x, z in pts) > AREA_RADIUS:
            continue
        areas.append({'id': e['id'], 'kind': kind, 'pts': [list(p) for p in pts], 'areaM2': round(abs(area(pts)), 1)})

    out = {
        'meta': {
            'source': 'OpenStreetMap via Overpass API', 'license': 'ODbL 1.0', 'attribution': '(c) OpenStreetMap contributors',
            'snapshot': stamp, 'origin': {'lat': LAT0, 'lon': LON0, 'note': 'Plot 37C centre, estimated +/-15 m'},
            'crs': 'local tangent plane, metres; +x east, +z south; x=(lon-lon0)*102430, z=-(lat-lat0)*111320',
            'widths': 'carriageway width = lanes*3.3+0.4 m unless tagged; service roads 5.5 m',
        },
        'nodes': nodes, 'roads': roads, 'buildings': buildings, 'areas': areas,
    }
    with open(DST, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    print(f'roads {len(roads)}  nodes {len(nodes)}  junctions(deg>=3) {sum(1 for n in nodes if n["degree"] >= 3)}  '
          f'buildings {len(buildings)}  areas {len(areas)}  -> {DST} ({os.path.getsize(DST)//1024} kB)')


if __name__ == '__main__':
    sys.exit(main())
