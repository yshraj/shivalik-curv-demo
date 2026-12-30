"""Restrained PBR materials (Principled BSDF only, glTF-safe, metallic 0/1)."""
import bpy


def _hex(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c]
    return (*lin, 1.0)


def _set(bsdf, name, val):
    try:
        bsdf.inputs[name].default_value = val
    except KeyError:
        print("WARN: bsdf input missing", name)


def make(name, color, rough, metal=0.0, alpha=1.0, spec=0.5):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    _set(b, "Base Color", color)
    _set(b, "Roughness", rough)
    _set(b, "Metallic", metal)
    _set(b, "Alpha", alpha)
    _set(b, "Specular IOR Level", spec)
    m.diffuse_color = color
    if alpha < 1.0:
        m.surface_render_method = "BLENDED"
        m.use_backface_culling = False
    return m


def build_materials(P):
    return {
        "frame": make("CURV_Frame_White", _hex(P["exoskeleton"]["frame_colour_hex"]["value"]), 0.45, 0.0, spec=0.4),
        "frame_dark": make("CURV_Frame_DarkMetal", _hex("#2B2E33"), 0.38, 1.0),
        "glass": make("CURV_Glass", _hex(P["glass"]["colour_hex"]["value"]), P["glass"]["roughness"], 0.0, alpha=0.82, spec=1.0),
        "mullion": make("CURV_Mullion", _hex("#4A4F55"), 0.34, 1.0),
        "slab": make("CURV_Slab", _hex("#B9B8B3"), 0.85, 0.0, spec=0.2),
        "core": make("CURV_Core", _hex("#8F8E8A"), 0.9, 0.0, spec=0.15),
        "roof": make("CURV_Roof", _hex("#CFCFCB"), 0.7, 0.0),
        "sculpture": make("CURV_Sculpture", _hex("#C9CCD1"), 0.18, 1.0),
        "accent": make("CURV_Accent_Warm", _hex("#D9742B"), 0.5, 0.0),
        "paving": make("CURV_Paving", _hex("#9C9A94"), 0.8, 0.0),
        "ground": make("CURV_Ground", _hex("#7A7A6E"), 0.95, 0.0),
        "road": make("CURV_Road", _hex("#3A3B3D"), 0.9, 0.0),
    }
