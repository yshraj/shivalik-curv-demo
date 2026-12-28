"""Shared helpers for the mobile panorama/still renders (headless Blender only).

Heading convention used everywhere (Blender, stops.json, web viewer):
  yaw 0 = north (+Y), 90 = east (+X); pitch positive = up.
"""
import math
import os
import bpy
from mathutils import Vector


def enable_gpu(scene):
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    names = [d.name for d in prefs.devices if d.use]
    print("GPU", names)
    assert names, "no Metal device enabled"


def render_settings(scene, samples, exposure=0.0, look="AgX - Medium High Contrast"):
    c = scene.cycles
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.015
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.max_bounces = 8
    c.diffuse_bounces = 4
    c.glossy_bounces = 4
    c.transmission_bounces = 8
    c.transparent_max_bounces = 16
    c.sample_clamp_indirect = 8.0
    c.blur_glossy = 0.5
    c.caustics_reflective = False
    c.caustics_refractive = False
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = look
    except TypeError as e:
        print("WARN look", e)
    scene.view_settings.exposure = exposure


def pano_camera(name, pos, coll=None):
    """Equirectangular camera whose image centre looks north."""
    cam = bpy.data.cameras.new(name)
    cam.type = "PANO"
    cam.panorama_type = "EQUIRECTANGULAR"
    cam.clip_start = 0.05
    cam.clip_end = 4000
    ob = bpy.data.objects.new(name, cam)
    (coll or bpy.context.scene.collection).objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (math.radians(90), 0, 0)
    return ob


def persp_camera(name, pos, yaw, pitch, vfov, coll=None):
    """Portrait still camera. Straight verticals: keep pitch 0 and use shift_y to reframe."""
    cam = bpy.data.cameras.new(name)
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 36
    cam.lens = 18 / math.tan(math.radians(vfov) / 2)
    cam.clip_start = 0.05
    cam.clip_end = 6000
    ob = bpy.data.objects.new(name, cam)
    (coll or bpy.context.scene.collection).objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (math.radians(90 + pitch), 0, math.radians(-yaw))
    return ob


def heading(from_pos, to_pos):
    """(yaw, pitch) in degrees from one point towards another."""
    d = Vector(to_pos) - Vector(from_pos)
    yaw = math.degrees(math.atan2(d.x, d.y))
    pitch = math.degrees(math.atan2(d.z, math.hypot(d.x, d.y)))
    return round(yaw, 1), round(pitch, 1)


def render(scene, cam, path, w, h):
    if os.environ.get("CURV_DRY"):
        print("DRY: scene built, render skipped", path, w, h)
        return
    scene.camera = cam
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.dither_intensity = 1.0
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("rendered", path)
