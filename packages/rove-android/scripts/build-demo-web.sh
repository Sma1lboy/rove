#!/usr/bin/env bash
# Builds the web pages the Android app carries into app/src/main/assets/demo-web/:
# the offline demo (rove-web/vite.demo.config.ts) and the relay's loader page (relay-shell.html).
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/app/src/main/assets/demo-web"
if [ ! -d "../rove-plugin-sdk/dist" ]; then
  (cd ../rove-plugin-sdk && bun run build >/dev/null)
fi
(cd ../rove-web && bunx vite build --config vite.demo.config.ts --outDir "$out" --emptyOutDir --logLevel warn)
(cd ../rove-web && bun scripts/build-relay-shell.ts >/dev/null)
cp ../rove-web/dist/relay/index.html "$out/relay-shell.html"
printf '*\n!.gitignore\n' > "$out/.gitignore"
