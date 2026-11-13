"""Lighting presets: Nishita sky + sun light (kept out of glTF export)."""
import math
import bpy

# elevation deg, azimuth deg (from +Y north, clockwise), sun strength, sun colour, sky exposure/strength
PRESETS = {
    "daytime":     dict(elev=48, az=150, sun=3.0, col=(1.0, 0.97, 0.92), sky=0.7, air=1.0, dust=1.0),
    "golden_hour": dict(elev=9,  az=250, sun=3.5, col=(1.0, 0.72, 0.42), sky=0.9, air=1.0, dust=2.0),
    "sunset":      dict(elev=2,  az=265, sun=2.5, col=(1.0, 0.45, 0.22), sky=0.7, air=1.0, dust=3.0),
    "blue_hour":   dict(elev=-5, az=270, sun=0.0, col=(0.6, 0.7, 1.0), sky=0.35, air=1.5, dust=0.5),
    "night":       dict(elev=-30, az=270, sun=0.0, col=(0.5, 0.6, 1.0), sky=0.04, air=1.0, dust=0.2),
}


def setup_lighting(preset, coll):
    cfg = PRESETS[preset]
    scene = bpy.context.scene
    w = bpy.data.worlds.get("CURV_World") or bpy.data.worlds.new("CURV_World")
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_elevation = math.radians(cfg["elev"])
    sky.sun_rotation = math.radians(cfg["az"])
    sky.air_density = cfg["air"]
    sky.sun_disc = False
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = cfg["sky"]
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(sky.outputs[0], bg.inputs["Color"])
    nt.links.new(bg.outputs[0], out.inputs["Surface"])
    # sun lamp
    for o in list(coll.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    if cfg["sun"] > 0:
        ld = bpy.data.lights.new("CURV_Sun", "SUN")
        ld.energy = cfg["sun"]
        ld.color = cfg["col"]
        ld.angle = math.radians(0.6)
        lo = bpy.data.objects.new("CURV_Sun", ld)
        coll.objects.link(lo)
        az, el = math.radians(cfg["az"]), math.radians(cfg["elev"])
        # sun direction vector pointing from sun to scene; azimuth measured clockwise from north (+Y)
        lo.rotation_euler = (math.radians(90) - el, 0, -az + math.pi)
        lo.location = (0, 0, 200)
    elif preset in ("blue_hour", "night"):
        # weak moon/fill so silhouette reads
        ld = bpy.data.lights.new("CURV_Fill", "SUN")
        ld.energy = 0.15 if preset == "blue_hour" else 0.04
        ld.color = (0.6, 0.7, 1.0)
        lo = bpy.data.objects.new("CURV_Fill", ld)
        coll.objects.link(lo)
        lo.rotation_euler = (math.radians(50), 0, math.radians(200))
    return cfg
