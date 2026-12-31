"""Procedural CURV geometry. Pure functions + Blender object creation. All numbers come from params.

Conventions: metres, Z up, origin = core centroid at ground, +X east, +Y north.
No single merged tower mesh: one object per level per component.
"""
import math
import bpy
import bmesh  # noqa: F401
from mathutils import Vector, geometry

# ---------------------------------------------------------------- params helpers

def pv(d, *keys):
    """Fetch param value, unwrapping {'value': x}."""
    for k in keys:
        d = d[k]
    return d["value"] if isinstance(d, dict) and "value" in d else d


def ease(name, t, custom=None):
    t = max(0.0, min(1.0, t))
    if name == "linear":
        return t
    if name == "smoothstep":
        return t * t * (3 - 2 * t)
    if name == "ease_in":
        return t * t
    if name == "ease_out":
        return 1 - (1 - t) ** 2
    if name == "custom" and custom:
        for (t0, v0), (t1, v1) in zip(custom, custom[1:]):
            if t0 <= t <= t1:
                return v0 + (v1 - v0) * (t - t0) / max(1e-9, t1 - t0)
    return t


class Model:
    """Derived quantities used by every builder."""

    def __init__(self, P, stage_overrides=None):
        self.P = P
        o = stage_overrides or {}
        self.n_above = pv(P, "levels", "above_ground_floors")          # 31
        self.ftf = pv(P, "levels", "floor_to_floor_m")
        self.gh = pv(P, "levels", "ground_floor_height_m")
        self.slab_t = pv(P, "plate", "slab_thickness_m")
        self.n_pts = P["plate"]["outline_points"]
        self.wW = pv(P, "plate", "width_west_m")
        self.wE = pv(P, "plate", "width_east_m")
        self.L = pv(P, "plate", "length_ns_m")
        tw = P["twist"]
        self.rot_total = 0.0 if o.get("no_twist") else math.radians(pv(tw, "total_rotation_deg")) * pv(tw, "direction")
        self.rot_base = 0.0 if o.get("no_twist") else math.radians(pv(tw, "base_offset_deg") if "base_offset_deg" in tw else 0.0)
        self.rot_profile = pv(tw, "profile")
        self.rot_custom = tw.get("custom_profile")
        ln = P["lean"]
        self.lean_total = 0.0 if o.get("no_lean") else pv(ln, "total_offset_m")
        a = math.radians(pv(ln, "direction_deg_from_east_ccw"))
        self.lean_dir = Vector((math.cos(a), math.sin(a)))
        self.lean_profile = pv(ln, "profile")
        # level elevations (top of slab k): 0 = ground slab at z=0
        self.z = [0.0] + [self.gh + (k - 1) * self.ftf for k in range(1, self.n_above + 1)]
        self.z_roof = self.gh + self.n_above * self.ftf
        self.n_levels = self.n_above + 1   # 0..31
        # atrium / core footprints (fixed, world coords)
        self.atr_len, self.atr_wid = pv(P, "atrium", "plan_size_m")
        self.atr_r = P["atrium"]["corner_radius_m"]
        self.atr_cx = pv(P["atrium"], "centre_x_m") if "centre_x_m" in P["atrium"] else 0.0
        c = P["core"]
        self.c_in = pv(c, "wedge_inner_x_m")
        self.c_out = pv(c, "wedge_outer_x_m")
        self.c_near = pv(c, "wedge_y_near_m")
        self.c_far = pv(c, "wedge_y_far_m")
        if abs(self.lean_dir.x) * self.lean_total > 3.0:
            print("WARN: lean has large E-W component; fixed core/atrium may leave plate footprint")

    def t(self, k):
        return k / float(self.n_above)

    def theta(self, t):
        return self.rot_base + self.rot_total * ease(self.rot_profile, t, self.rot_custom)

    def offset(self, t):
        return self.lean_dir * (self.lean_total * ease(self.lean_profile, t))

    def xform(self, p, t):
        th = self.theta(t)
        c, s = math.cos(th), math.sin(th)
        o = self.offset(t)
        return (p[0] * c - p[1] * s + o.x, p[0] * s + p[1] * c + o.y)

    # ---- outline: west half ellipse then east half ellipse, CCW from north junction
    def base_outline(self):
        n = self.n_pts // 2
        pts = []
        # west: angle pi/2 -> 3pi/2 (north -> west tip -> south), n points incl. both junctions
        for i in range(n):
            a = math.pi / 2 + math.pi * i / (n - 1)
            pts.append((self.wW * math.cos(a), self.L / 2 * math.sin(a)))
        # east: angle -pi/2 -> pi/2 (south -> east tip -> north), excluding duplicate junctions
        for i in range(1, n - 1):
            a = -math.pi / 2 + math.pi * i / (n - 1)
            pts.append((self.wE * math.cos(a), self.L / 2 * math.sin(a)))
        return pts  # CCW

    def outline_at(self, t):
        return [self.xform(p, t) for p in self.base_outline()]

    def outline_inset(self, t, d):
        """Outline pushed inward by `d` metres along its outward normals (d>0 = inward)."""
        poly = self.outline_at(t)
        if abs(d) < 1e-6:
            return poly
        nrm, poly = band_data(poly, 0, 0)
        return [(poly[i][0] - nrm[i][0] * d, poly[i][1] - nrm[i][1] * d) for i in range(len(poly))]

    def spine_indices(self):
        """Indices of the west arc that carry no exoskeleton (continuous glazed spine).

        Read off c012, whose left edge is unbroken curved glass, and the P16 plan,
        where the west curve has no perimeter columns. Empty unless v3 params ask for it.
        """
        tips = self.P["exoskeleton"].get("glazed_tips_deg")
        if tips:  # v5: outline indices strictly inside each glazed tip arc
            cols = set(self.column_indices())
            out = set()
            for a, b in tips["value"]:
                i, end = self._index_at(a), self._index_at(b)
                i = (i + 1) % self.n_pts
                while i != end:
                    if i not in cols:
                        out.add(i)
                    i = (i + 1) % self.n_pts
            return out
        f = self.P["exoskeleton"].get("spine_frac")
        if not f:
            return set()
        a, b = pv(self.P["exoskeleton"], "spine_frac")
        wn = self.n_pts // 2
        return {i for i in range(wn) if a <= i / float(wn - 1) <= b}

    def _index_at(self, deg):
        """Outline index nearest the ellipse parameter angle `deg` (CCW from east)."""
        pts = self.base_outline()
        a = math.radians(deg)
        w = self.wW if math.cos(a) < 0 else self.wE
        p = Vector((w * math.cos(a), self.L / 2 * math.sin(a)))
        return min(range(len(pts)), key=lambda i: (Vector(pts[i]) - p).length)

    def column_indices(self):
        P = self.P["exoskeleton"]
        if "column_angles_deg" in P:
            return sorted({self._index_at(a) for a in P["column_angles_deg"]["value"]})
        nw = pv(P, "columns_on_curve")
        ne = pv(P, "columns_on_chord")
        wn = self.n_pts // 2          # west block indices 0..wn-1 (incl both junctions)
        idx = [round(i * (wn - 1) / (nw - 1)) for i in range(nw)]
        east_count = self.n_pts - wn  # indices wn..n_pts-1 (interior east pts)
        for j in range(1, ne + 1):
            idx.append(wn + round((j / (ne + 1)) * (east_count - 1)))
        return sorted(set(idx))

    def atrium_poly(self, n_corner=6):
        hx, hy, r = self.atr_wid / 2, self.atr_len / 2, self.atr_r
        pts = []
        for cx, cy, a0 in ((hx - r, hy - r, 0), (-hx + r, hy - r, 90), (-hx + r, -hy + r, 180), (hx - r, -hy + r, 270)):
            for i in range(n_corner + 1):
                a = math.radians(a0 + 90 * i / n_corner)
                pts.append((self.atr_cx + cx + r * math.cos(a), cy + r * math.sin(a)))
        return pts  # CCW

    @staticmethod
    def _inside(pt, poly):
        x, y = pt
        c = False
        for i in range(len(poly)):
            x1, y1 = poly[i - 1]
            x2, y2 = poly[i]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
        return c

    def core_polys(self):
        if getattr(self, "_cores", None):
            return self._cores
        if "triangles" in self.P["core"]:
            tr = self.P["core"]["triangles"]
            self._cores = {"N": [tuple(p) for p in tr["N"]], "S": [tuple(p) for p in tr["S"]]}
            return self._cores
        outs = [self.outline_at(self.t(k)) for k in range(self.n_levels)]
        margin = 0.6
        sc = 1.0
        while sc > 0.25:
            n = [(-self.c_in, self.c_near),
                 (self.c_in, self.c_near),
                 (self.c_in + (self.c_out - self.c_in) * sc, self.c_near + (self.c_far - self.c_near) * sc),
                 (-(self.c_in + (self.c_out - self.c_in) * sc), self.c_near + (self.c_far - self.c_near) * sc)]
            s = [(x, -y) for (x, y) in reversed(n)]
            ok = all(self._inside(p, o) and self._inside((p[0] * 1.0, p[1] + (margin if p[1] > 0 else -margin)), o)
                     for o in outs for p in n + s)
            if ok:
                break
            sc -= 0.03
        print(f"core wedge fit scale={sc:.2f} (fixed core clamped inside every rotated plate)")
        self._cores = {"N": n, "S": s}
        return self._cores


    @staticmethod
    def _dist_in(pt, poly):
        """Signed distance to polygon boundary (positive inside)."""
        best = 1e9
        for i in range(len(poly)):
            x1, y1 = poly[i - 1]
            x2, y2 = poly[i]
            dx, dy = x2 - x1, y2 - y1
            L2 = dx * dx + dy * dy or 1e-9
            u = max(0.0, min(1.0, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / L2))
            best = min(best, math.hypot(pt[0] - (x1 + u * dx), pt[1] - (y1 + u * dy)))
        return best if Model._inside(pt, poly) else -best

    def fit_report(self):
        """Min clearance (m) of fixed core/atrium vertices to every rotated plate outline. Negative = protrudes."""
        outs = [self.outline_at(self.t(k)) for k in range(self.n_levels)]
        rep = {}
        shapes = {"atrium": self.atrium_poly(), **{f"core_{k}": v for k, v in self.core_polys().items()}}
        for name, poly in shapes.items():
            worst = (1e9, None, None)
            for k, o in enumerate(outs):
                for p in poly:
                    d = self._dist_in(p, o)
                    if d < worst[0]:
                        worst = (d, k, p)
            rep[name] = dict(min_clearance_m=round(worst[0], 2), level=worst[1], vertex=[round(worst[2][0], 2), round(worst[2][1], 2)])
        return rep


# ---------------------------------------------------------------- mesh primitives

def new_obj(name, verts, faces, mat, coll, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    me.validate()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat is not None:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    return ob


def chamfer_edges(ob, width, min_deg=35.0):
    """Chamfer the sharp arrises of a solid so they catch a highlight. Near-coplanar edges are left alone."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    limit = math.radians(min_deg)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > limit]
    bmesh.ops.bevel(bm, geom=edges, offset=width, segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def _orient_ccw(poly):
    a = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))
    return poly if a > 0 else list(reversed(poly))


def slab_data(outer, holes, z0, z1):
    """Extruded polygon with holes. Returns verts, faces."""
    outer = _orient_ccw(outer)
    holes = [list(reversed(_orient_ccw(h))) for h in holes]  # holes CW
    rings = [outer] + holes
    verts = []
    for r in rings:
        for p in r:
            verts.append((p[0], p[1], z1))
    n = len(verts)
    for r in rings:
        for p in r:
            verts.append((p[0], p[1], z0))
    faces = []
    polylines = [[Vector((p[0], p[1], 0)) for p in r] for r in rings]
    tris = geometry.tessellate_polygon(polylines)
    for t in tris:
        a, b, c = t
        va, vb, vc = verts[a], verts[b], verts[c]
        cz = (vb[0] - va[0]) * (vc[1] - va[1]) - (vb[1] - va[1]) * (vc[0] - va[0])
        top = (a, b, c) if cz > 0 else (a, c, b)
        faces.append(top)
        faces.append((top[0] + n, top[2] + n, top[1] + n))
    off = 0
    for r in rings:
        m = len(r)
        for i in range(m):
            j = (i + 1) % m
            a, b = off + i, off + j
            faces.append((a + n, b + n, b, a))  # outward for CCW ring; holes are CW so face inward-to-hole = outward from solid
        off += m
    return verts, faces


def band_data(poly, z0, z1, d_out=0.0, closed=True):
    """Vertical band along closed outline, offset d_out outward. Returns verts, faces (outer, top, bottom, inner)."""
    poly = _orient_ccw(poly)
    m = len(poly)
    nrm = []
    for i in range(m):
        p0, p1 = poly[i - 1], poly[(i + 1) % m]
        tx, ty = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(tx, ty) or 1
        nrm.append((ty / L, -tx / L))  # outward for CCW
    return nrm, poly


def ring_beam(model_poly, z_top, depth, outset, thick=0.3, chamfer=0.0, skip=None, inner=True):
    """Ring beam of rectangular, or (chamfer>0) chamfered-soffit, section.

    `outset` is the radial distance from the plate outline to the beam's inner
    face, `thick` its radial width and `depth` its height below `z_top`. With
    `chamfer` the bottom outer edge is cut back, which is the detail that gives
    every band in c012 its shadow line. `skip` is a set of outline indices the
    beam does not span, used for the glazed west spine.
    """
    nrm, poly = band_data(model_poly, 0, 0)
    m = len(poly)
    verts = []
    # 5 rings: outer-top, outer-bottom (chamfered in), inner-top, inner-bottom, soffit-outer
    rings = ((outset + thick, z_top),
             (outset + thick - chamfer, z_top - depth + chamfer),
             (outset, z_top),
             (outset, z_top - depth),
             (outset + thick - chamfer, z_top - depth))
    for off, z in rings:
        for i in range(m):
            verts.append((poly[i][0] + nrm[i][0] * off, poly[i][1] + nrm[i][1] * off, z))
    faces = []
    OT, OB, IT, IB, SO = 0, m, 2 * m, 3 * m, 4 * m
    skip = skip or set()
    for i in range(m):
        j = (i + 1) % m
        if i in skip or j in skip:
            continue
        faces.append((OB + i, OB + j, OT + j, OT + i))      # outer wall
        faces.append((OT + i, OT + j, IT + j, IT + i))      # top
        faces.append((SO + i, SO + j, OB + j, OB + i))      # chamfer
        faces.append((IB + i, IB + j, SO + j, SO + i))      # soffit
        if inner:
            faces.append((IT + i, IT + j, IB + j, IB + i))  # inner wall
    if skip:  # cap the two open ends of the arc
        ends = [i for i in range(m) if (i in skip) != ((i + 1) % m in skip)]
        for i in ends:
            if i in skip:
                i = (i + 1) % m
            faces.append((OT + i, OB + i, SO + i, IB + i))
            faces.append((OT + i, IB + i, IT + i))
    return verts, faces


def wall_strip(poly_a, za, poly_b, zb, inset=0.0):
    """Ruled surface between two outlines (same point count). Outward normals for CCW."""
    pa = _orient_ccw(poly_a)
    pb = _orient_ccw(poly_b)
    # keep correspondence: if reversal happened for one, it happened for both since same winding
    m = len(pa)
    na, _ = band_data(pa, 0, 0)
    nb, _ = band_data(pb, 0, 0)
    verts = []
    for i in range(m):
        verts.append((pa[i][0] - na[i][0] * inset, pa[i][1] - na[i][1] * inset, za))
    for i in range(m):
        verts.append((pb[i][0] - nb[i][0] * inset, pb[i][1] - nb[i][1] * inset, zb))
    faces = [(i, (i + 1) % m, m + (i + 1) % m, m + i) for i in range(m)]
    return verts, faces


def prism(A, B, up, w, h):
    """Rectangular prism sweeping A->B, section w (across) x h (along `up`)."""
    A, B = Vector(A), Vector(B)
    d = (B - A)
    d.normalize()
    up = Vector(up)
    r = d.cross(up)
    if r.length < 1e-6:
        r = d.cross(Vector((1, 0, 0)))
    r.normalize()
    u = r.cross(d)
    u.normalize()
    pts = []
    for P0 in (A, B):
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            pts.append(P0 + r * (sx * w / 2) + u * (sy * h / 2))
    faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return [tuple(p) for p in pts], faces


def merge(parts):
    v, f = [], []
    for pv_, pf in parts:
        o = len(v)
        v += pv_
        f += [tuple(i + o for i in face) for face in pf]
    return v, f


# ---------------------------------------------------------------- component builders

def build_core(M, mats, coll):
    objs = []
    top = M.z[-1] if "open_crown" in M.P["roof"] else M.z_roof  # the open storey is frame only
    for name, poly in M.core_polys().items():
        v, f = slab_data(poly, [], 0.0, top)
        objs.append(new_obj(f"CURV_Core_{name}", v, f, mats["core"], coll))
    return objs


def build_atrium(M, mats, coll):
    P = M.P["atrium"]
    zb = M.z[pv(P, "base_level")]
    zt = min(zb + pv(P, "height_m"), M.z_roof - 1.0)  # in v5 this stands 2 m above the roof slab, as a skylight
    print(f"atrium: base z={zb:.1f} top z={zt:.1f} (nominal height {pv(P, 'height_m')} capped by roof)")
    poly = M.atrium_poly()
    # glass walls (inward normal toward void is irrelevant for double-sided glass)
    pa = poly
    v, f = wall_strip(pa, zb, pa, zt)
    objs = [new_obj("CURV_Atrium_Shaft", v, f, mats["glass"], coll, smooth=True)]
    if "open_crown" in M.P["roof"]:  # skylight over the void, visible through the crown
        v, f = slab_data(poly, [], zt - 0.1, zt)
        objs.append(new_obj("CURV_Atrium_Skylight", v, f, mats["roof"], coll))
    # atrium floor slab at base + roof cap frame
    v, f = slab_data(poly, [], zb - 0.4, zb)
    objs.append(new_obj("CURV_Atrium_Floor", v, f, mats["slab"], coll))
    return objs


def plate_holes(M):
    return [M.atrium_poly()] + list(M.core_polys().values())


def build_plates(M, mats, coll, levels=None):
    objs = []
    holes = plate_holes(M)
    for k in (levels if levels is not None else range(M.n_levels)):
        t = M.t(k)
        outer = M.outline_inset(t, -pv(M.P, "plate", "slab_edge_outset_m"))
        z1 = M.z[k]
        closed = k == M.n_levels - 1 and "open_crown" in M.P["roof"]  # core ends below: only the atrium is open
        v, f = slab_data(outer, [M.atrium_poly()] if closed else holes, z1 - M.slab_t, z1)
        objs.append(new_obj(f"CURV_Plate_{k:03d}", v, f, mats["slab"], coll))
    return objs


def build_exoskeleton(M, mats, coll):
    E = M.P["exoskeleton"]
    depth = pv(E, "ring_beam_depth_m")
    outset = pv(E, "ring_beam_outset_m")
    thick = pv(E, "ring_beam_thick_m") if "ring_beam_thick_m" in E else 0.3
    cham = pv(E, "ring_beam_chamfer_m") if "ring_beam_chamfer_m" in E else 0.0
    m_out = pv(E, "member_outset_m") if "member_outset_m" in E else 0.15
    sec_w, sec_h = pv(E, "member_section_m")
    crown = pv(M.P["roof"], "crown_depth_m") if "crown_depth_m" in M.P["roof"] else depth
    spine = M.spine_indices()
    cols = [i for i in M.column_indices() if i not in spine]
    fins = set()
    if "tip_fin_depth_m" in E:
        for a, b in E["glazed_tips_deg"]["value"]:
            fins |= {M._index_at(a), M._index_at(b)}
    objs = []
    # Ring beams on every plate edge, the top one deepened into a crown.
    for k in range(M.n_levels):
        t = M.t(k)
        outer = M.outline_at(t)
        d = crown if k == M.n_levels - 1 and "open_crown" not in M.P["roof"] else depth
        # inner walls face the core and are never seen, except where the open crown shows the far side
        v, f = ring_beam(outer, M.z[k], d, outset, thick, cham, spine, inner=k == M.n_levels - 1)
        objs.append(new_obj(f"CURV_Frame_Ring_{k:03d}", v, f, mats["frame"], coll))
    # Columns: one outline index carried from plate k to plate k+1, so the twist
    # leans every member - the fan that the massing diagram is named for.
    for k in range(M.n_levels - 1):
        t0, t1 = M.t(k), M.t(k + 1)
        o0, o1 = M.outline_at(t0), M.outline_at(t1)
        nrm0, _ = band_data(o0, 0, 0)
        nrm1, _ = band_data(o1, 0, 0)
        parts = []
        for i in cols:
            off = outset + m_out
            a = (o0[i][0] + nrm0[i][0] * off, o0[i][1] + nrm0[i][1] * off, M.z[k] - depth * 0.5)
            b = (o1[i][0] + nrm1[i][0] * off, o1[i][1] + nrm1[i][1] * off, M.z[k + 1] - depth * 0.5)
            up = (nrm0[i][0], nrm0[i][1], 0.0)  # section "up" = radial so member is deeper radially
            # chamfered_shaft takes (tangential width, radial depth)
            deep = pv(E, "tip_fin_depth_m") if i in fins else sec_h
            parts.append(chamfered_shaft(a, b, up, sec_w, deep, pv(E, "edge_chamfer_m")))
        v, f = merge(parts)
        objs.append(new_obj(f"CURV_Frame_Members_{k:03d}", v, f, mats["frame"], coll))
    opening = M.P["roof"].get("open_crown")
    if opening:  # one open storey of frame above the roof slab
        top = M.n_levels - 1
        zt = M.z[top] + opening["value"]["height_m"]
        o1 = M.outline_at(M.t(top))
        nrm, _ = band_data(o1, 0, 0)
        v, f = ring_beam(o1, zt, crown, outset, thick, cham, spine)
        objs.append(new_obj(f"CURV_Frame_Ring_{top + 1:03d}", v, f, mats["frame"], coll))
        parts = []
        for i in cols:
            x, y = o1[i][0] + nrm[i][0] * (outset + m_out), o1[i][1] + nrm[i][1] * (outset + m_out)
            parts.append(chamfered_shaft((x, y, M.z[top] - depth * 0.5), (x, y, zt - crown * 0.5),
                                         (nrm[i][0], nrm[i][1], 0.0), sec_w,
                                         pv(E, "tip_fin_depth_m") if i in fins else sec_h, pv(E, "edge_chamfer_m")))
        v, f = merge(parts)
        objs.append(new_obj(f"CURV_Frame_Members_{top:03d}", v, f, mats["frame"], coll))
    return objs


def build_feature_band(M, mats, coll):
    """The dark refuge band visible about two thirds up in c001.

    One storey of louvred dark metal in place of glass. The floor it sits on is
    low-confidence: the reference is a distant three-quarter view.
    """
    F = M.P.get("feature_band") or {}
    if not F.get("enabled"):
        return []
    k = int(pv(F, "approx_floor"))
    if not 1 <= k < M.n_levels - 1:
        return []
    inset = F.get("inset_m", 0.18)
    o0 = M.outline_inset(M.t(k), inset)
    o1 = M.outline_inset(M.t(k + 1), inset)
    parts = [wall_strip(o0, M.z[k] - M.slab_t, o1, M.z[k + 1] - M.slab_t)]
    n = int(F.get("louvres", 7))
    for i in range(n):
        u = (i + 0.5) / n
        za = M.z[k] + (M.z[k + 1] - M.z[k]) * u
        oa = M.outline_inset(M.t(k) + (M.t(k + 1) - M.t(k)) * u, inset - 0.26)
        ob = M.outline_inset(M.t(k) + (M.t(k + 1) - M.t(k)) * u, inset)
        parts.append(wall_strip(oa, za, ob, za - 0.16))
    v, f = merge(parts)
    return [new_obj(f"CURV_Frame_RefugeBand_{k:03d}", v, f, mats["frame_dark"], coll, smooth=True)]


def build_glass(M, mats, coll):
    inset = pv(M.P["glass"], "inset_behind_frame_m")
    F = M.P.get("feature_band") or {}
    band = int(pv(F, "approx_floor")) if F.get("enabled") else -1
    objs = []
    for k in range(M.n_levels - 1):
        if k == band:
            continue
        o0, o1 = M.outline_at(M.t(k)), M.outline_at(M.t(k + 1))
        v, f = wall_strip(o0, M.z[k], o1, M.z[k + 1] - M.slab_t, inset)
        objs.append(new_obj(f"CURV_Glass_{k:03d}", v, f, mats["glass"], coll, smooth=True))
    return objs


def chamfered_shaft(A, B, up, w, h, c):
    """Prism with its four long arrises chamfered and no end caps (the ends sit inside ring beams)."""
    A, B = Vector(A), Vector(B)
    d = (B - A).normalized()
    r = d.cross(Vector(up)).normalized()
    u = r.cross(d).normalized()
    x, y = w / 2, h / 2
    ring = ((-x + c, -y), (x - c, -y), (x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c))
    pts = [P + r * sx + u * sy for P in (A, B) for sx, sy in ring]
    return pts, [(i, 8 + i, 8 + (i + 1) % 8, (i + 1) % 8) for i in range(8)]


def _on_ray(poly, ang):
    """Point where the ray from the world origin at `ang` crosses the closed outline."""
    d = Vector((math.cos(ang), math.sin(ang)))
    for i in range(len(poly)):
        a, b = Vector(poly[i - 1]), Vector(poly[i])
        e = b - a
        den = d.x * e.y - d.y * e.x
        if abs(den) < 1e-9:
            continue
        r = (a.x * e.y - a.y * e.x) / den
        u = (a.x * d.y - a.y * d.x) / den
        if r > 0 and 0.0 <= u <= 1.0:
            return d * r
    return None


def build_mullions(M, mats, coll):
    """Projecting aluminium mullions and one transom per storey on the vision glass.

    The web glass shader draws its grid at constant plan angle (arc = angle * 28 m, lines at
    0.725 + 1.45 k in three.js space), so the real profiles sit on the same angles. three.js
    z is Blender -Y, hence the negated angle.
    """
    G_ = M.P["glass"]
    w, depth = pv(G_, "mullion_width_m"), pv(G_, "mullion_depth_m")
    head = pv(G_, "transom_above_slab_m")
    inset = pv(G_, "inset_behind_frame_m")
    spacing = pv(M.P["exoskeleton"], "mullion_spacing_m")
    radius = 28.0
    angles = []
    n = int(math.pi * radius / spacing) + 1
    for i in range(-n, n + 1):
        a = (spacing * 0.5 + spacing * i) / radius
        if -math.pi < a <= math.pi:
            angles.append(-a)
    F = M.P.get("feature_band") or {}
    band = int(pv(F, "approx_floor")) if F.get("enabled") else -1
    objs = []
    for k in range(M.n_levels - 1):
        if k == band:
            continue
        o0, o1 = M.outline_inset(M.t(k), inset), M.outline_inset(M.t(k + 1), inset)
        z0, z1 = M.z[k], M.z[k + 1] - M.slab_t
        verts, faces, pts = [], [], []
        for ang in angles:
            a, b = _on_ray(o0, ang), _on_ray(o1, ang)
            if a is None or b is None:
                continue
            out = Vector((math.cos(ang), math.sin(ang), 0.0))
            side = Vector((-out.y, out.x, 0.0)) * (w / 2)
            base = len(verts)
            for p, z in ((a, z0), (b, z1)):
                c = Vector((p.x, p.y, z))
                verts += [c - side, c - side + out * depth, c + side + out * depth, c + side]
            # front and two returns only: the back face sits on the glass
            for i0, i1 in ((0, 1), (1, 2), (2, 3)):
                faces.append((base + i1, base + i0, base + 4 + i0, base + 4 + i1))
            u = (head) / (z1 - z0)
            pts.append(a.lerp(b, u))
        if len(pts) > 2:
            zt = z0 + head
            for i in range(len(pts)):
                a, b = pts[i - 1], pts[i]
                A, B = Vector((a.x, a.y, zt)), Vector((b.x, b.y, zt))
                pv_, pf = prism(A + A.xy.to_3d().normalized() * depth * 0.3,
                                B + B.xy.to_3d().normalized() * depth * 0.3, (0, 0, 1), depth * 0.6, w)
                base = len(verts)
                verts += [Vector(p) for p in pv_]
                faces += [tuple(i + base for i in f) for n, f in enumerate(pf) if n in (2, 5)]  # soffit and front: no end caps (they butt), back on the glass, top unseen from the ground
        objs.append(new_obj(f"CURV_Frame_Mullions_{k:03d}", verts, faces, mats["mullion"], coll))
    return objs


def build_roof_plant(M, mats, coll):
    """Packaged HVAC units with fan cowls on the roof, south of the plant screen."""
    n = int(pv(M.P["roof"], "hvac_units"))
    z = M.z[M.n_levels - 1]
    casing, cowls = [], []
    for i in range(n):
        cx = -12.0 + 8.0 * (i % 2)
        cy = -14.0 - 4.6 * (i // 2)
        p0, p1 = M.xform((cx - 2.2, cy), 1.0), M.xform((cx + 2.2, cy), 1.0)
        casing.append(prism((p0[0], p0[1], z + 1.1), (p1[0], p1[1], z + 1.1), (0, 0, 1), 2.6, 1.6))
        for dx in (-1.1, 1.1):
            c = M.xform((cx + dx, cy), 1.0)
            ring = [(c[0] + 0.8 * math.cos(j * math.tau / 12), c[1] + 0.8 * math.sin(j * math.tau / 12)) for j in range(12)]
            cowls.append(slab_data(ring, [], z + 1.9, z + 2.25))
    v, f = merge(casing)
    a = chamfer_edges(new_obj("CURV_Roof_Plant", v, f, mats["roof"], coll), pv(M.P["exoskeleton"], "edge_chamfer_m"))
    v, f = merge(cowls)
    b = new_obj("CURV_Roof_PlantCowls", v, f, mats["frame_dark"], coll)
    return [a, b]


def build_roof(M, mats, coll):
    t = 1.0
    outer = M.outline_at(t)
    z = M.z[M.n_levels - 1]
    R = M.P["roof"]
    objs = []
    ph = pv(R, "parapet_height_m")
    v, f = ring_beam(outer, z + ph, ph, -0.25, thick=0.25)
    objs.append(new_obj("CURV_Roof_Parapet", v, f, mats["roof"], coll))
    # plant screen: louvred box above core zone, rotated with top plate
    sh = R["plant_screen_height_m"]
    cx, cy = M.xform((-4.0, 0.0), t)
    w, d = 10.0, 22.0
    parts = []
    n_louv = 14
    for i in range(n_louv):
        y = -d / 2 + d * i / (n_louv - 1)
        p0 = M.xform((-4.0 - w / 2, y), t)
        p1 = M.xform((-4.0 + w / 2, y), t)
        parts.append(prism((p0[0], p0[1], z + 0.3), (p1[0], p1[1], z + 0.3), (0, 0, 1), 0.1, sh))
    # frame posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            p = M.xform((-4.0 + sx * w / 2, sy * d / 2), t)
            parts.append(prism((p[0], p[1], z), (p[0], p[1], z + sh), (1, 0, 0), 0.3, 0.3))
    v, f = merge(parts)
    objs.append(new_obj("CURV_Roof_PlantScreen", v, f, mats["frame_dark"], coll))
    return objs


def build_podium(M, mats, coll):
    Pd = M.P["podium"]
    ex, ey = Pd["ground_slab_extent_m"]
    objs = []
    # ground paving pad
    pad = [(-ex / 2, -ey / 2), (ex / 2, -ey / 2), (ex / 2, ey / 2), (-ex / 2, ey / 2)]
    v, f = slab_data(pad, [], -0.4, -0.02)
    objs.append(new_obj("CURV_Podium_Pad", v, f, mats["paving"], coll))
    # basements (below grade, footprint = ground plate outline, fixed)
    outline = M.outline_at(0.0)
    bh = M.P["levels"]["basements"]["basement_height_m"]
    for b in range(1, pv(M.P, "levels", "basements") + 1):
        z1 = -bh * (b - 1) - 0.5
        v, f = slab_data(outline, [M.atrium_poly()], z1 - M.slab_t, z1)
        objs.append(new_obj(f"CURV_Basement_{b}", v, f, mats["slab"], coll))
    # drop-off canopy on east side
    if Pd.get("dropoff_canopy"):
        x0 = M.wE * 0.75
        can = [(x0, -14), (x0 + 12, -10), (x0 + 12, 10), (x0, 14)]
        v, f = slab_data(can, [], M.gh - 0.8, M.gh - 0.4)
        objs.append(new_obj("CURV_Podium_Canopy", v, f, mats["frame"], coll))
        # slender columns
        parts = []
        for (px, py) in ((x0 + 12, -10), (x0 + 12, 0), (x0 + 12, 10)):
            parts.append(prism((px, py, 0), (px, py, M.gh - 0.8), (1, 0, 0), 0.4, 0.4))
        v, f = merge(parts)
        objs.append(new_obj("CURV_Podium_CanopyColumns", v, f, mats["frame_dark"], coll))
        # entrance portal (accent)
        parts = [prism((x0 - 6, -4, 0), (x0 - 6, -4, M.gh - 0.8), (1, 0, 0), 0.5, 0.5),
                 prism((x0 - 6, 4, 0), (x0 - 6, 4, M.gh - 0.8), (1, 0, 0), 0.5, 0.5),
                 prism((x0 - 6, -4, M.gh - 1.2), (x0 - 6, 4, M.gh - 1.2), (0, 0, 1), 0.5, 0.8)]
        v, f = merge(parts)
        objs.append(new_obj("CURV_Podium_Portal", v, f, mats["accent"], coll))
    objs += build_sculpture(M, mats, coll)
    # vehicle ramp (basement access) north-east
    rl = Pd["ramp_length_m"]
    rx = M.wE * 0.6
    ramp = [(rx, 20), (rx + 6, 20), (rx + 6, 20 + rl), (rx, 20 + rl)]
    v, f = slab_data(ramp, [], -0.8, -0.05)
    # tilt ramp: lower far end
    v = [(x, y, z - (3.0 * (y - 20) / rl)) for (x, y, z) in v]
    objs.append(new_obj("CURV_Podium_Ramp", v, f, mats["paving"], coll))
    return objs


def build_sculpture(M, mats, coll):
    """Drop-off sculpture.

    INI's text and c028 both confirm a flowing silver sculpture stands at the
    drop-off, but c028 does not resolve its form, so this swept ribbon is OUR
    estimate of a flowing form at the published size - not a reconstruction.
    It echoes the tower's own twist, which is the one thing the reference does show.
    """
    E = M.P.get("entrance") or {}
    if "sculpture" not in E or not pv(E, "sculpture"):
        return []
    H = E.get("sculpture_height_m", 7.5)
    R = E.get("sculpture_radius_m", 4.2)
    cx = M.wE * 0.75 - 13.0
    cy = 0.0
    n, w0 = 48, 1.9
    verts, faces = [], []
    for i in range(n + 1):
        u = i / n
        a = math.radians(-120 + 300 * u)          # ribbon sweeps three quarters of a turn
        r = R * (0.42 + 0.58 * math.sin(math.pi * (0.18 + 0.82 * u)))
        z = H * (u ** 0.82)
        tw = math.radians(20 + 150 * u)           # the section rolls as it climbs
        w = w0 * (1.0 - 0.45 * u)
        px, py = cx + r * math.cos(a), cy + r * math.sin(a)
        ux, uy, uz = -math.sin(a) * math.cos(tw), math.cos(a) * math.cos(tw), math.sin(tw)
        for sgn in (-1, 1):
            verts.append((px + ux * w / 2 * sgn, py + uy * w / 2 * sgn, z + uz * w / 2 * sgn))
    for i in range(n):
        a0, b0 = i * 2, i * 2 + 1
        a1, b1 = a0 + 2, b0 + 2
        faces.append((a0, a1, b1, b0))
        faces.append((b0, b1, a1, a0))            # ribbon is read from both sides
    return [new_obj("CURV_Sculpture", verts, faces, mats["sculpture"], coll, smooth=True)]


def build_environment(M, mats, coll):
    objs = []
    big = 600.0
    g = [(-big, -big), (big, -big), (big, big), (-big, big)]
    v, f = slab_data(g, [], -0.6, -0.5)
    objs.append(new_obj("CURV_Env_Ground", v, f, mats["ground"], coll))
    # access road ribbon along west (curved side) -- schematic, from ground plan
    road = [(-60, -300), (-40, -300), (-40, 300), (-60, 300)]
    v, f = slab_data(road, [], -0.5, -0.45)
    objs.append(new_obj("CURV_Env_Road", v, f, mats["road"], coll))
    return objs
