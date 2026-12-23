import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"

const SHIM_DIR = "/usr/bin"

function xcodeGitDir() {
  const found = spawnSync("xcrun", ["-f", "git"], { encoding: "utf8" })
  const git = found.status === 0 ? found.stdout.trim() : ""
  return git.endsWith("/git") && existsSync(git) ? git.slice(0, -"/git".length) : null
}

export function pathWithRealGit(path, { hasGit = (dir) => existsSync(join(dir, "git")), realGitDir = xcodeGitDir } = {}) {
  const dirs = path.split(delimiter)
  const first = dirs.findIndex((dir) => dir && hasGit(dir))
  if (dirs[first] !== SHIM_DIR) return path
  const real = realGitDir()
  return real ? [...dirs.slice(0, first), real, ...dirs.slice(first)].join(delimiter) : path
}

export function useOwnTemp() {
  const parent = process.platform === "win32" ? tmpdir() : "/tmp"
  const dir = mkdtempSync(join(realpathSync(parent), "rove-t-"))
  for (const key of ["TMPDIR", "TMP", "TEMP"]) process.env[key] = dir
  process.on("exit", () => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    } catch (err) {
      console.warn(`warning: could not remove ${dir}: ${err.message}`)
    }
  })
  for (const [signal, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]]) process.once(signal, () => process.exit(code))
  return dir
}

export function setUpRunEnv() {
  useOwnTemp()
  if (process.platform === "darwin") process.env.PATH = pathWithRealGit(process.env.PATH ?? "")
}
