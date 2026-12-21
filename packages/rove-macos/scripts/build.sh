#!/usr/bin/env bash
# Builds dist/Rove.app. Everything stays in this package: .build for objects, dist for the app.
set -euo pipefail
cd "$(dirname "$0")/.."
swift build -c release --product Rove -j "${ROVE_BUILD_JOBS:-4}" --cache-path .build/spm-cache
bin=$(swift build -c release --show-bin-path --cache-path .build/spm-cache)

app=dist/Rove.app
res=$app/Contents/Resources
mkdir -p "$app/Contents/MacOS" "$res"
cp Info.plist "$app/Contents/Info.plist"
cp "$bin/Rove" "$app/Contents/MacOS/Rove"
strip -x "$app/Contents/MacOS/Rove"
cp -Rf Resources/*.lproj "$res/"
cp ../rove-core/src/theme/claude.json "$res/"
cp Resources/THIRD-PARTY-LICENSES.txt "$res/"
# The About panel shows a file by this name.
textutil -convert rtf -font "SF Pro Text" -fontsize 10 -output "$res/Credits.rtf" Resources/THIRD-PARTY-LICENSES.txt
cp -Rf "$bin/GhosttyKit_GhosttyTerminal.bundle" "$res/"

icons=.build/icon.iconset
mkdir -p "$icons"
for size in 16 32 128 256 512; do
  sips -z $size $size ../rove-desktop/build/icon.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) ../rove-desktop/build/icon.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$res/icon.icns"

codesign --force --sign "${ROVE_SIGN_IDENTITY:--}" "$app"
codesign --verify --strict "$app"
echo "built $app ($(du -sh "$app" | cut -f1))"
