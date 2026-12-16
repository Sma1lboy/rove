import type { DiffFileRow, TaskRow } from "rove-bridge/protocol"

export const PAGE = 4
export const LIMIT = 12

function available(row: TaskRow) {
  return !row.noProject && !row.noWorktree && !row.archived && !row.deleting && !row.machine?.stale
}

function checkout(row: TaskRow) {
  return JSON.stringify([row.machine?.id, row.workspaceOn, row.workspace ?? row.sharesWorkspaceOf ?? row.id])
}

export function peers(tasks: readonly TaskRow[], current: TaskRow) {
  if (!available(current)) return []
  const seen = new Set([checkout(current)])
  return tasks.filter((row) => {
    if (row.id === current.id || !available(row)) return false
    const same =
      current.repoId && row.repoId
        ? current.repoId === row.repoId
        : current.repo &&
          current.repo === row.repo &&
          current.machine?.id === row.machine?.id &&
          current.workspaceOn === row.workspaceOn
    const key = checkout(row)
    if (!same || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function revision(rows: readonly TaskRow[]) {
  return JSON.stringify(rows.map((r) => [r.id, checkout(r), r.branch, r.baseRef, r.changes]))
}

export type Match = { id: string; here: DiffFileRow; there: DiffFileRow }

export async function compareFiles(
  files: readonly DiffFileRow[],
  path: string,
  ids: readonly string[],
  read: (id: string) => Promise<readonly DiffFileRow[]>,
  signal: AbortSignal,
) {
  const mine = new Map<string, DiffFileRow>()
  for (const file of files) if (path === "." || file.path === path) mine.set(file.path, file)
  const matches: Match[] = []
  let count = 0
  let failed = 0
  for (const id of ids.slice(0, PAGE)) {
    if (signal.aborted || !mine.size) break
    try {
      const rows = await read(id)
      if (signal.aborted) break
      for (const there of rows) {
        const here = mine.get(there.path)
        if (!here) continue
        count++
        if (matches.length < LIMIT) matches.push({ id, here, there })
      }
    } catch {
      failed++
    }
  }
  return { matches, count, failed }
}
