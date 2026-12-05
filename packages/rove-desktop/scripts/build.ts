import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"

function buildMacDisclaim(): string | null {
  if (process.platform !== "darwin") return null
  const root = resolve(import.meta.dir, "..")
  const source = resolve(root, "macos", "rove-disclaim.c")
  const out = resolve(root, "dist", "bin", "rove-disclaim")
  mkdirSync(dirname(out), { recursive: true })
  const common = ["-mmacosx-version-min=11.0", "-O2", "-Wall", "-Wextra", "-Werror", "-o", out, source]
  const universal = spawnSync("cc", ["-arch", "arm64", "-arch", "x86_64", ...common], { encoding: "utf8" })
  if (universal.status !== 0) {
    const native = spawnSync("cc", common, { encoding: "utf8" })
    if (native.status !== 0) {
      console.error(universal.stderr || native.stderr || "failed to compile rove-disclaim")
      process.exit(1)
    }
    console.warn("rove-disclaim: universal build failed; built native architecture only")
  }
  chmodSync(out, 0o755)
  return out
}

const result = await Bun.build({
  entrypoints: ["src/main.ts", "src/preload.ts"],
  outdir: "dist",
  target: "node",
  format: "cjs",
  external: ["electron"],
  sourcemap: "linked",
  define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
const outputs = result.outputs.map((o) => o.path.replace(`${process.cwd()}/`, ""))
const helper = buildMacDisclaim()
if (helper) outputs.push(helper.replace(`${process.cwd()}/`, ""))
console.log(`built ${outputs.join(", ")}`)
