import type { DiffFileRow, TaskRow } from "rove-bridge/protocol"

export const PEERS = 8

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

const hasWork = ({ changes }: TaskRow) =>
  !changes || !("added" in changes) || changes.added + changes.deleted > 0 || (changes.ahead ?? 1) > 0

export const worthAsking = (rows: readonly TaskRow[]) => rows.filter(hasWork).slice(0, PEERS)

export interface Other {
  readonly id: string
  readonly there: DiffFileRow
}

export async function othersChanging(
  files: readonly DiffFileRow[],
  path: string,
  ids: readonly string[],
  read: (id: string) => Promise<readonly DiffFileRow[]>,
  signal: AbortSignal,
): Promise<ReadonlyMap<string, readonly Other[]>> {
  const mine = new Set(files.flatMap((file) => (path === "." || file.path === path ? [file.path] : [])))
  const found = new Map<string, Other[]>()
  for (const id of ids) {
    if (signal.aborted || !mine.size) break
    const rows = await read(id).catch(() => [])
    if (signal.aborted) break
    for (const there of rows)
      if (mine.has(there.path)) found.set(there.path, [...(found.get(there.path) ?? []), { id, there }])
  }
  return found
}
