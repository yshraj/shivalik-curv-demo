#!/bin/sh
# Encode the entry clip and its poster from rendered frames.
# usage: encode_clip.sh frames_dir   (run from the repository root)
set -eu
F=$1
OUT=mobile/public/media/entry
mkdir -p "$OUT"
ffmpeg -v error -y -framerate 30 -i "$F/f%04d.png" -c:v libx264 -preset veryslow -crf 28 -maxrate 1800k -bufsize 1800k \
  -pix_fmt yuv420p -profile:v high -movflags +faststart -an "$OUT/entry.mp4"
# Homebrew ffmpeg often lacks a WebP encoder, so the poster goes through Pillow.
python3 -c 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], quality=80, method=6)' \
  "$F/f0000.png" "$OUT/entry-poster.webp"
