import { existsSync, realpathSync, statSync, watch } from "node:fs"
import { join } from "node:path"

const SETTLE_MS = 1_000

interface WatchedWorktree {
  readonly dev: number
  close(): void
  dirty: boolean
}

export interface WorktreeFileWatch {
  unchanged(worktreePath: string): boolean
  markRead(worktreePath: string): void
  retain(worktreePaths: { has(path: string): boolean }): void
  close(): void
}

function belongsTo(root: string, name: string): boolean {
  const first = name.split("/", 1)[0] ?? name
  if (first === ".git") return false
  return existsSync(join(root, first)) || !existsSync(`${root}${first}`)
}

export function createWorktreeFileWatch(watchDir: typeof watch = watch): WorktreeFileWatch {
  const watched = new Map<string, WatchedWorktree | null>()
  const provenDevices = new Set<number>()
  let settledAt = 0

  const resettle = () => {
    settledAt = Date.now() + SETTLE_MS
    for (const entry of watched.values()) if (entry) entry.dirty = true
  }

  const start = (path: string): WatchedWorktree | null => {
    try {
      const root = realpathSync(path)
      const entry: WatchedWorktree = { dev: statSync(root).dev, dirty: true, close: () => watcher.close() }
      const watcher = watchDir(root, { recursive: true, persistent: false }, (_event, filename) => {
        if (entry.dirty && provenDevices.has(entry.dev)) return
        if (filename && !belongsTo(root, String(filename))) return
        entry.dirty = true
        provenDevices.add(entry.dev)
      })
      watcher.on("error", () => {
        watcher.close()
        watched.set(path, null)
        resettle()
      })
      return entry
    } catch {
      return null
    }
  }

  return {
    unchanged(path) {
      if (!watched.has(path)) {
        watched.set(path, start(path))
        resettle()
      }
      const entry = watched.get(path)
      return !!entry && !entry.dirty && provenDevices.has(entry.dev)
    },
    markRead(path) {
      const entry = watched.get(path)
      if (entry && Date.now() >= settledAt) entry.dirty = false
    },
    retain(paths) {
      for (const [path, entry] of watched) {
        if (paths.has(path)) continue
        entry?.close()
        watched.delete(path)
        resettle()
      }
    },
    close() {
      for (const entry of watched.values()) entry?.close()
      watched.clear()
    },
  }
}
