import { mkdirSync, rmSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const extDir = resolve(root, "extension")
const pubDir = resolve(root, "public")
const outZip = resolve(pubDir, "promo-kit-x-draft-extension.zip")

mkdirSync(pubDir, { recursive: true })
rmSync(outZip, { force: true })

const proc = Bun.spawnSync(
  ["zip", "-r", "-q", outZip, "manifest.json", "background.js", "content-kit.js", "x-runner.js"],
  {
    cwd: extDir,
  },
)
if (proc.exitCode !== 0) {
  throw new Error(`zip failed: ${proc.stderr.toString()}`)
}
console.log(`packed ${outZip} (${Bun.file(outZip).size} bytes)`)
