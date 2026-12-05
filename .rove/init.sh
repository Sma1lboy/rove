#!/bin/sh
set -eu

node scripts/ensure-opentui-submodule.mjs

if [ ! -d node_modules ] || [ ! -d vendor/opentui/packages/core/node_modules ]; then
  bun install --frozen-lockfile
elif [ ! -f vendor/opentui/packages/core/dist/index.d.ts ] || [ ! -f vendor/opentui/packages/react/dist/src/index.d.ts ]; then
  bun run build:opentui-types
fi
