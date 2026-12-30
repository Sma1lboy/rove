#!/usr/bin/env bash
# Spike only: build the core, put it and the Bun that built it in a payload, and package the desktop app around it.
# carry.sh <work dir> <electron-builder platform flag: --mac|--win|--linux>
set -euo pipefail
work="$1"; flag="$2"
root="$(cd "$(dirname "$0")/../../../.." && pwd)"
mkdir -p "$work/payload/pkg"
(cd "$root/packages/rove" && bun run build >/dev/null && npm pack --ignore-scripts --pack-destination "$work" >/dev/null)
(cd "$work/payload/pkg" && echo '{"name":"core","private":true}' > package.json && bun add "$work"/sma1lboy-rove-*.tgz >/dev/null)
bun_path="$(command -v bun)"; [ -f "$bun_path.exe" ] && bun_path="$bun_path.exe"
case "$bun_path" in *.exe) cp "$bun_path" "$work/payload/bun.exe" ;; *) cp "$bun_path" "$work/payload/bun" ;; esac
(cd "$root/packages/rove" && node -p "require('./package.json').version") > "$work/payload/version"
payload="$work/payload"; out="$work/out"
command -v cygpath >/dev/null && { payload="$(cygpath -m "$payload")"; out="$(cygpath -m "$out")"; }
cd "$root/packages/rove-desktop"
cat > eb-spike.yml <<Y
extends: ./electron-builder.yml
appId: run.rove.spike
productName: RoveSpike
directories:
  output: $out
  buildResources: build
extraResources:
  - from: $payload
    to: core
Y
bun run build
bunx electron-builder "$flag" --x64 --dir --config eb-spike.yml --publish never
du -sh "$work/payload" "$work"/sma1lboy-rove-*.tgz
