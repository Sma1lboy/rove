#!/bin/bash
# Builds the web pages the app carries into DemoWeb/, bundled as a folder: the demo (rove-web on canned answers,
# rove-web/vite.demo.config.ts) and the relay's loader page (relay-shell.html, which a relay link opens instead of
# fetching it from the relay). Run by hand before building or archiving; Xcode only checks that they are there.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/DemoWeb"
(cd ../rove-web && bunx vite build --config vite.demo.config.ts --outDir "$out" --emptyOutDir --logLevel warn)
(cd ../rove-web && bun scripts/build-relay-shell.ts >/dev/null)
cp ../rove-web/dist/relay/index.html "$out/relay-shell.html"
