import { existsSync, readFileSync, readdirSync, statSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { isProcessAlive, removeStaleLock } from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"

const TMP_MAX_AGE_MS = 5 * 60_000

export interface IndexSweepResult {
  readonly tmp: readonly string[]
  readonly tmpBytes: number
  readonly lock: boolean
}

export function sweepIndexLeftovers(stateDir: string, now = Date.now()): IndexSweepResult {
  const tmp: string[] = []
  let tmpBytes = 0
  let entries: string[]
  try {
    entries = readdirSync(stateDir)
  } catch {
    return { tmp, tmpBytes, lock: false }
  }

  for (const name of entries) {
    if (!name.startsWith("tasks.json.") || !name.endsWith(".tmp")) continue
    const path = join(stateDir, name)
    try {
      const stat = statSync(path)
      if (now - stat.mtimeMs < TMP_MAX_AGE_MS) continue
      unlinkSync(path)
      tmp.push(path)
      tmpBytes += stat.size
    } catch {}
  }

  return { tmp, tmpBytes, lock: clearStaleLock(join(stateDir, "tasks.json.lock")) }
}

function clearStaleLock(lockPath: string): boolean {
  let holder: string
  try {
    holder = readFileSync(lockPath, "utf8").trim()
  } catch {
    return false
  }
  const pid = Number.parseInt(holder, 10)
  if (Number.isFinite(pid) && pid > 0 && isProcessAlive(pid)) return false
  try {
    removeStaleLock(lockPath, holder)
  } catch {
    return false
  }
  return !existsSync(lockPath)
}
