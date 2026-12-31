#!/bin/sh
# Encode the rendered frames into the web media in web/public/media.
# Usage: sh modeling/scripts/web_film/encode.sh [film|walk|stills] [frames-root]
set -e
cd "$(dirname "$0")/../../.."
ROOT=${2:-modeling/renders/web_film}
OUT=web/public/media
mkdir -p "$OUT"

# H.264 High, 4:2:0, BT.709 tagged, moov first so playback starts before the download ends.
x264() {
  ffmpeg -v error -y -framerate 30 -i "$1/f%04d.png" -vf "$2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p${5:-}" \
    -c:v libx264 -profile:v high -level:v 4.1 -preset slow -crf "$3" -g 60 \
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -an -movflags +faststart "$4"
}
jpg() { ffmpeg -v error -y -i "$1" -vf "$2" -frames:v 1 -q:v "$3" "$4"; }

case ${1:-film} in
  film)
    for shape in wide portrait; do
      dir="$ROOT/final_$shape"
      crf=22; [ $shape = portrait ] && crf=26 # phones: fewer bytes over mobile data
      x264 "$dir" "format=gray" $crf "$OUT/hero-$shape.mp4" ",lutyuv=u=128:v=128" # swscale leaves V at 127
      jpg "$dir/f0001.png" "format=gray,format=yuvj420p" 4 "$OUT/first-$shape.jpg"
      jpg "$dir/f0300.png" "format=gray,format=yuvj420p" 3 "$OUT/plate-$shape.jpg"
    done ;;
  walk)
    x264 "$ROOT/walk" "null" 26 "$OUT/walk.mp4"
    jpg "$ROOT/walk/f0100.png" "null" 4 "$OUT/walk-poster.jpg" ;;
  stills)
    for f in "$ROOT"/stills/*.png; do
      jpg "$f" "null" 4 "$OUT/$(basename "$f" .png).jpg"
    done ;;
esac
ls -l "$OUT"
