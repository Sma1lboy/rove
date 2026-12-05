#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { sdkNeedsBuild } from "./pre-pr-checks.mjs"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
if (sdkNeedsBuild(ROOT)) {
  const r = spawnSync("bun", ["--filter", "@sma1lboy/rove-plugin-sdk", "build"], { cwd: ROOT, stdio: "inherit" })
  process.exit(r.status ?? 1)
}
