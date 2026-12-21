#!/bin/sh
# Regenerates the app icons in public/ (needs rsvg-convert). The PNGs are committed, so a build
# doesn't need this. Icon: a white running track on the app's red, and a purple iPhone icon for
# the purple theme (src/core/theme.ts).
set -eu
cd "$(dirname "$0")/.."
out=public
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

red='#c93a1c'
purple='#7c3aed'
# Track and finish line, drawn inside the maskable safe zone (a circle of radius 40%).
track='<g fill="none" stroke="#fff" stroke-width="26"><rect x="96" y="151" width="320" height="210" rx="105"/><rect x="148" y="203" width="216" height="106" rx="53"/><path d="M300 322v26" stroke-width="12"/></g>'

# Full bleed, for Android's adaptive (maskable) icon and iOS.
printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="%s"/>%s</svg>' \
  "$red" "$track" >"$tmp/full.svg"
# Rounded square with a bigger track, for everything else.
printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="%s"/><g transform="translate(256 256) scale(1.18) translate(-256 -256)">%s</g></svg>' \
  "$red" "$track" >"$tmp/round.svg"

printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="%s"/>%s</svg>' \
  "$purple" "$track" >"$tmp/purple.svg"

rsvg-convert -w 512 -h 512 "$tmp/full.svg" -o "$out/maskable-512.png"
rsvg-convert -w 180 -h 180 "$tmp/full.svg" -o "$out/apple-touch-icon.png"
rsvg-convert -w 180 -h 180 "$tmp/purple.svg" -o "$out/apple-touch-icon-purple.png"
rsvg-convert -w 512 -h 512 "$tmp/round.svg" -o "$out/icon-512.png"
rsvg-convert -w 192 -h 192 "$tmp/round.svg" -o "$out/icon-192.png"
cp "$tmp/round.svg" "$out/favicon.svg"
echo "Icons written to $out/"
