import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type TaskRepoView, taskRepos } from "@sma1lboy/rove-daemon/task-tree.ts"
import { trustEngineWorktree } from "./trust-worktree.ts"

export async function launchReposOf(link: DaemonRpcClient, taskId: string): Promise<TaskRepoView[] | undefined> {
  const get = async (id: string) => (await link.request<{ task: SerializedTask }>("task.get", { taskId: id })).task
  const task = await get(taskId)
  const owner = task.sharesWorkspaceOf ? await get(task.sharesWorkspaceOf) : task
  return owner.extraRepos?.length ? taskRepos(owner) : undefined
}

export function exposedRepos(repos: readonly TaskRepoView[] | undefined): TaskRepoView[] | undefined {
  const live = (repos ?? []).filter((r) => r.worktreePath.length > 0)
  return live.length > 1 ? live : undefined
}

export function repoEnv(repos: readonly TaskRepoView[]): [name: string, value: string][] {
  const exposed = exposedRepos(repos)
  if (!exposed) return []
  const listed = exposed.map((r) => ({ name: r.name, path: r.worktreePath, branch: r.branch, primary: r.primary }))
  const env: [string, string][] = [["ROVE_TASK_REPOS", JSON.stringify(listed)]]
  const used = new Set<string>()
  for (const repo of exposed) {
    const base = `ROVE_REPO_${repo.name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`
    let key = base
    for (let n = 2; used.has(key); n++) key = `${base}_${n}`
    used.add(key)
    env.push([key, repo.worktreePath])
  }
  return env
}

export function multiRepoNote(repos: readonly TaskRepoView[]): string {
  const primary = repos.find((r) => r.primary)
  const others = repos
    .filter((r) => !r.primary)
    .map((r) => `${r.name} -> ${r.worktreePath} (branch ${r.branch})`)
    .join("; ")
  return `This task spans repos. Primary (cwd): ${primary?.name ?? "?"}. Also checked out: ${others}. $ROVE_TASK_REPOS lists them all.`
}

export function trustExtraRepos(vendor: VendorId | undefined, repos: readonly TaskRepoView[] | undefined): void {
  for (const repo of repos ?? []) if (!repo.primary) trustEngineWorktree(vendor, repo.worktreePath)
}
