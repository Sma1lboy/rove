import { mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import "../../../scripts/throwaway-test-home.mjs"

const AMBIENT_KEEP = new Set([
  "ROVE_UPDATE_GOLDEN",
  "ROVE_INCLUDE_SOCKET",
  "ROVE_INCLUDE_BEHAVIOR",
  "ROVE_COVERAGE_DAEMON",
])

for (const key of Object.keys(process.env)) {
  if ((key.startsWith("ROVE_") || key.startsWith("ROVE_")) && !AMBIENT_KEEP.has(key)) {
    Reflect.deleteProperty(process.env, key)
  }
}

for (const key of ["CODEX_THREAD_ID", "CLAUDECODE"]) Reflect.deleteProperty(process.env, key)

process.env.ROVE_TEST_BUILTIN_MODS = "kanban,issues"
process.env.ROVE_WORKTREE_POOL_SIZE = "0"

const home = join(tmpdir(), `rove-vitest-home-${process.pid}`)
mkdirSync(home, { recursive: true })
process.env.ROVE_HOME_DIR = home

process.env.GIT_CONFIG_GLOBAL = "/dev/null"
process.env.GIT_CONFIG_SYSTEM = "/dev/null"
