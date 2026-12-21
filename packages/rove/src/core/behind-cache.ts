import { readHeadSha, readRefSha, resolveGitDirs } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-probe.ts"

interface DriftEntry {
  readonly head: string
  readonly base: string
  readonly value: unknown
}

const cache = new Map<string, DriftEntry>()

export function resetBehindCache(): void {
  cache.clear()
}

function readShas(worktreePath: string, baseRef: string): { head: string; base: string } | null {
  const dirs = resolveGitDirs(worktreePath)
  if (!dirs) return null
  const head = readHeadSha(dirs)
  const base = readRefSha(dirs, baseRef)
  return head && base ? { head, base } : null
}

export async function driftCached<T>(
  worktreePath: string,
  baseRef: string,
  compute: () => Promise<T | null>,
): Promise<T | null> {
  const shas = readShas(worktreePath, baseRef)
  const hit = shas ? cache.get(worktreePath) : undefined
  if (shas && hit && hit.head === shas.head && hit.base === shas.base) return hit.value as T
  const value = await compute()
  if (shas && value !== null) cache.set(worktreePath, { ...shas, value })
  return value
}
