"""Cycles architectural-visualisation benchmark for the CURV tower.

Imports a CURV GLB unchanged (no geometry edits), builds a physically plausible sun/sky, an OSM-derived
site (roads, footways, neighbouring footprints from web/src/site/site_data.json) and renders the fixed
cameras from modeling/benchmark/cameras.json, so the same viewpoints can be compared with the Three.js
renderer (web/tools/cams.mjs --set=benchmark).

Usage (headless):
  Blender -b --factory-startup --python modeling/scripts/cycles_benchmark.py -- \
      --glb web/public/models/curv.glb --out deliverables/exterior-realism/benchmark/before \
      --views hero,glass_close --tod day --samples 256 --scale 1.0 --device GPU

Coordinates: three.js (x east, y up, z south) -> Blender (x, -z, y). Sun azimuth is compass degrees
(clockwise from north); Cycles' Sky Texture sun_rotation equals the compass azimuth (calibrated).
"""
import argparse, json, math, os, sys, time
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", default=os.path.join(ROOT, "web/public/models/curv.glb"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--cameras", default=os.path.join(ROOT, "modeling/benchmark/cameras.json"))
    ap.add_argument("--site", default=os.path.join(ROOT, "web/src/site/site_data.json"))
    ap.add_argument("--views", default="")
    ap.add_argument("--tod", default="day")
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--scale", type=float, default=1.0, help="1.0 = 3840x2400")
    ap.add_argument("--device", default="GPU", choices=["GPU", "CPU"])
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--tone", default="AgX")
    ap.add_argument("--exposure", type=float, default=-4.0, help="physical sky is very bright; -4 EV is a sunny-16 style exposure")
    ap.add_argument("--no-context", action="store_true")
    ap.add_argument("--save-blend", default="")
    return ap.parse_args(argv)


def b(p):
    """three.js (x, y, z) -> Blender (x, -z, y)."""
    return Vector((p[0], -p[2], p[1]))


# --------------------------------------------------------------------------- materials
def principled(name, base, rough=0.5, metal=0.0, **kw):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes["Principled BSDF"]
    n.inputs["Base Color"].default_value = (*base, 1)
    n.inputs["Roughness"].default_value = rough
    n.inputs["Metallic"].default_value = metal
    for k, v in kw.items():
        n.inputs[k.replace("_", " ")].default_value = v
    return m, n


def add_noise_bump(m, scale=40.0, strength=0.06, detail=8.0, rough_vary=0.0, rough_node=None):
    nt = m.node_tree
    n = nt.nodes
    bsdf = n["Principled BSDF"]
    tc = n.new("ShaderNodeTexCoord")
    mp = n.new("ShaderNodeMapping")
    nz = n.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = detail
    bm = n.new("ShaderNodeBump")
    bm.inputs["Strength"].default_value = strength
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], bm.inputs["Height"])
    nt.links.new(bm.outputs["Normal"], bsdf.inputs["Normal"])
    return nz


def mat_concrete(name, base, rough):
    m, bsdf = principled(name, base, rough)
    nt = m.node_tree
    n = nt.nodes
    tc = n.new("ShaderNodeTexCoord")
    nz = n.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 3.0
    nz.inputs["Detail"].default_value = 6.0
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*[c * 0.88 for c in base], 1)
    ramp.color_ramp.elements[1].color = (*[min(1, c * 1.06) for c in base], 1)
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    add_noise_bump(m, scale=90.0, strength=0.05)
    return m


def mat_curtain_wall():
    """Thin coated architectural glass: transparent tinted transmission mixed with a Fresnel-weighted
    glossy coating. No refraction (thin sheet), so interior is seen undistorted."""
    m = bpy.data.materials.new("CURV_Glass")
    m.use_nodes = True
    nt = m.node_tree
    n = nt.nodes
    for x in list(n):
        n.remove(x)
    out = n.new("ShaderNodeOutputMaterial")
    tr = n.new("ShaderNodeBsdfTransparent")
    tint = n.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.blend_type = "MULTIPLY"
    tint.inputs[0].default_value = 1.0
    tint.inputs[6].default_value = (1, 1, 1, 1)
    tint.inputs[7].default_value = (0.11, 0.17, 0.21, 1)  # low-e blue-grey, ~15 percent transmission of the interior
    gl = n.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.03
    gl.inputs["Color"].default_value = (0.92, 0.95, 0.98, 1)
    fr = n.new("ShaderNodeFresnel")
    fr.inputs["IOR"].default_value = 1.52
    # coating lifts normal-incidence reflectance from 4 percent to about 22 percent, Fresnel still rules grazing
    mathf = n.new("ShaderNodeMath")
    mathf.operation = "MULTIPLY_ADD"
    mathf.inputs[1].default_value = 0.78
    mathf.inputs[2].default_value = 0.18
    mathf.use_clamp = True
    mx = n.new("ShaderNodeMixShader")
    nt.links.new(fr.outputs[0], mathf.inputs[0])
    nt.links.new(mathf.outputs[0], mx.inputs[0])
    nt.links.new(tint.outputs[2], tr.inputs[0])
    nt.links.new(tr.outputs[0], mx.inputs[1])
    nt.links.new(gl.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs[0])
    return m


def build_materials():
    M = {}
    M["CURV_Glass"] = mat_curtain_wall()
    M["CURV_Frame_White"] = mat_concrete("CURV_Frame_White", (0.80, 0.80, 0.78), 0.55)
    M["CURV_Frame_DarkMetal"], _ = principled("CURV_Frame_DarkMetal", (0.045, 0.048, 0.055), 0.42, 1.0)
    M["CURV_Slab"] = mat_concrete("CURV_Slab", (0.48, 0.47, 0.45), 0.85)
    M["CURV_Core"] = mat_concrete("CURV_Core", (0.42, 0.41, 0.39), 0.85)
    M["CURV_Roof"] = mat_concrete("CURV_Roof", (0.55, 0.55, 0.53), 0.8)
    M["CURV_Paving"] = mat_concrete("CURV_Paving", (0.38, 0.36, 0.33), 0.8)
    M["CURV_Accent_Warm"], _ = principled("CURV_Accent_Warm", (0.60, 0.20, 0.04), 0.5)
    M["CURV_Sculpture"], _ = principled("CURV_Sculpture", (0.70, 0.72, 0.75), 0.2, 1.0)
    return M


def mat_asphalt():
    m, bsdf = principled("ASPHALT", (0.045, 0.045, 0.048), 0.88)
    add_noise_bump(m, scale=220.0, strength=0.12, detail=10)
    return m


def mat_footway():
    return mat_concrete("FOOTWAY", (0.50, 0.47, 0.42), 0.82)


def mat_plot_ground():
    return mat_concrete("PLOT_GROUND", (0.42, 0.37, 0.28), 0.95)


def mat_scrub():
    m, bsdf = principled("SCRUB_GROUND", (0.30, 0.25, 0.16), 0.97)
    add_noise_bump(m, scale=14.0, strength=0.2)
    return m


def mat_neighbour():
    """Concrete band plus dark glazing, stripes by world height (3.6 m floors), windows by wall run."""
    m = bpy.data.materials.new("NEIGHBOUR")
    m.use_nodes = True
    nt = m.node_tree
    n = nt.nodes
    bsdf = n["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.2
    tc = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    # floor stripes from object-space z (footprint meshes are built in world space)
    mz = n.new("ShaderNodeMath"); mz.operation = "MULTIPLY"; mz.inputs[1].default_value = 1.0 / 3.6
    nt.links.new(sep.outputs[2], mz.inputs[0])
    fz = n.new("ShaderNodeMath"); fz.operation = "FRACT"
    nt.links.new(mz.outputs[0], fz.inputs[0])
    st = n.new("ShaderNodeMath"); st.operation = "LESS_THAN"; st.inputs[1].default_value = 0.72
    nt.links.new(fz.outputs[0], st.inputs[0])
    # wall run (x+y) in 3 m bays
    ad = n.new("ShaderNodeMath"); ad.operation = "ADD"
    nt.links.new(sep.outputs[0], ad.inputs[0]); nt.links.new(sep.outputs[1], ad.inputs[1])
    mb = n.new("ShaderNodeMath"); mb.operation = "MULTIPLY"; mb.inputs[1].default_value = 1.0 / 3.0
    nt.links.new(ad.outputs[0], mb.inputs[0])
    fb = n.new("ShaderNodeMath"); fb.operation = "FRACT"
    nt.links.new(mb.outputs[0], fb.inputs[0])
    sb = n.new("ShaderNodeMath"); sb.operation = "LESS_THAN"; sb.inputs[1].default_value = 0.8
    nt.links.new(fb.outputs[0], sb.inputs[0])
    win = n.new("ShaderNodeMath"); win.operation = "MULTIPLY"
    nt.links.new(st.outputs[0], win.inputs[0]); nt.links.new(sb.outputs[0], win.inputs[1])
    mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"
    mix.inputs[6].default_value = (0.62, 0.60, 0.56, 1)   # concrete
    mix.inputs[7].default_value = (0.05, 0.08, 0.11, 1)   # glass
    nt.links.new(win.outputs[0], mix.inputs[0])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    rr = n.new("ShaderNodeMapRange"); rr.inputs[3].default_value = 0.75; rr.inputs[4].default_value = 0.08
    nt.links.new(win.outputs[0], rr.inputs[0])
    nt.links.new(rr.outputs[0], bsdf.inputs["Roughness"])
    return m


# --------------------------------------------------------------------------- site
def mesh_from(name, verts, faces, mat, coll):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def build_site(site_path, coll):
    d = json.load(open(site_path))
    asph, foot, nb = mat_asphalt(), mat_footway(), mat_neighbour()
    ground = mat_scrub()
    # big ground plane, slightly below roads
    R = 4000
    mesh_from("GROUND", [(-R, -R, -0.35), (R, -R, -0.35), (R, R, -0.35), (-R, R, -0.35)], [(0, 1, 2, 3)], ground, coll)
    # plot (tower site) ground: footprint of the keep-clear rectangle, paving
    pg = mat_plot_ground()
    # keep it simple: a plaza rectangle around the tower from network.ts PLOT constants (x -60..42, z -56..68)
    z0, z1, x0, x1 = -56, 68, -60, 42
    mesh_from("PLOT", [(x0, -z0, -0.05), (x1, -z0, -0.05), (x1, -z1, -0.05), (x0, -z1, -0.05)], [(0, 1, 2, 3)], pg, coll)
    # roads: ribbons along polylines (three z -> blender -z)
    vr, fr, vf, ff = [], [], [], []
    for r in d["roads"]:
        pts = r["pts"]
        if len(pts) < 2 or r["cls"] in ("track", "construction"):
            continue
        w = (r["width"] if r["cls"] != "footway" else 2.0) / 2.0
        sw = r.get("sidewalk", 0) or 0
        P = [(p[0], -p[1]) for p in pts]
        L, Rr = [], []
        for i, p in enumerate(P):
            a = P[max(i - 1, 0)]; c = P[min(i + 1, len(P) - 1)]
            tx, ty = c[0] - a[0], c[1] - a[1]
            l = math.hypot(tx, ty) or 1
            nx, ny = -ty / l, tx / l
            L.append((p[0] + nx * w, p[1] + ny * w)); Rr.append((p[0] - nx * w, p[1] - ny * w))
        tgtv, tgtf = (vf, ff) if r["cls"] == "footway" else (vr, fr)
        base = len(tgtv)
        zz = 0.02 if r["cls"] != "footway" else 0.04
        for i in range(len(P)):
            tgtv.append((*L[i], zz)); tgtv.append((*Rr[i], zz))
        for i in range(len(P) - 1):
            tgtf.append((base + 2 * i, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2))
        if sw and r["cls"] != "footway":
            # sidewalks as two flanking ribbons
            for sgn in (1, -1):
                bs = len(vf)
                for i in range(len(P)):
                    p = P[i]; a = P[max(i - 1, 0)]; c = P[min(i + 1, len(P) - 1)]
                    tx, ty = c[0] - a[0], c[1] - a[1]
                    l = math.hypot(tx, ty) or 1
                    nx, ny = -ty / l * sgn, tx / l * sgn
                    vf.append((p[0] + nx * w, p[1] + ny * w, 0.12)); vf.append((p[0] + nx * (w + sw), p[1] + ny * (w + sw), 0.12))
                for i in range(len(P) - 1):
                    ff.append((bs + 2 * i, bs + 2 * i + 1, bs + 2 * i + 3, bs + 2 * i + 2))
    mesh_from("ROADS", vr, fr, asph, coll)
    mesh_from("FOOTWAYS", vf, ff, foot, coll)
    # neighbouring footprints
    nb_count = 0
    for bd in d["buildings"]:
        pts = bd["pts"]
        if len(pts) < 3 or (abs(pts[0][0]) < 55 and abs(pts[0][1]) < 55):
            continue
        h = bd.get("height") or ((bd.get("levels") or 4) * 3.6)
        P = [(p[0], -p[1]) for p in pts]
        if P[0] == P[-1]:
            P = P[:-1]
        n = len(P)
        v = [(x, y, 0) for x, y in P] + [(x, y, h) for x, y in P]
        f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
        for i in range(n):
            f.append((i, (i + 1) % n, n + (i + 1) % n, n + i))
        mesh_from(f"NB_{bd['id']}", v, f, nb, coll)
        nb_count += 1
    return nb_count


# --------------------------------------------------------------------------- scene
def setup_world(sc, az, el):
    w = bpy.data.worlds.new("sky")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    sk = nt.nodes.new("ShaderNodeTexSky")
    sk.sky_type = "MULTIPLE_SCATTERING"
    sk.sun_elevation = math.radians(el)
    sk.sun_rotation = math.radians(az)
    sk.sun_size = math.radians(0.545)
    sk.sun_intensity = 1.0
    sk.air_density = 1.0
    sk.aerosol_density = 2.2   # Gujarat haze (dust/aerosol)
    sk.ozone_density = 1.0
    sk.altitude = 80.0
    nt.links.new(sk.outputs[0], bg.inputs[0])
    bg.inputs["Strength"].default_value = 1.0


def make_camera(sc, name, v, aspect, scale):
    p, t, fov = b(v["p"]), b(v["t"]), v["fov"]
    cd = bpy.data.cameras.new(name)
    cd.sensor_fit = "VERTICAL"
    cd.sensor_height = 24.0
    cd.lens = 12.0 / math.tan(math.radians(fov) / 2.0)
    cd.clip_start, cd.clip_end = 0.5, 20000
    co = bpy.data.objects.new(name, cd)
    co.location = p
    sc.collection.objects.link(co)
    co.rotation_euler = (t - p).to_track_quat("-Z", "Y").to_euler()
    return co


def main():
    a = parse()
    cams = json.load(open(a.cameras))
    tod = cams["time_of_day"][a.tod]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.glb))
    mats = build_materials()
    tri = 0
    for ob in list(bpy.data.objects):
        if ob.type != "MESH":
            continue
        tri += sum(len(p.vertices) - 2 for p in ob.data.polygons)
        for i, slot in enumerate(ob.material_slots):
            nm = slot.material.name.split(".")[0] if slot.material else ""
            if nm in mats:
                ob.data.materials[i] = mats[nm]
        ob.data.shade_smooth() if False else None
    coll = sc.collection
    nb = 0 if a.no_context else build_site(a.site, coll)
    setup_world(sc, tod["sun_az"], tod["sun_el"])

    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.samples = a.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.01
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.seed = a.seed
    cy.use_animated_seed = False
    cy.max_bounces = 24
    cy.transparent_max_bounces = 64
    cy.transmission_bounces = 24
    cy.glossy_bounces = 16
    cy.sample_clamp_indirect = 10.0
    prefs = bpy.context.preferences.addons["cycles"].preferences
    if a.device == "GPU":
        for t in ("METAL", "OPTIX", "CUDA", "HIP", "NONE"):
            try:
                prefs.compute_device_type = t
                break
            except TypeError:
                continue
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        cy.device = "GPU"
    else:
        cy.device = "CPU"
    sc.view_settings.view_transform = a.tone
    try:
        sc.view_settings.look = "None"
    except TypeError:
        pass
    sc.view_settings.exposure = a.exposure
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_depth = "16"
    ar = cams["aspect"]
    W = int(round(3840 * a.scale)); H = int(round(W * ar[1] / ar[0]))
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    os.makedirs(a.out, exist_ok=True)
    views = a.views.split(",") if a.views else list(cams["views"].keys())
    log = {"glb": a.glb, "tod": a.tod, "samples": a.samples, "res": [W, H], "tris_glb": tri, "neighbours": nb, "views": {}}
    for k in views:
        co = make_camera(sc, "CAM_" + k, cams["views"][k], ar, a.scale)
        sc.camera = co
        sc.render.filepath = os.path.join(a.out, f"cycles_{k}_{a.tod}.png")
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        log["views"][k] = round(time.time() - t0, 1)
        print(f"BENCH {k} {a.tod} {log['views'][k]}s -> {sc.render.filepath}", flush=True)
    json.dump(log, open(os.path.join(a.out, f"cycles_log_{a.tod}.json"), "w"), indent=1)
    if a.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=a.save_blend)


main()
