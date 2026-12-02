#!/bin/bash
# Archive and upload to App Store Connect: scripts/upload.sh <build number, e.g. 2026120301>
# Needs ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH. Archives land on the SSD, not the internal disk.
set -euo pipefail
build="${1:?usage: scripts/upload.sh <build number>}"
cd "$(dirname "$0")/.."
: "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}" "${ASC_KEY_PATH:?}"
out="${ROVE_IOS_ARCHIVES:-/Users/jacksonc/i/.xcode-archives}"
derived="${ROVE_IOS_DERIVED:-/Users/jacksonc/i/.xcode-derived/rove-ios}"
archive="$out/RoveMobile-$build.xcarchive"

sed -i '' -E "s/CURRENT_PROJECT_VERSION: \"[0-9]+\"/CURRENT_PROJECT_VERSION: \"$build\"/" project.yml
bash scripts/build-demo-web.sh
xcodegen generate

auth=(-allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
xcodebuild archive -project RoveMobile.xcodeproj -scheme RoveMobile -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" -derivedDataPath "$derived" "${auth[@]}"

opts=$(mktemp -t export).plist
cat > "$opts" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>app-store-connect</string><key>destination</key><string>upload</string><key>teamID</key><string>68562FABX7</string><key>signingStyle</key><string>automatic</string></dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist "$opts" -exportPath "$out/export-$build" "${auth[@]}"
echo "uploaded $build; next: bun scripts/asc.ts status"
