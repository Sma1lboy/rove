import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { canonicalize } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import { getSavedRepos, isRemoteRepoKey, resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { ProjectRow, ProjectUse } from "@sma1lboy/rove-daemon/daemon/runtime/runtime.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import type { VerbContext } from "../verbs/types.ts"
import { refused } from "./file-limit.ts"

const ONLY: Readonly<Record<ProjectUse, string>> = {
  asks: "ask about its projects and their worktrees",
  adopts: "adopt worktrees of its projects",
  removes: "remove worktrees of its projects",
}

function same(left: string, right: string): boolean {
  if (left === right) return true
  return !isRemoteRepoKey(left) && !isRemoteRepoKey(right) && samePath(canonicalize(left), canonicalize(right))
}

const isOwnRoot = (repo: string): boolean => isRemoteRepoKey(repo) || same(resolveMainRepoRoot(repo), repo)

function projectsOf(tasks: readonly ProjectRow[]): string[] {
  const used = tasks.flatMap((task) =>
    task.kind === "dir" && !isOwnRoot(task.repo) ? [] : [task.repo, task.gitRepo ?? ""],
  )
  return [...new Set([...getSavedRepos(), ...used])].filter(Boolean)
}

async function isWorktreeOf(repos: readonly string[], path: string): Promise<boolean> {
  const { GitWorktreeManager } = await import("@sma1lboy/rove-core/orchestrator/worktree/manager.ts")
  const manager = new GitWorktreeManager()
  for (const repo of repos) {
    if (isRemoteRepoKey(repo)) continue
    const trees = await manager.listAdoptablePaths(repo).catch(() => [])
    if (trees.some((tree) => same(tree.path, path))) return true
  }
  return false
}

async function isKnown(tasks: readonly ProjectRow[], path: string, use: ProjectUse): Promise<boolean> {
  if (path.split(/[\\/]/).includes("..")) return false
  const trees = tasks.flatMap((task) => [task.worktreePath, ...(task.extraRepos ?? []).map((r) => r.worktreePath)])
  if (use !== "adopts" && trees.some((tree) => tree && same(tree, path))) return true
  const projects = projectsOf(tasks)
  return use === "removes" ? isWorktreeOf(projects, path) : projects.some((repo) => same(repo, path))
}

export async function refuseUnknownProject(
  limit: string,
  tasks: readonly ProjectRow[],
  path: string,
  use: ProjectUse,
): Promise<void> {
  if (await isKnown(tasks, path, use)) return
  const what = use === "removes" ? "a worktree of a project" : "a project"
  const allow = "ask about any folder, switch the server to standard mode: rove mcp enable --mode standard"
  throw refused(`${path} is not ${what} on this machine`, limit, `can only ${ONLY[use]}`, allow)
}

export async function refuseProject(ctx: VerbContext, path: string, use: ProjectUse): Promise<void> {
  const limit = ctx.caller.insideWorktree
  if (limit === undefined) return
  const rows = await taskRows(daemonOf(ctx), ["kind", "repo", "gitRepo", "worktreePath", "extraRepos"])
  await refuseUnknownProject(limit, rows, path, use)
}
