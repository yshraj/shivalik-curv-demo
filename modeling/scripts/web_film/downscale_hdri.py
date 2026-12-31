"""Web copies of the sky HDRIs: 1024x512 is ample for image-based lighting and a tenth of the download.

    Blender -b --python modeling/scripts/web_film/downscale_hdri.py
"""
import glob
import os

import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
os.makedirs(os.path.join(ROOT, "web/public/hdri"), exist_ok=True)
for src in sorted(glob.glob(os.path.join(ROOT, "modeling/hdri/*.hdr"))):
    img = bpy.data.images.load(src)
    img.scale(1024, 512)
    img.filepath_raw = os.path.join(ROOT, "web/public/hdri", os.path.basename(src))
    img.file_format = "HDR"
    img.save()
    print("wrote", img.filepath_raw)
