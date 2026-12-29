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

# CPU, fixed threads and seed (see bake_lightmaps.py docstring). Writes the lightmap-only reference and the UV0 export.
"$BLENDER" --background --factory-startup --python-exit-code 1 --python modeling/scripts/bake_lightmaps.py -- \
  --glb web/public/models/curv.glb --out-dir "$TMP" --tmp-glb "$TMP/curv_lm_tmp.glb" --uv0-glb "$TMP/curv_lm_uv0_tmp.glb"

node modeling/scripts/make_lm_glb.mjs "$TMP/curv_lm_uv0_tmp.glb" web/public/models/curv.glb "$OUT/curv_lm.glb" \
  "$TMP/atlas_a_2048.rgb" "$TMP/atlas_b_1024.rgb" "$OUT" 2048 1024

# normal correspondence: the Draco output against the lightmap-only reference, matched geometrically
node modeling/scripts/uv0_normal_diag.mjs "$TMP/curv_lm_tmp.glb" "$OUT/curv_lm.glb" --tolerant
