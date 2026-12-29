import type { TaskRow } from "rove-bridge/protocol"

export const KEEP_ALIVE_SESSIONS = 4

export function nextKeepAliveTasks(
  prev: readonly TaskRow[],
  current: TaskRow | null,
  hasBrowser: (taskId: string) => boolean,
  liveTasks?: readonly TaskRow[],
  cap = KEEP_ALIVE_SESSIONS,
): TaskRow[] {
  const byId = liveTasks ? new Map(liveTasks.map((row) => [row.id, row])) : null
  const kept: TaskRow[] = []
  const seen = new Set<string>()
  const push = (row: TaskRow | undefined) => {
    if (!row || seen.has(row.id) || !hasBrowser(row.id)) return
    seen.add(row.id)
    kept.push(byId?.get(row.id) ?? row)
  }
  if (current) push(current)
  for (const row of prev) {
    if (kept.length >= cap) break
    if (byId && !byId.has(row.id)) continue
    push(row)
  }
  return kept.slice(0, cap)
}
