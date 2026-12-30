import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const ROVE = resolve(import.meta.dirname, "../../../rove")
const WINDOWS = process.platform === "win32"

export interface Core {
  readonly version: string
  readonly dir: string
  readonly argv: readonly string[]
}

const coreAt = (version: string, dir: string): Core => ({
  version,
  dir,
  argv: [process.execPath, join(dir, "dist/cli/rove.js")],
})

function install(root: string, version: string): string {
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, "package.json"), '{"private":true}')
  execFileSync(process.execPath, ["add", `@sma1lboy/rove@${version}`], { cwd: root, stdio: "pipe" })
  return join(root, "node_modules/@sma1lboy/rove")
}

export function published(root: string, version: string): Core {
  const at = join(root, version)
  const dir = join(at, "node_modules/@sma1lboy/rove")
  return coreAt(version, existsSync(dir) ? dir : install(at, version))
}

export function stamped(root: string, version: string, folder = version): Core {
  const at = join(root, folder)
  const dir = join(at, "node_modules/@sma1lboy/rove")
  if (existsSync(dir)) return coreAt(version, dir)
  const built = JSON.parse(readFileSync(join(ROVE, "package.json"), "utf8")).version as string
  install(at, "0.9.357")
  putBuild(dir, built, version)
  return coreAt(version, dir)
}

export function putBuild(dir: string, built: string, version: string): void {
  rmSync(dir, { recursive: true })
  mkdirSync(dir, { recursive: true })
  cpSync(join(ROVE, "dist"), join(dir, "dist"), { recursive: true })
  const manifest = JSON.parse(readFileSync(join(ROVE, "package.json"), "utf8"))
  writeFileSync(join(dir, "package.json"), JSON.stringify({ ...manifest, version }))
  let named = 0
  const cli = join(dir, "dist/cli")
  for (const name of readdirSync(cli)) {
    if (!/\.m?js$/.test(name)) continue
    const text = readFileSync(join(cli, name), "utf8")
    const next = text.replaceAll(`version:"${built}"`, `version:"${version}"`)
    if (next === text) continue
    named++
    writeFileSync(join(cli, name), next)
  }
  if (named === 0) throw new Error(`the build names no version ${built}: run \`bun run build\``)
}

export function breakDaemon(core: Core): void {
  const run = join(core.dir, "dist/cli/rove-run.js")
  const [first = "", ...rest] = readFileSync(run, "utf8").split("\n")
  const stop = 'if (process.argv.includes("daemon") && process.argv.includes("start")) process.exit(3)'
  writeFileSync(run, [first, stop, ...rest].join("\n"))
}

export const BUN_DIR = join(process.execPath, "..")
export const SYSTEM_PATH = WINDOWS ? (process.env.PATH ?? "") : "/usr/bin:/bin:/usr/sbin:/sbin"
