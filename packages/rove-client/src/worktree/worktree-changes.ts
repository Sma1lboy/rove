import { parsePorcelainRows } from "@sma1lboy/rove-core/lib/pure/git-parsers.ts"
import { runWorktreeGit } from "@sma1lboy/rove-core/worktree/content.ts"
import type { WorktreeChanges } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"

export type { WorktreeChanges }

export type PushedChanges = WorktreeChanges | "no-repo" | null

const ZERO: WorktreeChanges = { added: 0, deleted: 0 }

export function sameWorktreeChanges(a: PushedChanges, b: PushedChanges): boolean {
  if (a === null || b === null || a === "no-repo" || b === "no-repo") return a === b
  return (
    a.added === b.added && a.deleted === b.deleted && a.behind === b.behind && a.ahead === b.ahead && a.head === b.head
  )
}

export function pickPushedChanges(
  pushed: ReadonlyMap<string, PushedChanges> | null | undefined,
  worktreePath: string,
): WorktreeChanges | "unknown" | null {
  if (!pushed) return null
  if (!pushed.has(worktreePath)) return ZERO
  const changes = pushed.get(worktreePath)
  return !changes || changes === "no-repo" ? "unknown" : changes
}

export async function readWorktreeChanges(worktreePath: string): Promise<WorktreeChanges | null> {
  const { status, stdout } = await runWorktreeGit(worktreePath, ["status", "--porcelain=v1"])
  return status === 0 ? parsePorcelain(stdout) : null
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
