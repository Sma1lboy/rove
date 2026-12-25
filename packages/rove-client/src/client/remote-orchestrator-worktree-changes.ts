import { type PushedChanges, sameWorktreeChanges } from "../worktree/worktree-changes.ts"

export type WorktreeChangesMap = ReadonlyMap<string, PushedChanges>

export function parseWorktreeChangesPayload(payload: unknown): Map<string, PushedChanges> | null {
  const changes = (payload as { changes?: unknown } | undefined)?.changes
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return null
  const map = new Map<string, PushedChanges>()
  for (const [path, value] of Object.entries(changes as Record<string, unknown>)) {
    const counts = value as
      | { added?: unknown; deleted?: unknown; behind?: unknown; ahead?: unknown; head?: unknown }
      | undefined
    if (typeof counts?.added !== "number" || typeof counts.deleted !== "number") return null
    map.set(path, {
      added: counts.added,
      deleted: counts.deleted,
      ...(typeof counts.behind === "number" ? { behind: counts.behind } : {}),
      ...(typeof counts.ahead === "number" ? { ahead: counts.ahead } : {}),
      ...(typeof counts.head === "string" ? { head: counts.head } : {}),
    })
  }
  const { unreadable, noRepo } = payload as { unreadable?: unknown; noRepo?: unknown }
  const mark = (paths: unknown, as: null | "no-repo") => {
    if (!Array.isArray(paths)) return
    for (const path of paths) if (typeof path === "string" && path.length > 0) map.set(path, as)
  }
  mark(unreadable, null)
  mark(noRepo, "no-repo")
  return map
}

export function sameWorktreeChangesMap(a: WorktreeChangesMap, b: WorktreeChangesMap): boolean {
  if (a.size !== b.size) return false
  for (const [path, counts] of a) {
    if (!b.has(path)) return false
    if (!sameWorktreeChanges(counts, b.get(path) ?? null)) return false
  }
  return true
}
