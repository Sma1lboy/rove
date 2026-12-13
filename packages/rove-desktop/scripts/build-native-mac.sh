#!/usr/bin/env bash
# Trial native macOS shell (Swift + WKWebView): builds release/native/Rove Native.app next to the Electron app.
#   bash scripts/build-native-mac.sh            build and sign (Developer ID if this Mac has one, else ad hoc)
#   bash scripts/build-native-mac.sh --install  also copy it to /Applications/Rove Native.app
#   ROVE_SIGN_IDENTITY="-" forces ad hoc signing.
set -euo pipefail
cd "$(dirname "$0")/.."

out=release/native
app="$out/Rove Native.app"
res="$app/Contents/Resources"
version=$(node -p 'require("./package.json").version')
build=$(git rev-parse --short HEAD)

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$res"
sed -e "s/@VERSION@/$version/" -e "s/@BUILD@/$build/" macos-shell/Info.plist > "$app/Contents/Info.plist"

swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.3" -module-name RoveNative \
  macos-shell/Sources/*.swift -o "$app/Contents/MacOS/RoveNative"

cc -mmacosx-version-min=11.0 -O2 -Wall -Wextra -Werror -o "$res/rove-disclaim" macos/rove-disclaim.c
cc -mmacosx-version-min=11.0 -O2 -Wall -Wextra -Werror -fobjc-arc -framework AppKit -framework ApplicationServices \
  -o "$res/rove-snapshot" macos/rove-snapshot.m

iconset=$(mktemp -d)/icon.iconset
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  sips -z $size $size build/icon.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) build/icon.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$res/icon.icns"

identity=${ROVE_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)}
identity=${identity:--}
codesign --force --sign "$identity" "$res/rove-disclaim" "$res/rove-snapshot"
codesign --force --sign "$identity" "$app"
codesign --verify --strict "$app"

echo "built $app ($(du -sh "$app" | cut -f1), signed: ${identity})"
if [ "${1:-}" = "--install" ]; then
  rm -rf "/Applications/Rove Native.app"
  ditto "$app" "/Applications/Rove Native.app"
  echo "installed /Applications/Rove Native.app"
fi
