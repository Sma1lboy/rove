import { spawnSync } from "node:child_process"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"
import { parsePorcelainRows } from "@sma1lboy/rove-core/lib/pure/git-parsers.ts"
import type { WorktreeChanges } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"

export type { WorktreeChanges }

const ZERO: WorktreeChanges = { added: 0, deleted: 0 }

export function sameWorktreeChanges(a: WorktreeChanges | null, b: WorktreeChanges | null): boolean {
  if (a === null || b === null) return a === b
  return (
    a.added === b.added && a.deleted === b.deleted && a.behind === b.behind && a.ahead === b.ahead && a.head === b.head
  )
}

export function pickPushedChanges(
  pushed: ReadonlyMap<string, WorktreeChanges | null> | null | undefined,
  worktreePath: string,
): WorktreeChanges | "unknown" | null {
  if (!pushed) return null
  if (pushed.has(worktreePath)) return pushed.get(worktreePath) ?? "unknown"
  return ZERO
}

export function readWorktreeChanges(worktreePath: string): WorktreeChanges | null {
  if (!worktreePath) return null
  try {
    recordSpawn("sidebar.worktreeChangesSync", ["git", "status", "--porcelain=v1"], worktreePath)
    const out = spawnSync("git", ["status", "--porcelain=v1"], {
      cwd: worktreePath,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: readOnlyGitProcessEnv(),
    })
    if (out.status !== 0 || out.stdout === undefined || out.stdout === null) return null
    return parsePorcelain(out.stdout)
  } catch {
    return null
  }
}

export function parsePorcelain(text: string): WorktreeChanges {
  let added = 0
  let deleted = 0
  for (const { x, y } of parsePorcelainRows(text)) {
    if (x === "D" || y === "D") deleted += 1
    else added += 1
  }
  return { added, deleted }
}
