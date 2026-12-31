import { workspaceCapabilities } from "../../../workspace.ts"
import type { RemovalNews } from "../../contracts/child-contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { legacyAdoptedTasks } from "../../infra/legacy-adopted.ts"
import { serializeTask } from "../../tasks/serialize-task.ts"
import { tasksAtWorktreePath } from "../../worktree/cwd-task.ts"
import { optionalString, optionalVendor, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"
import { limitToProjects } from "./file-limit.ts"

export const NOT_A_ROVE_WORKTREE_CODE = "NOT_A_ROVE_WORKTREE"

export const WORKTREE_SHARED_CODE = "WORKTREE_SHARED"

export const WORKTREE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "worktree.legacyAdopted",
    async handle(_payload, ctx) {
      return { tasks: legacyAdoptedTasks(ctx.orch.listTasks()).map(serializeTask) }
    },
  },
  {
    name: "worktree.discoverAdoptable",
    blocking: true,
    async handle(payload, ctx) {
      const repo = requireString(payload, "repo")
      const [worktrees, unreadable] = await Promise.all([
        ctx.orch.discoverAdoptableWorktrees(repo),
        ctx.runtime.listUnreadableWorktrees(repo).catch((err) => {
          logDaemonError("worktree-discover-unreadable", err)
          return [] as readonly string[]
        }),
      ])
      return { worktrees, unreadable }
    },
  },
  {
    name: "worktree.adopt",
    blocking: true,
    async handle(payload, ctx) {
      const repo = requireString(payload, "repo")
      await limitToProjects(ctx, repo, "adopts")
      const task = await ctx.orch.adoptWorktree({
        repo,
        worktreePath: requireString(payload, "worktreePath"),
        branch: optionalString(payload, "branch"),
        vendor: optionalVendor(payload, "vendor"),
        title: optionalString(payload, "title"),
        ifExists: optionalString(payload, "ifExists") === "return" ? "return" : "error",
      })
      return { task: serializeTask(task) }
    },
  },
  {
    name: "worktree.list",
    blocking: true,
    async handle(payload, ctx) {
      return { projects: await ctx.runtime.listWorktreeProjects(payload.network !== false) }
    },
  },
  {
    name: "worktree.remove",
    blocking: true,
    async handle(payload, ctx) {
      const path = requireString(payload, "path")
      await limitToProjects(ctx, path, "removes")
      const force = payload.force === true
      const tasks = ctx.orch ? ctx.orch.listTasks() : []
      const holderIds = tasksAtWorktreePath(tasks, path)
      const taskId = holderIds[0]
      const borrowed = holderIds
        .map((id) => tasks.find((t) => t.id === id))
        .find((t) => t && !workspaceCapabilities(t).ownsDirectory)
      if (borrowed) {
        throw new Error(
          `${NOT_A_ROVE_WORKTREE_CODE}: ${path} is ${
            borrowed.kind === "dir" ? "a directory task's own directory" : "the project's own checkout"
          }, not a Rove-created worktree — refusing to delete it`,
        )
      }
      if (holderIds.length > 1 && !force) {
        throw new Error(
          `${WORKTREE_SHARED_CODE}: ${path} is the directory of ${holderIds.length} tasks (${holderIds.join(", ")}) — delete the children first, or force the removal`,
        )
      }
      if (!force) {
        const busy = holderIds.filter((id) => {
          const state = ctx.activity.stateOf(id, null)
          return state === "running" || state === "permission_needed"
        })
        if (busy.length > 0) {
          throw new Error(
            `TASK_BUSY: engines are working or waiting on you in ${busy.join(", ")}; pass force to remove anyway`,
          )
        }
      }
      for (const id of holderIds) {
        await ctx.runtime
          .tearDownTaskSession(id)
          .catch((err) => logDaemonError("worktree-remove-session-teardown", err))
      }
      let news: RemovalNews = {}
      const residue = await ctx.runtime.removeWorktree(path, force, (more) => {
        news = { ...news, ...more }
      })
      if (taskId && ctx.orch) await ctx.orch.clearWorktreePath(taskId)
      return { removed: true, ...(residue ? { residue } : {}), ...news }
    },
  },
]
