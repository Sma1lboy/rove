#!/bin/sh
set -eu
usage="usage: build-macos-app.sh [output-dir]   (ARCH=arm64|x64 to cross-build)"
case "${1:-}" in -*) echo "$usage" >&2; exit 64 ;; esac
OUT=${1:-/tmp/rove-native-desktop}
HERE=$(cd "$(dirname "$0")" && pwd)
MODULE=$(cd "$HERE/../../.." && pwd)
DESKTOP=$MODULE/../rove-desktop
APP="$OUT/Rove Native Preview.app"
COMMIT=$(git -C "$MODULE" rev-parse --short=10 HEAD)
ICON_SRC="$DESKTOP/build/icon.png"
case "${ARCH:-$(uname -m)}" in
  arm64) GOARCH=arm64; CLANG_ARCH=arm64 ;;
  x64 | x86_64 | amd64) GOARCH=amd64; CLANG_ARCH=x86_64 ;;
  *) echo "$usage" >&2; exit 64 ;;
esac

mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
(cd "$MODULE" && CGO_ENABLED=0 GOOS=darwin GOARCH=$GOARCH go build -trimpath -ldflags "-s -w" \
  -o "$APP/Contents/MacOS/rove-native" .)

# A packaged MyGo app never downloads the terminal library, so it ships inside the bundle.
MYGO=$(cd "$MODULE" && go list -m -f '{{.Dir}}' github.com/egoist/mygo)
/usr/bin/python3 -I -c '
import json, sys
f = json.load(open(sys.argv[1]))["libraries"][0]["files"]["darwin-" + sys.argv[2]]
print(f["url"], f["sha256"])
' "$MYGO/plugins/terminal/mygo-plugin.json" "$GOARCH" | {
  read -r url sha
  lib="$HOME/Library/Caches/mygo/natives/$sha/libghostty-vt.dylib"
  if [ ! -f "$lib" ]; then
    mkdir -p "$(dirname "$lib")"
    curl -fsSL -o "$lib.part" "$url"
    mv "$lib.part" "$lib"
  fi
  echo "$sha  $lib" | shasum -a 256 -c - >/dev/null
  cp -f "$lib" "$APP/Contents/Resources/libghostty-vt.dylib"
}

helper() {
  name=$1
  shift
  clang -arch "$CLANG_ARCH" -mmacosx-version-min=12.0 -O2 "$DESKTOP/macos/$name".[cm] "$@" -o "$APP/Contents/Resources/$name"
}
helper rove-disclaim
helper rove-snapshot -fobjc-arc -framework AppKit -framework ApplicationServices

cp -f "$HERE/Info.plist" "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion preview.$COMMIT" "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"

ICONSET="$OUT/AppIcon.iconset"
mkdir -p "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z $size $size "$ICON_SRC" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) "$ICON_SRC" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

# Ad-hoc, so a build on one's own machine opens and macOS can key permissions to the bundle.
codesign --force --sign - "$APP/Contents/Resources/libghostty-vt.dylib" "$APP/Contents/Resources/rove-disclaim" "$APP/Contents/Resources/rove-snapshot"
codesign --force --sign - "$APP"
echo "$APP"
