import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD) process.exit(0)
if (process.env.CI && process.env.ROVE_DESKTOP_ELECTRON !== "1") process.exit(0)
const require = createRequire(import.meta.url)
const electronDir = dirname(require.resolve("electron/package.json"))
if (existsSync(join(electronDir, "dist"))) process.exit(0)
const installer = join(electronDir, "install.js")
if (!existsSync(installer)) process.exit(0)
console.log("rove-desktop: downloading the Electron runtime")
const run = spawnSync(process.execPath, [installer], { stdio: "inherit" })
process.exit(run.status ?? 0)
