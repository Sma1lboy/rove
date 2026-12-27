#!/bin/sh
# Signs, notarizes and staples both dmgs. It does not upload them.
#   ASC_KEY_ID, ASC_ISSUER_ID   App Store Connect API key (the .p8 in ~/.appstoreconnect/private_keys)
set -eu
: "${ASC_KEY_ID:?set ASC_KEY_ID}" "${ASC_ISSUER_ID:?set ASC_ISSUER_ID}"
key="$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
[ -f "$key" ] || { echo "missing $key" >&2; exit 1; }
identity=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)
[ -n "$identity" ] || { echo "no Developer ID Application certificate in the keychain" >&2; exit 1; }

HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-/tmp/rove-native-release}
notarize() {
  xcrun notarytool submit "$1" --key "$key" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" --wait
}
sign() {
  codesign --force --sign "$identity" --timestamp --options runtime "$@"
}

for arch in arm64 x64; do
  app=$(ARCH=$arch "$HERE/build-macos-app.sh" "$OUT/$arch" | tail -1)
  sign "$app/Contents/Resources/libghostty-vt.dylib" "$app/Contents/Resources/rove-disclaim" "$app/Contents/Resources/rove-snapshot"
  sign --entitlements "$HERE/entitlements.plist" "$app"
  ditto -c -k --keepParent "$app" "$OUT/$arch/app.zip"
  notarize "$OUT/$arch/app.zip"
  xcrun stapler staple "$app"
  spctl --assess --type execute --verbose "$app"

  stage=$(mktemp -d)
  ditto "$app" "$stage/Rove Native Preview.app"
  ln -s /Applications "$stage/Applications"
  dmg="$OUT/Rove-Native-Preview-mac-$arch.dmg"
  hdiutil create -volname "Rove Native Preview" -srcfolder "$stage" -ov -format UDZO "$dmg"
  codesign --sign "$identity" --timestamp "$dmg"
  notarize "$dmg"
  xcrun stapler staple "$dmg"
  spctl --assess --type open --context context:primary-signature --verbose "$dmg"
done
ls -l "$OUT"/*.dmg
