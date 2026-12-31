#!/bin/sh
# Encode the hero masters into the website media in web/public/media.
# Usage: sh modeling/scripts/mobile/encode_hero.sh wide|portrait
#
# Reads deliverables/masters/hero-<shape>-master.mp4 (ungraded) and the PNG copies of its
# first and last frame (hero-<shape>-first.png, hero-<shape>-last.png).
set -e
cd "$(dirname "$0")/../../.."
M=deliverables/masters
OUT=web/public/media
shape=$1

# The studio renders mid-grey. The website opens on a high-key page, so lift it here; the
# masters stay ungraded and the look can be changed without rendering again.
GRADE="format=gbrp10le,curves=all='0/0 0.25/0.24 0.5/0.60 0.72/0.89 0.85/0.95 1/1'"
BT709="scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd,format=gray,format=yuv420p,lutyuv=u=128:v=128"

# H.264 High, 4:2:0, BT.709 tagged, moov first so playback starts before the download ends.
video() { # size level crf out
  ffmpeg -v error -y -i "$M/hero-$shape-master.mp4" -vf "$GRADE,scale=$1:flags=lanczos,$BT709" \
    -c:v libx264 -profile:v high -level:v "$2" -preset slow -crf "$3" -g 48 \
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -an -movflags +faststart "$4"
}
still() { # frame size out
  ffmpeg -v error -y -i "$M/hero-$shape-$1.png" -vf "$GRADE,scale=$2:flags=lanczos,format=gray,format=yuvj420p" \
    -frames:v 1 -q:v 3 "$3"
}

case $shape in
  wide)
    video 1920:818 4.1 22 "$OUT/hero-wide.mp4"
    video 3840:1636 5.1 23 "$OUT/hero-wide-4k.mp4"
    still first 1920:818 "$OUT/first-wide.jpg"
    still last 1920:818 "$OUT/plate-wide.jpg"
    still last 3840:1636 "$OUT/plate-wide-4k.jpg" ;;
  portrait) # phones: fewer bytes over mobile data
    video 720:1756 4.0 24 "$OUT/hero-portrait.mp4"
    still first 720:1756 "$OUT/first-portrait.jpg"
    still last 720:1756 "$OUT/plate-portrait.jpg" ;;
  *) echo "usage: $0 wide|portrait" >&2; exit 2 ;;
esac
ls -l "$OUT"/*"$shape"*
