#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { missingSubmodules } from "./ensure-submodules.mjs"
import { sdkNeedsBuild } from "./pre-pr-checks.mjs"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const missing = missingSubmodules(ROOT)
if (missing) {
  console.error(missing)
  process.exit(1)
}
if (
  !existsSync(join(ROOT, "vendor/opentui/packages/core/dist/index.d.ts")) ||
  !existsSync(join(ROOT, "vendor/opentui/packages/react/dist/src/index.d.ts"))
) {
  const r = spawnSync("bun", ["run", "build:opentui-types"], { cwd: ROOT, stdio: "inherit" })
  if ((r.status ?? 1) !== 0) process.exit(r.status ?? 1)
}
if (sdkNeedsBuild(ROOT)) {
  const r = spawnSync("bun", ["--filter", "@sma1lboy/rove-mod-sdk", "build"], { cwd: ROOT, stdio: "inherit" })
  process.exit(r.status ?? 1)
}
