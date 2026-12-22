import { samePath } from "../../../path-identity.ts"
import { gitRepoOf } from "../../../task-tree.ts"
import { workspaceBackendId } from "../../../workspace.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

function isRemotePath(value: string): boolean {
  return value.startsWith("ssh://")
}

export const SPOTLIGHT_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "worktree.spotlightEnable",
    blocking: true,
    async handle(payload, ctx) {
      if (!ctx.spotlight) {
        throw new Error("SPOTLIGHT_UNSUPPORTED: spotlight is not available in this daemon runtime")
      }
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      if (task.archived === true) {
        throw new Error(`SPOTLIGHT_REFUSED: task ${taskId} is archived; unarchive it first`)
      }
      if (task.deletion) {
        throw new Error(`SPOTLIGHT_REFUSED: task ${taskId} is being deleted`)
      }
      const owner = (task.sharesWorkspaceOf ? ctx.orch.getTask(task.sharesWorkspaceOf) : undefined) ?? task
      if (owner.deletion) {
        throw new Error(`SPOTLIGHT_REFUSED: task ${owner.id} is being deleted`)
      }
      const repo = gitRepoOf(owner)
      const backend = workspaceBackendId(owner)
      if (backend === "remote" || isRemotePath(repo) || isRemotePath(owner.worktreePath)) {
        throw new Error("SPOTLIGHT_UNSUPPORTED: remote tasks cannot be spotlighted to a local main repo")
      }
      if (backend === "layerfs") {
        throw new Error(
          "SPOTLIGHT_UNSUPPORTED: layerfs tasks cannot be spotlighted; only local git worktrees are supported",
        )
      }
      if (owner.kind === "dir" || backend === "borrowed") {
        throw new Error("SPOTLIGHT_UNSUPPORTED: directory tasks already operate directly in the repository checkout")
      }
      if ((owner.extraRepos?.length ?? 0) > 0) {
        throw new Error(
          "SPOTLIGHT_UNSUPPORTED: multi-repo tasks are not supported by spotlight; single-repo managed worktrees only",
        )
      }
      if (!owner.worktreePath) {
        throw new Error(
          `SPOTLIGHT_REFUSED: task ${owner.id} has no materialized worktree on disk (run ensure-worktree first)`,
        )
      }
      if (samePath(owner.worktreePath, repo)) {
        throw new Error(`SPOTLIGHT_UNSUPPORTED: task ${owner.id} already runs in the main repo checkout`)
      }
      const result = await ctx.spotlight.enable({
        taskId: task.id,
        workspaceTaskId: owner.id,
        repo,
        worktreePath: owner.worktreePath,
        branch: owner.branch,
      })
      ctx.daemon.reevaluateIdle()
      return result
    },
  },
  {
    name: "worktree.spotlightDisable",
    blocking: true,
    async handle(payload, ctx) {
      if (!ctx.spotlight) {
        throw new Error("SPOTLIGHT_UNSUPPORTED: spotlight is not available in this daemon runtime")
      }
      const taskId = optionalString(payload, "taskId")
      const repo = optionalString(payload, "repo")
      if (taskId) {
        const task = ctx.orch.getTask(taskId)
        const owner = task
          ? ((task.sharesWorkspaceOf ? ctx.orch.getTask(task.sharesWorkspaceOf) : undefined) ?? task)
          : undefined
        if (!task && !ctx.spotlight.status({ taskId }).active) {
          throw new Error(`task not found: ${taskId}`)
        }
        const resolvedRepo = owner ? gitRepoOf(owner) : repo
        const result = await ctx.spotlight.disable({
          taskId,
          ...(resolvedRepo && !isRemotePath(resolvedRepo) ? { repo: resolvedRepo } : {}),
        })
        ctx.daemon.reevaluateIdle()
        return result
      }
      const result = await ctx.spotlight.disable(repo ? { repo } : undefined)
      ctx.daemon.reevaluateIdle()
      return result
    },
  },
  {
    name: "worktree.spotlightStatus",
    handle(payload, ctx) {
      if (!ctx.spotlight) {
        return { active: false, spotlight: null, spotlights: [] }
      }
      const taskId = optionalString(payload, "taskId")
      const repo = optionalString(payload, "repo")
      return ctx.spotlight.status({
        ...(taskId ? { taskId } : {}),
        ...(repo ? { repo } : {}),
      })
    },
  },
]
