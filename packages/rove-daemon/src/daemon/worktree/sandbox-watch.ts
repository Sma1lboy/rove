import { existsSync, readFileSync, rmSync, statSync } from "node:fs"
import { readRoveEnv } from "../../compat-env.ts"

export const SANDBOX_TTL_MS = 6 * 60 * 60 * 1000
export const SANDBOX_WATCH_MS = 60_000

export const SANDBOX_WATCH_ENV = {
  codeDir: "SANDBOX_CODE_DIR",
  lease: "SANDBOX_LEASE",
  ownerTask: "SANDBOX_OWNER_TASK",
  ownerTasks: "SANDBOX_OWNER_TASKS",
} as const

export interface SandboxWatch {
  readonly codeDir?: string
  readonly lease?: string
  readonly ownerTask?: string
  readonly ownerTasks?: string
}

export function sandboxWatchFromEnv(env: NodeJS.ProcessEnv = process.env): SandboxWatch | null {
  const watch: Record<string, string> = {}
  for (const [key, suffix] of Object.entries(SANDBOX_WATCH_ENV)) {
    const value = readRoveEnv(suffix, env)?.trim()
    if (value) watch[key] = value
  }
  return Object.keys(watch).length > 0 ? watch : null
}

function ownerTaskGone(tasksPath: string, taskId: string): boolean {
  if (!existsSync(tasksPath)) return true
  try {
    const index = JSON.parse(readFileSync(tasksPath, "utf8")) as { tasks?: { id?: string }[] }
    return Array.isArray(index.tasks) && !index.tasks.some((task) => task.id === taskId)
  } catch {
    return false
  }
}

export function sandboxInactiveReason(watch: SandboxWatch, now: number, ttlMs = SANDBOX_TTL_MS): string | null {
  if (watch.codeDir && !existsSync(watch.codeDir)) return `code directory ${watch.codeDir} is gone`
  if (watch.lease) {
    if (!existsSync(watch.lease)) return "lease was dropped"
    if (now - statSync(watch.lease).mtimeMs >= ttlMs) return "lease expired (unused for 6h)"
  }
  if (watch.ownerTask && watch.ownerTasks && ownerTaskGone(watch.ownerTasks, watch.ownerTask)) {
    return `task ${watch.ownerTask} that started it was deleted`
  }
  return null
}

export function startSandboxWatch(
  watch: SandboxWatch,
  retire: (reason: string) => Promise<void>,
  everyMs = SANDBOX_WATCH_MS,
): () => void {
  let retiring = false
  const timer = setInterval(() => {
    if (retiring) return
    const reason = sandboxInactiveReason(watch, Date.now())
    if (!reason) return
    retiring = true
    if (watch.lease) rmSync(watch.lease, { force: true })
    void retire(reason)
  }, everyMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
