"""Orchestrator. Usage (headless):
Blender -b --factory-startup --python modeling/scripts/build_scene.py -- --iter 5 --light daytime \
   --cams front_elevation,three_quarter --render modeling/renders/ --blend modeling/blend/shivalik_curv.blend \
   --glb modeling/exports/shivalik_curv_v1.glb
Iterations: 1 core+atrium+plates (no twist/lean) | 2 +rotation+lean | 3 +exoskeleton | 4 +glass | 5 +roof/podium/environment
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
import gen_geometry as G  # noqa: E402
import materials as MT  # noqa: E402
import lighting as LT  # noqa: E402
import cameras as CM  # noqa: E402

COLLS = ["Building_Core", "Floor_Plates", "Exoskeleton", "Glass_Facade", "Atrium", "Podium", "Roof", "Environment", "Lighting", "Cameras"]


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--params", default=os.path.join(HERE, "..", "params", "curv_params.json"))
    ap.add_argument("--iter", type=int, default=5)
    ap.add_argument("--light", default="daytime")
    ap.add_argument("--cams", default="")
    ap.add_argument("--render", default="")
    ap.add_argument("--tag", default="")
    ap.add_argument("--blend", default="")
    ap.add_argument("--glb", default="")
    ap.add_argument("--res", type=int, default=1280)
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--report", default="")
    ap.add_argument("--env-glb", default="")
    ap.add_argument("--set", action="append", default=[], help="override e.g. twist.total_rotation_deg=30")
    return ap.parse_args(argv)


def apply_overrides(P, sets):
    for s in sets:
        k, v = s.split("=")
        keys = k.split(".")
        d = P
        for kk in keys[:-1]:
            d = d[kk]
        tgt = d[keys[-1]]
        val = json.loads(v)
        if isinstance(tgt, dict) and "value" in tgt:
            tgt["value"] = val
        else:
            d[keys[-1]] = val


def render_setup(scene, res, samples):
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = samples
    cy.use_denoising = True
    try:
        pref = bpy.context.preferences.addons["cycles"].preferences
        pref.compute_device_type = "METAL"
        pref.get_devices()
        for d in pref.devices:
            d.use = True
        cy.device = "GPU"
    except Exception as e:  # noqa: BLE001
        print("GPU setup failed, CPU:", e)
    scene.render.resolution_x = res
    scene.render.resolution_y = int(res * 0.78)
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -0.6


def main():
    a = parse()
    P = json.load(open(a.params))
    apply_overrides(P, a.set)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    ov = {"no_twist": a.iter < 2, "no_lean": a.iter < 2}
    M = G.Model(P, ov)
    mats = MT.build_materials(P)
    cl = {}
    for n in COLLS:
        cl[n] = bpy.data.collections.new(n)
        scene.collection.children.link(cl[n])
    G.build_core(M, mats, cl["Building_Core"])
    G.build_atrium(M, mats, cl["Atrium"])
    G.build_plates(M, mats, cl["Floor_Plates"])
    if a.iter >= 3:
        G.build_exoskeleton(M, mats, cl["Exoskeleton"])
        G.build_feature_band(M, mats, cl["Exoskeleton"])
    if a.iter >= 4:
        G.build_glass(M, mats, cl["Glass_Facade"])
        G.build_mullions(M, mats, cl["Glass_Facade"])
    if a.iter >= 5:
        G.build_roof(M, mats, cl["Roof"])
        G.build_roof_plant(M, mats, cl["Roof"])
        G.build_podium(M, mats, cl["Podium"])
        G.build_environment(M, mats, cl["Environment"])
    cams = CM.build_cameras(M, cl["Cameras"])
    cal = P.get("calibration")
    if cal:
        cams.update(CM.build_elevations(M, cl["Cameras"], cal))
    fr = M.fit_report()
    print("FIT_REPORT", json.dumps(fr))
    if a.report:
        os.makedirs(os.path.dirname(a.report), exist_ok=True)
        json.dump(fr, open(a.report, "w"), indent=1)
    LT.setup_lighting(a.light, cl["Lighting"])
    render_setup(scene, a.res, a.samples)

    nobj = sum(len(c.objects) for c in cl.values())
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
    print(f"BUILD iter={a.iter} objects={nobj} approx_tris={tris} z_roof={M.z_roof:.2f}")

    if a.blend:
        os.makedirs(os.path.dirname(a.blend), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=a.blend)
    if a.glb:
        os.makedirs(os.path.dirname(a.glb), exist_ok=True)
        for c in ("Lighting", "Cameras", "Environment"):
            cl[c].hide_viewport = True
        bpy.ops.export_scene.gltf(filepath=a.glb, export_format="GLB", export_yup=True, export_apply=True,
                                  export_cameras=False, export_lights=False, export_animations=False,
                                  use_visible=True)
        if a.env_glb:
            for c in cl:
                cl[c].hide_viewport = c != "Environment"
            bpy.ops.export_scene.gltf(filepath=a.env_glb, export_format="GLB", export_yup=True, export_apply=True,
                                      export_cameras=False, export_lights=False, use_visible=True)
        for c in cl:
            cl[c].hide_viewport = False
    if a.render and a.cams:
        os.makedirs(a.render, exist_ok=True)
        for name in a.cams.split(","):
            scene.camera = cams[name]
            el = name.startswith("elev_")
            scene.render.film_transparent = el
            scene.render.resolution_x = 1440 if el else a.res
            scene.render.resolution_y = 1027 if el else int(a.res * 0.78)
            scene.render.filepath = os.path.join(a.render, f"{a.tag}{name}_{a.light}.png")
            bpy.ops.render.render(write_still=True)
            print("rendered", scene.render.filepath)


main()
