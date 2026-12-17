import type { TaskDispatcherGroup, TaskExtraRepo, TaskPRStatus } from "./daemon/contracts/contracts.ts"
import { pathSyntax } from "./path-identity.ts"

export interface TreeTask {
  readonly id: string
  readonly parentTaskId?: string
  readonly sharesWorkspaceOf?: string
  readonly worktreePath?: string | null
  readonly cwdSubpath?: string
  readonly worktreeOnly?: boolean
  readonly dispatcher?: { readonly taskId: string } | null
}

export function childrenOf<T extends TreeTask>(tasks: readonly T[], id: string): T[] {
  return tasks.filter((task) => task.parentTaskId === id)
}

export function workspaceOwnerId(task: TreeTask): string {
  return task.sharesWorkspaceOf ?? task.id
}

export function isSharedChild(task: TreeTask): boolean {
  return task.sharesWorkspaceOf !== undefined
}

export function lineageRootId(tasks: readonly TreeTask[], id: string): string {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const seen = new Set<string>()
  let current = id
  for (;;) {
    seen.add(current)
    const up = byId.get(current)?.parentTaskId
    if (!up || seen.has(up) || !byId.has(up)) return current
    current = up
  }
}

export function subtreeIds(tasks: readonly TreeTask[], id: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const visit = (current: string): void => {
    if (seen.has(current)) return
    seen.add(current)
    for (const child of childrenOf(tasks, current)) visit(child.id)
    out.push(current)
  }
  visit(id)
  return out
}

export function withOwnedCheckouts(tasks: readonly TreeTask[], ids: readonly string[]): string[] {
  const covered = new Set(ids)
  const owned = tasks.filter(
    (task) =>
      task.worktreeOnly === true &&
      !covered.has(task.id) &&
      covered.has(task.parentTaskId ?? task.dispatcher?.taskId ?? ""),
  )
  return [...owned.map((task) => task.id), ...ids]
}

export function deletionTargets(tasks: readonly TreeTask[], id: string, cascade?: boolean): string[] {
  return withOwnedCheckouts(tasks, cascade ? subtreeIds(tasks, id) : [id])
}

export function taskCwd(task: Pick<TreeTask, "worktreePath" | "cwdSubpath">): string {
  const root = task.worktreePath ?? ""
  if (!root || !task.cwdSubpath) return root
  return pathSyntax(root).join(root, task.cwdSubpath)
}

export function gitRepoOf(task: { readonly repo: string; readonly gitRepo?: string }): string {
  return task.gitRepo || task.repo
}

export const MULTI_REPO_CAP = 8

export const REPO_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/

export interface RepoTask extends TreeTask {
  readonly repo: string
  readonly gitRepo?: string
  readonly branch: string
  readonly baseRef?: string
  readonly prStatus?: TaskPRStatus
  readonly extraRepos?: readonly TaskExtraRepo[]
}

export interface TaskRepoView {
  readonly name: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath: string
  readonly baseRef?: string
  readonly prStatus?: TaskPRStatus
  readonly primary: boolean
}

export function repoNameOf(repoPath: string): string {
  const base = pathSyntax(repoPath)
    .basename(repoPath)
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/^[.-]+/, "")
  return base || "repo"
}

export function uniqueRepoName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name
  for (let n = 2; ; n++) if (!taken.has(`${name}-${n}`)) return `${name}-${n}`
}

export function taskRepos(task: RepoTask, tasks?: readonly RepoTask[]): TaskRepoView[] {
  const holder = (task.sharesWorkspaceOf && tasks?.find((t) => t.id === task.sharesWorkspaceOf)) || task
  const extras = holder.extraRepos ?? []
  const primaryRepo = gitRepoOf(task)
  const primaryName = uniqueRepoName(repoNameOf(primaryRepo), new Set(extras.map((e) => e.name)))
  return [
    {
      name: primaryName,
      repo: primaryRepo,
      branch: task.branch,
      worktreePath: task.worktreePath ?? "",
      ...(task.baseRef ? { baseRef: task.baseRef } : {}),
      ...(task.prStatus ? { prStatus: task.prStatus } : {}),
      primary: true,
    },
    ...extras.map((e) => ({
      name: e.name,
      repo: e.repo,
      branch: e.branch,
      worktreePath: e.worktreePath,
      ...(e.baseRef ? { baseRef: e.baseRef } : {}),
      ...(e.prStatus ? { prStatus: e.prStatus } : {}),
      primary: false,
    })),
  ]
}

export function taskWorktreePaths(task: RepoTask, tasks?: readonly RepoTask[]): string[] {
  return taskRepos(task, tasks)
    .map((r) => r.worktreePath)
    .filter((p) => p.length > 0)
}

function prRank(pr: TaskPRStatus): number {
  if (pr.checkState === "failing") return 0
  if (pr.checkState === "pending") return 1
  return pr.lifecycle === "merged" ? 3 : 2
}

export function rollupPr(task: {
  readonly prStatus?: TaskPRStatus
  readonly extraRepos?: readonly Pick<TaskExtraRepo, "prStatus">[]
}): TaskPRStatus | undefined {
  let worst: TaskPRStatus | undefined
  for (const pr of [task.prStatus, ...(task.extraRepos ?? []).map((e) => e.prStatus)]) {
    if (pr && (!worst || prRank(pr) < prRank(worst))) worst = pr
  }
  return worst
}

export function pickRepos(task: RepoTask, only?: string): TaskRepoView[] {
  const all = taskRepos(task)
  if (!only) return all
  const picked = all.filter((r) => r.name === only)
  if (picked.length === 0) {
    throw new Error(`UNKNOWN_REPO: no repo named '${only}' in this task (repos: ${all.map((r) => r.name).join(", ")})`)
  }
  return picked
}

export function coerceDispatcherGroup(value: unknown): TaskDispatcherGroup | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const g = value as Record<string, unknown>
  if (typeof g.id !== "string" || !g.id || !Number.isInteger(g.seq) || typeof g.botId !== "string" || !g.botId)
    return undefined
  return { id: g.id, seq: g.seq as number, botId: g.botId, ...(typeof g.thread === "string" && { thread: g.thread }) }
}
