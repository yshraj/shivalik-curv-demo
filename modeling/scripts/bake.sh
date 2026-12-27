#!/bin/sh
# Rebuild web/public/models/curv_lm.glb and curv_lm_b.webp from the shipped curv.glb (V8 bake).
# curv.glb is only read. Intermediates go to a temporary directory.
# Usage: npm run bake            (writes into web/public/models)
#        npm run bake -- <dir>   (writes into <dir>, to compare before replacing the shipped files)
set -eu
cd "$(dirname "$0")/../.."
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
OUT="${1:-web/public/models}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"

"$BLENDER" --background --factory-startup --python-exit-code 1 --python modeling/scripts/bake_lightmaps.py -- \
  --glb web/public/models/curv.glb --out-dir "$TMP" --tmp-glb "$TMP/curv_lm_tmp.glb"

node modeling/scripts/make_lm_glb.mjs "$TMP/curv_lm_tmp.glb" web/public/models/curv.glb "$OUT/curv_lm.glb" \
  "$TMP/atlas_a_2048.rgb" "$TMP/atlas_b_1024.rgb" "$OUT" 2048 1024
