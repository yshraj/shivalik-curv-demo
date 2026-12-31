"""
Bake the CURV tower's occlusion and indirect (bounce) lightmaps with Cycles. V8.

Run headless, never against a live Blender session:

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python modeling/scripts/bake_lightmaps.py -- \
      --glb web/public/models/curv.glb --out-dir <scratch>/bake --tmp-glb <scratch>/bake/curv_lm_tmp.glb

What it does (geometry is never edited; only a second UV layer is added):
  1. Imports the SHIPPED curv.glb, the same file the browser loads for ?fx=none.
  2. Smart-projects each mesh into one UV layer, scales each object's UVs by its weight (the detail frame keeps
     density, hidden slab interiors take little texel space), and packs two atlases at fixed scale:
       atlas A = frame, dark band, glass shaft, roof (detail)     default 2048 px
       atlas B = slab, core, podium, sculpture (low detail)       default 1024 px
  3. Bakes three signals, all with NO direct sun (the app has four times of day):
       AO     Cycles AO bake, distance 3 m, not local-only             -> R, short-range contact darkening
       SKY    white Lambertian, uniform white world (radiance 1)       -> G, sky visibility incl. interreflection
       GROUND white Lambertian, world radiance 1 only below Z = 0      -> B, irradiance from the ground
     A white Lambertian under uniform radiance 1 renders 1.0, so every channel is already 0..1.
  4. Writes raw 8-bit RGB buffers, top row first (glTF orientation), gamma 2.2 encoded. Node converts them to WebP
     (scripts/make_lm_glb.mjs). The runtime decodes with pow(x, 2.2) and samples TEXCOORD_1 with flipY off.
  5. Recreates the nine CURV_* materials without images and exports an intermediate GLB to --tmp-glb
     (lightmap only, the reference for the normal check).
  6. Adds UV0 (per-face planar projection in world metres / tile size, UV_TILE below) and re-exports to
     --uv0-glb with UV0 first and the lightmap second, so the exporter writes TEXCOORD_0 and TEXCOORD_1.
     The lightmap values are copied unchanged. make_lm_glb.mjs Draco-compresses and checks the result.

Determinism: CPU, fixed 14 threads, seed 0, animated seed off, adaptive sampling off (see --threads). Two
identical runs were bit-identical on CPU in investigation 04; Metal GPU runs differed. Not tested: other
thread counts and adaptive sampling on CPU.
"""
import bpy
import bmesh
import math
import sys
import os
import argparse
import time

import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--glb", required=True)
    p.add_argument("--out-dir", required=True)
    p.add_argument("--tmp-glb", required=True)
    p.add_argument("--res-a", type=int, default=2048)
    p.add_argument("--res-b", type=int, default=1024)
    p.add_argument("--samples", type=int, default=256)
    p.add_argument("--ao-samples", type=int, default=128)
    p.add_argument("--ao-distance", type=float, default=3.0)
    p.add_argument("--gap-px", type=float, default=12.0)
    p.add_argument("--bake-margin-px", type=int, default=12)
    p.add_argument("--device", default="CPU", help="CPU is the reproducible choice; GPU (Metal) is not bit-stable")
    p.add_argument("--threads", type=int, default=14, help="fixed Cycles thread count for reproducible CPU bakes")
    p.add_argument("--uv0-glb", default=None, help="second export with UV0 added (TEXCOORD_0), lightmap second")
    p.add_argument("--only", default="", help="comma list of object-name prefixes (testing only)")
    p.add_argument("--passes", default="AO,SKY,GROUND")
    return p.parse_args(argv)


# Detail atlas A; everything else goes to the low-detail atlas B.
GROUP_A_PREFIXES = ("CURV_Frame_Members", "CURV_Frame_RefugeBand", "CURV_Atrium_Shaft", "CURV_Roof_Parapet")
# Narrow members: light is stored per vertex (see vertex_bake); the atlas is only the intermediate.
VERTEX_BAKED_PREFIXES = ("CURV_Frame_Members",)
# Relative texel weight: 1 = full density, slabs and core lower
WEIGHT = [
    # The runtime does not apply the bake to glass or the dark louvre band (bake.ts), so they get almost no
    # texel space. They still occlude their neighbours. This leaves atlas A to the narrow frame members.
    ("CURV_Atrium_Shaft", 0.01),
    ("CURV_Frame_RefugeBand", 0.02),
    ("CURV_Frame_Mullions", 0.01),  # not sampled at runtime
    ("CURV_Atrium_Floor", 0.35),   # slab interior, mostly hidden: little texel space
    ("CURV_Atrium_Skylight", 0.3),
    ("CURV_Core_N", 0.6),
    ("CURV_Roof_Parapet", 0.3),
    ("CURV_Podium_Ramp", 0.8),
]
# Material the runtime expects for each object (names are keys in web/src/tower.ts)
MATERIAL_BY_PREFIX = [
    ("CURV_Atrium_Floor", "CURV_Slab"), ("CURV_Atrium_Shaft", "CURV_Glass"), ("CURV_Atrium_Skylight", "CURV_Roof"),
    ("CURV_Core_N", "CURV_Core"),
    ("CURV_Frame_Mullions", "CURV_Mullion"),
    ("CURV_Frame_Members", "CURV_Frame_White"), ("CURV_Frame_RefugeBand", "CURV_Frame_DarkMetal"),
    ("CURV_Podium_Portal", "CURV_Accent_Warm"), ("CURV_Podium_Ramp", "CURV_Paving"),
    ("CURV_Roof_Parapet", "CURV_Roof"), ("CURV_Sculpture", "CURV_Sculpture"),
]


def group_of(name):
    return "A" if name.startswith(GROUP_A_PREFIXES) else "B"


def weight_of(name):
    for prefix, w in WEIGHT:
        if name.startswith(prefix):
            return w
    return 1.0


def material_name_of(name):
    for prefix, m in MATERIAL_BY_PREFIX:
        if name.startswith(prefix):
            return m
    raise SystemExit(f"no material mapping for {name}")


def uv_poly_area(pts):
    s = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return abs(s) * 0.5


def select_only(objs):
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def unwrap_and_weight(o):
    """Smart projection on a WELDED copy (glTF splits verts per face, which turns each quad into an island),
    UVs copied back to the original mesh by face and corner index, then scaled so UV area = world area * weight."""
    src = o.data
    tmp_me = src.copy()
    tmp = bpy.data.objects.new(o.name + "_weld", tmp_me)
    bpy.context.scene.collection.objects.link(tmp)
    bm = bmesh.new(); bm.from_mesh(tmp_me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(tmp_me); bm.free()
    select_only([tmp])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if len(tmp_me.polygons) != len(src.polygons):
        raise SystemExit(f"{o.name}: welding changed face count {len(src.polygons)} -> {len(tmp_me.polygons)}")
    tuv = tmp_me.uv_layers.active.data
    # copy UVs back: same face index, same corner order
    lay = src.uv_layers.new(name="Lightmap")
    for fi, poly in enumerate(src.polygons):
        tp = tmp_me.polygons[fi]
        if len(tp.loop_indices) != len(poly.loop_indices):
            raise SystemExit(f"{o.name}: face {fi} corner count changed")
        for k, li in enumerate(poly.loop_indices):
            lay.data[li].uv = tuv[tp.loop_indices[k]].uv
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(tmp_me)
    wa = sum(p.area for p in src.polygons)
    ua = sum(uv_poly_area([lay.data[li].uv for li in p.loop_indices]) for p in src.polygons)
    if ua <= 1e-12 or wa <= 1e-12:
        raise SystemExit(f"{o.name}: degenerate unwrap (wa={wa}, ua={ua})")
    s = math.sqrt(weight_of(o.name) * wa / ua)
    c = Vector((0.5, 0.5))
    select_only([o])
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(src)
    uvl = bm.loops.layers.uv.active
    for f in bm.faces:
        for l in f.loops:
            l[uvl].uv = (l[uvl].uv - c) * s + c
    bmesh.update_edit_mesh(src)
    bpy.ops.object.mode_set(mode="OBJECT")
    return wa, ua, s


def pack_group(objs, margin, label):
    if not objs:
        return
    select_only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=margin, margin_method="FRACTION", rotate=True, rotate_method="CARDINAL", scale=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"packed atlas {label}: {len(objs)} objects, margin {margin:.5f}")


ALBEDO = 0.5  # bake albedo; output is divided by ALBEDO so a fully open surface reads 1.0 (limits furnace clamping)


def make_bake_material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    dif = nt.nodes.new("ShaderNodeBsdfDiffuse")
    dif.inputs["Color"].default_value = (ALBEDO, ALBEDO, ALBEDO, 1.0)
    dif.inputs["Roughness"].default_value = 1.0
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(dif.outputs["BSDF"], out.inputs["Surface"])
    img = nt.nodes.new("ShaderNodeTexImage")
    img.name = "BakeTarget"
    return mat


def set_world(kind, ao_distance):
    w = bpy.data.worlds.new("Bake_" + kind)
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    if kind in ("GROUND", "SKY"):
        # strength 1 where the direction points below (GROUND, Z < 0) or above (SKY, Z > 0) the horizon
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        lt = nt.nodes.new("ShaderNodeMath")
        lt.operation = "LESS_THAN" if kind == "GROUND" else "GREATER_THAN"
        lt.inputs[1].default_value = 0.0
        nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
        nt.links.new(sep.outputs["Z"], lt.inputs[0])
        nt.links.new(lt.outputs["Value"], bg.inputs["Strength"])
    else:
        bg.inputs["Strength"].default_value = 1.0
    w.light_settings.distance = ao_distance
    return w


def bake_pass(kind, objs, image_of, args):
    scene = bpy.context.scene
    set_world("GROUND" if kind == "GROUND" else "SKY", args.ao_distance)  # AO uses the SKY world only for distance
    select_only(objs)
    for o in objs:
        nt = o.active_material.node_tree
        node = nt.nodes["BakeTarget"]
        node.image = image_of[o.name]
        nt.nodes.active = node
    scene.cycles.samples = args.ao_samples if kind == "AO" else args.samples
    t0 = time.time()
    # use_clear=False: the atlas images are created blank and shared by several objects. Clearing per object
    # is not what drops coverage (that was the UV packing); this keeps every object's texels in the shared image.
    bpy.ops.object.bake(type="AO" if kind == "AO" else "COMBINED", use_clear=False,
                        margin=args.bake_margin_px, margin_type="EXTEND")
    print(f"bake {kind}: {time.time() - t0:.1f}s")


def image_array(img):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[:, :, 0].copy()  # grayscale bakes: take R


def fill_uncovered(rgb, iters=96):
    """Push-pull style fill: texels the bake did not reach take the average of baked neighbours, so bilinear
    filtering at narrow islands does not mix in black. Coverage is any channel above 0."""
    cov = rgb.sum(-1) > 0.0
    rgb = rgb * cov[..., None]
    for _ in range(iters):
        if cov.all():
            break
        P = np.pad(rgb, ((1, 1), (1, 1), (0, 0)))
        C = np.pad(cov.astype(np.float32), 1)
        acc = np.zeros_like(rgb)
        cnt = np.zeros(cov.shape, np.float32)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                if dy == 1 and dx == 1:
                    continue
                acc += P[dy:dy + cov.shape[0], dx:dx + cov.shape[1]]
                cnt += C[dy:dy + cov.shape[0], dx:dx + cov.shape[1]]
        new = (~cov) & (cnt > 0)
        if not new.any():
            break
        rgb[new] = acc[new] / cnt[new][:, None]
        cov = cov | new
    return rgb, float(cov.mean())


def vertex_bake(o, rgb, radius=5.0):
    """Low-frequency light for the narrow frame members, stored per vertex as the attribute _BAKE (AO, sky, ground).

    A lightmap gives each member face a few texels, and overlapping boxes bake black there, so it renders as
    blotches. Instead: sample the atlas at each face centre, drop buried faces, and average over nearby faces
    that point the same way (area weighted, Gaussian falloff). `rgb` is linear, top row first."""
    me = o.data
    res = rgb.shape[0]
    uv = me.uv_layers["Lightmap"].data
    mw = o.matrix_world
    nrm = mw.to_3x3().normalized()
    centres, normals, values, weights = [], [], [], []
    for p in me.polygons:
        us = [uv[li].uv for li in p.loop_indices]
        u = sum(x[0] for x in us) / len(us)
        v = sum(x[1] for x in us) / len(us)
        val = rgb[min(res - 1, max(0, int((1.0 - v) * res))), min(res - 1, max(0, int(u * res)))]
        if val[1] + val[2] < 0.08:   # inside another box: never seen
            continue
        centres.append(mw @ p.center)
        normals.append(nrm @ p.normal)
        values.append(val)
        weights.append(p.area)
    tree = KDTree(len(centres))
    for i, c in enumerate(centres):
        tree.insert(c, i)
    tree.balance()
    normals = np.array(normals, np.float32)
    values = np.array(values, np.float32)
    weights = np.array(weights, np.float32)
    out = np.tile(np.array([1.0, 0.5, 0.5], np.float32), (len(me.vertices), 1))   # neutral
    vn = [nrm @ n.vector for n in me.vertex_normals]
    cache = {}
    for vi, vert in enumerate(me.vertices):
        co = mw @ vert.co
        n = vn[vi]
        key = (round(co.x, 1), round(co.y, 1), round(co.z, 1), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key not in cache:
            hits = tree.find_range(co, radius)
            if hits:
                idx = np.array([h[1] for h in hits])
                d = np.array([h[2] for h in hits], np.float32)
                facing = np.clip(normals[idx] @ np.array(n, np.float32), 0.0, 1.0) + 0.02
                w = weights[idx] * np.exp(-(d / (0.5 * radius)) ** 2) * facing
                cache[key] = (values[idx] * w[:, None]).sum(0) / max(float(w.sum()), 1e-9)
            else:
                cache[key] = out[vi]
        out[vi] = cache[key]
    attr = me.attributes.new("_BAKE", "FLOAT_VECTOR", "POINT")
    attr.data.foreach_set("vector", out.ravel())
    print(f"vertex bake {o.name}: {len(centres)} lit faces, mean {out.mean(0).round(3)}, sd {out.std(0).round(3)}")


# UV0 tile size per material, metres. A tile is the world size that one 0..1 repeat covers.
UV0_TILE = {"CURV_Slab": 4.0, "CURV_Core": 4.0, "CURV_Frame_White": 1.5, "CURV_Frame_DarkMetal": 1.0,
            "CURV_Glass": 3.0, "CURV_Paving": 2.0, "CURV_Accent_Warm": 2.0, "CURV_Roof": 4.0, "CURV_Sculpture": 2.0}


def add_uv0(objs):
    """Add UV0 as the first UV layer and keep the lightmap as the second. Corner order is unchanged, so positions,
    normals and the lightmap values are unchanged. UV0 is planar: each face projects onto the plane of its
    dominant normal axis, in world metres divided by the tile size. Seams fall where the projection changes,
    and the normal check (modeling/scripts/uv0_normal_diag.mjs) confirms the normals did not move."""
    for o in objs:
        me = o.data
        tile = UV0_TILE.get(material_name_of(o.name), 2.0)
        m = o.matrix_world
        nloops = len(me.loops)
        lm = [0.0] * (2 * nloops)
        me.uv_layers["Lightmap"].data.foreach_get("uv", lm)
        for uvl in list(me.uv_layers):
            me.uv_layers.remove(uvl)
        uv0 = [0.0] * (2 * nloops)
        for poly in me.polygons:
            n = (m.to_3x3() @ poly.normal).normalized()
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for li in poly.loop_indices:
                c = m @ me.vertices[me.loops[li].vertex_index].co
                if az >= ax and az >= ay:
                    u, v = c.x, c.y
                elif ax >= ay:
                    u, v = c.y, c.z
                else:
                    u, v = c.x, c.z
                uv0[2 * li], uv0[2 * li + 1] = u / tile, v / tile
        a = me.uv_layers.new(name="UV0")
        a.data.foreach_set("uv", uv0)
        b = me.uv_layers.new(name="Lightmap")
        b.data.foreach_set("uv", lm)
        me.update()


def main():
    args = parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = args.device
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type in ("METAL", "CPU")
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
    # reproducibility: fixed threads, fixed seed, no animated seed, no adaptive sampling
    sc.render.threads_mode = "FIXED"
    sc.render.threads = args.threads
    sc.cycles.seed = 0
    sc.cycles.use_animated_seed = False
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.max_bounces = 4
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 0
    sc.cycles.transmission_bounces = 0
    sc.cycles.transparent_max_bounces = 0
    sc.render.bake.use_selected_to_active = False
    sc.render.bake.margin = args.bake_margin_px

    bpy.ops.import_scene.gltf(filepath=args.glb)
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    if args.only:
        keep = tuple(args.only.split(","))
        objs = [o for o in objs if o.name.startswith(keep)]
    print("objects", [(o.name, len(o.data.polygons)) for o in objs])
    for o in objs:
        for uvl in list(o.data.uv_layers):
            o.data.uv_layers.remove(uvl)

    # ---- unwrap and weight each object
    report = {}
    for o in objs:
        wa, ua, s = unwrap_and_weight(o)
        report[o.name] = (round(wa, 1), round(s, 3))
    print("unwrap (world area m2, uv scale):", report)

    ga = [o for o in objs if group_of(o.name) == "A"]
    gb = [o for o in objs if group_of(o.name) == "B"]
    pack_group(ga, args.gap_px / (2.0 * args.res_a), f"A {args.res_a}")
    pack_group(gb, args.gap_px / (2.0 * args.res_b), f"B {args.res_b}")

    # ---- atlases (float, non-colour)
    atlases = {}
    for label, res in (("A", args.res_a), ("B", args.res_b)):
        atlases[label] = {}
        for sig in ("AO", "SKY", "GROUND"):
            img = bpy.data.images.new(f"lm_{label}_{sig}", width=res, height=res, alpha=True, float_buffer=True)
            img.colorspace_settings.name = "Non-Color"
            atlases[label][sig] = img

    # ---- bake materials: one per object, pointing at its atlas
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(make_bake_material("Bake_" + o.name))
    image_by_pass = {}
    for sig in ("AO", "SKY", "GROUND"):
        image_by_pass[sig] = {o.name: atlases[group_of(o.name)][sig] for o in objs}

    passes = [p for p in args.passes.split(",") if p]
    for sig in passes:
        bake_pass(sig, objs, image_by_pass[sig], args)

    # ---- combine to RGB buffers, top row first, gamma 2.2
    for label, res in (("A", args.res_a), ("B", args.res_b)):
        chans = []
        for sig in ("AO", "SKY", "GROUND"):
            if sig in passes:
                a = image_array(atlases[label][sig])
            else:
                a = np.ones((res, res), dtype=np.float32)
            chans.append(np.clip(a / ALBEDO, 0.0, 1.0))
        rgb = np.stack(chans, axis=-1)[::-1]  # Blender row 0 is the bottom: flip to top-first
        raw_cov = float((rgb.sum(-1) > 0.0).mean())
        rgb, filled_cov = fill_uncovered(rgb)
        print(f"atlas {label}: baked coverage {raw_cov:.3f}, after fill {filled_cov:.3f}")
        for o in objs:
            if o.name.startswith(VERTEX_BAKED_PREFIXES) and group_of(o.name) == label:
                vertex_bake(o, rgb)
        enc = np.round(np.power(rgb, 1.0 / 2.2) * 255.0).astype(np.uint8)
        path = os.path.join(args.out_dir, f"atlas_{label.lower()}_{res}.rgb")
        enc.tofile(path)
        print(f"atlas {label} {res}px: {path} means {rgb.reshape(-1,3).mean(0).round(3)}")

    # ---- final materials, no images, names the runtime keys on
    # drop the imported CURV_* materials first, otherwise the new ones are exported as CURV_*.001
    for o in objs:
        o.data.materials.clear()
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    for o in objs:
        mat = bpy.data.materials.new(material_name_of(o.name))
        mat.use_nodes = True
        o.data.materials.append(mat)

    select_only(objs)
    bpy.ops.export_scene.gltf(filepath=args.tmp_glb, export_format="GLB", use_selection=True,
                              export_texcoords=True, export_normals=True, export_attributes=True, export_materials="EXPORT",
                              export_draco_mesh_compression_enable=False, export_apply=False,
                              export_cameras=False, export_lights=False)
    print("exported", args.tmp_glb)

    if args.uv0_glb:
        add_uv0(objs)
        select_only(objs)
        bpy.ops.export_scene.gltf(filepath=args.uv0_glb, export_format="GLB", use_selection=True,
                                  export_texcoords=True, export_normals=True, export_attributes=True,
                                  export_materials="EXPORT", export_draco_mesh_compression_enable=False,
                                  export_apply=False, export_cameras=False, export_lights=False)
        print("exported", args.uv0_glb)


if __name__ == "__main__":
    main()
