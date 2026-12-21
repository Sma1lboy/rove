import { reconcileStableRows } from "@sma1lboy/rove-core/lib/pure/display/stable-rows.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { pathIdentity, pathSyntax } from "@sma1lboy/rove-daemon/path-identity.ts"

export type TaskSortMode = "default" | "recent" | "attention" | "name"

export type SidebarRow = { kind: "task"; task: Task; flatIndex: number }

export function compareNewest(a: Task, b: Task): number {
  const byTime = Date.parse(b.createdAt) - Date.parse(a.createdAt)
  if (Number.isFinite(byTime) && byTime !== 0) return byTime
  return String(b.id).localeCompare(String(a.id))
}

export function compareRecent(a: Task, b: Task): number {
  const byTime = taskTime(b) - taskTime(a)
  if (byTime !== 0) return byTime
  return String(b.id).localeCompare(String(a.id))
}

export const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

export function compareName(a: Task, b: Task): number {
  const byName = nameCollator.compare(a.title.trim(), b.title.trim())
  if (byName !== 0) return byName
  return String(a.id).localeCompare(String(b.id))
}

export function taskTime(task: Task): number {
  const parsed = Date.parse(task.updatedAt || task.createdAt)
  return Number.isFinite(parsed) ? parsed : 0
}

export function repoBasename(repo: string): string {
  return pathSyntax(repo).basename(repo) || repo
}

export function sidebarProjectKey(repo: string, machineId = "local"): string {
  const path = pathIdentity(repo.trim()) || repo
  return machineId === "local" ? path : `${machineId}\u0000${path}`
}

export function sidebarProjectKeyOfTask(task: Pick<Task, "repo" | "origin">): string {
  return sidebarProjectKey(task.repo, task.origin?.machineId ?? "local")
}

export type ProjectKeyOf = (task: Pick<Task, "repo" | "origin" | "repoId">) => string

function isLocalTask(task: Pick<Task, "origin">): boolean {
  return (task.origin?.machineId ?? "local") === "local"
}

export function isNoProjectTask(task: Task): boolean {
  return isUngrouped(task)
}

export function sidebarProjectKeyResolver(tasks: readonly Task[]): ProjectKeyOf {
  const counted = tasks.filter((task) => {
    const phase = task.deletion?.phase
    if (phase === "queued" || phase === "running") return false
    return !isNoProjectTask(task)
  })
  const repoIdOf = new Map<string, string>()
  for (const task of counted) {
    if (!task.repoId) continue
    const key = sidebarProjectKeyOfTask(task)
    if (!repoIdOf.has(key)) repoIdOf.set(key, task.repoId)
  }
  if (repoIdOf.size === 0) return sidebarProjectKeyOfTask
  const home = new Map<string, { key: string; rank: number }>()
  for (const task of counted) {
    const key = sidebarProjectKeyOfTask(task)
    const id = repoIdOf.get(key)
    if (!id) continue
    const rank = isLocalTask(task) ? 0 : 1
    const current = home.get(id)
    if (!current || rank < current.rank) home.set(id, { key, rank })
  }
  return (task) => {
    const key = sidebarProjectKeyOfTask(task)
    const id = repoIdOf.get(key)
    return (id && home.get(id)?.key) || key
  }
}

function repoIdTail(id: string): string | null {
  return id.startsWith("root:") ? null : id.split("/").slice(-2).join("/")
}

export interface LabelledProject {
  readonly repo: string
  readonly repoId?: string
}

export function sidebarRepoLabel(project: LabelledProject, all: readonly LabelledProject[]): string {
  const base = repoBasename(project.repo)
  const others = all.filter((other) => other !== project && repoBasename(other.repo) === base)
  if (others.length === 0) return base
  const id = project.repoId
  const tail = id ? repoIdTail(id) : null
  if (id && tail) {
    const tailRepeats = others.some((other) => other.repoId && other.repoId !== id && repoIdTail(other.repoId) === tail)
    return tailRepeats ? id : tail
  }
  return sidebarProjectLabel(
    project.repo,
    others.map((other) => other.repo),
  )
}

export interface LabelledRepo {
  readonly repo: string
  readonly hostLabel?: string
}

export function sidebarProjectLabel(
  repo: string,
  repos: readonly (string | LabelledRepo)[],
  hostLabel?: string,
): string {
  const base = repoBasename(repo)
  const host = hostLabel ?? ""
  const others = repos
    .map((entry) => (typeof entry === "string" ? { repo: entry } : entry))
    .filter((entry) => entry.repo !== repo || (entry.hostLabel ?? "") !== host)
  const collisions = others.filter((entry) => repoBasename(entry.repo) === base)
  if (collisions.length === 0) return base
  if (collisions.some((entry) => (entry.hostLabel ?? "") === host)) {
    const tail = pathTail(repo)
    const tailRepeats = collisions.some((entry) => (entry.hostLabel ?? "") !== host && pathTail(entry.repo) === tail)
    return tailRepeats && host ? `${host}:${tail}` : tail
  }
  return host ? `${host}:${base}` : base
}

function pathTail(repo: string): string {
  const syntax = pathSyntax(repo)
  return syntax.normalize(repo).split(syntax.sep).filter(Boolean).slice(-2).join("/")
}

export function resolveCursorTarget(selectedId: string | null, flatIds: readonly string[], cursor: number): number {
  const len = flatIds.length
  if (selectedId === null) {
    if (cursor === -1 && len > 0) return 0
    if (cursor >= len) return Math.max(0, len - 1)
    if (len === 0) return -1
    return cursor
  }
  const idx = flatIds.indexOf(selectedId)
  if (idx >= 0) return idx
  if (len === 0) return -1
  if (cursor < 0 || cursor >= len) return len - 1
  return cursor
}

export function sameSidebarRowTask(a: Task, b: Task): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.kind === b.kind &&
      a.title === b.title &&
      a.repo === b.repo &&
      a.branch === b.branch &&
      a.worktreePath === b.worktreePath &&
      a.status === b.status &&
      a.pinned === b.pinned &&
      a.vendor === b.vendor)
  )
}

export function reconcileSidebarRows(prev: readonly SidebarRow[], next: readonly SidebarRow[]): readonly SidebarRow[] {
  return reconcileStableRows(
    prev,
    next,
    (row) => row.task.id,
    (a, b) => a.flatIndex === b.flatIndex && sameSidebarRowTask(a.task, b.task),
    { samePosition: true },
  )
}
