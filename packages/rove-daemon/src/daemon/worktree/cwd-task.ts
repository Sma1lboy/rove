import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { pathIdentity as normalize, pathSyntax, pathWithin, samePath } from "../../path-identity.ts"

export interface CwdMatchTask {
  readonly id: string
  readonly worktreePath?: string | null
  readonly repo?: string | null
  readonly sharesWorkspaceOf?: string | null
  readonly extraRepos?: ReadonlyArray<{ readonly worktreePath: string }> | null
  readonly ptyAlias?: { readonly taskId: string; readonly tabId: string } | null
}

function ownerFirst(a: CwdMatchTask, b: CwdMatchTask): number {
  const rank = (t: CwdMatchTask) => (t.sharesWorkspaceOf ? 1 : 0)
  return rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

export function resolvePtyOwner(tasks: ReadonlyArray<CwdMatchTask>, taskId: string, tabId: string | undefined): string {
  if (!tabId) return taskId
  const aliased = tasks.find((t) => t.ptyAlias?.taskId === taskId && t.ptyAlias.tabId === tabId)
  return aliased?.id ?? taskId
}

function crossesRepoBoundary(wt: string, cwd: string): boolean {
  const syntax = pathSyntax(cwd)
  for (let dir = cwd; !samePath(dir, wt); dir = syntax.dirname(dir)) {
    if (existsSync(syntax.join(dir, ".git"))) return true
    if (samePath(dir, syntax.dirname(dir))) break
  }
  return false
}

function worktreesOf(t: CwdMatchTask): string[] {
  return [t.worktreePath, ...(t.extraRepos ?? []).map((x) => x.worktreePath)].filter((p): p is string => !!p)
}

export function matchTaskByCwd(tasks: ReadonlyArray<CwdMatchTask>, cwd: string): string | undefined {
  const target = normalize(cwd)
  let best: CwdMatchTask | undefined
  let bestWt = ""
  for (const t of tasks) {
    for (const worktree of worktreesOf(t)) {
      const wt = normalize(worktree)
      if (pathWithin(wt, target) === null) continue
      if (samePath(wt, homedir()) && !samePath(wt, target)) continue
      if (!best || wt.length > bestWt.length || (wt.length === bestWt.length && ownerFirst(t, best) < 0)) {
        best = t
        bestWt = wt
      }
    }
  }
  if (best && crossesRepoBoundary(bestWt, target)) return undefined
  return best?.id
}

export function tasksAtWorktreePath(tasks: ReadonlyArray<CwdMatchTask>, worktreePath: string): string[] {
  const target = normalize(worktreePath)
  return tasks
    .filter((t) => worktreesOf(t).some((wt) => normalize(wt) === target))
    .sort(ownerFirst)
    .map((t) => t.id)
}
