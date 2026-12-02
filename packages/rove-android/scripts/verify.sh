#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if command -v bun >/dev/null 2>&1 && [ -d "../rove-web/node_modules" ]; then
  ./scripts/build-demo-web.sh
fi
npm ci --prefix web --ignore-scripts --no-audit --no-fund
./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug :app:verifyPaparazziDebug
