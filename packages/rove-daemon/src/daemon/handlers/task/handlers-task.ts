import { isBuiltinModInstalled } from "../../../mods/builtin-mods.ts"
import { refuseSshSession } from "../../../ssh-session.ts"
import { deletionTargets, pickRepos } from "../../../task-tree.ts"
import { coerceDispatcherGroup } from "../../../task-tree.ts"
import type { CheckpointsLeft } from "../../contracts/child-contracts.ts"
import type { DaemonTask, TaskDispatcher } from "../../contracts/contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { landPrs, prSettledInto } from "../../pr/pr-now.ts"
import { teardownScope } from "../../pty/pty-alias.ts"
import { serializeTask, withoutPrompt } from "../../tasks/serialize-task.ts"
import { auditCheckpointsLeft, auditDeletionRequested } from "../../tasks/task-deletion-audit.ts"
import { syncRepos } from "../../worktree/sync-repos.ts"
import {
  objectPayload,
  optionalBoolean,
  optionalNumber,
  optionalString,
  optionalVendor,
  requireString,
} from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { publishIssueSnapshot } from "../work/handlers-issues.ts"

async function releaseDeletedTask(
  ctx: DaemonHandlerContext,
  taskId: string,
  task: DaemonTask | undefined,
): Promise<void> {
  ctx.activity.clearTask(taskId)
  await ctx.inbox.deleteTaskBestEffort(taskId)
  await ctx.gates.withdrawTask(taskId).catch((err) => logDaemonError("gates-withdraw-task", err))
  if (task && isBuiltinModInstalled("kanban", ctx.daemon.homeDir)) {
    try {
      const next = await ctx.issues.unlinkTask(task.repo, taskId)
      if (next) publishIssueSnapshot(ctx, next)
    } catch (err) {
      logDaemonError("issue-delete-unlink", err)
    }
  }
}

function optionalWorkerReport(
  payload: Record<string, unknown>,
): { branch?: string; pr?: number; summary?: string } | undefined {
  const branch = optionalString(payload, "reportBranch")
  const summary = optionalString(payload, "reportSummary")
  const pr = optionalNumber(payload, "reportPr")
  if (branch === undefined && summary === undefined && pr === undefined) return undefined
  return {
    ...(branch !== undefined ? { branch } : {}),
    ...(pr !== undefined ? { pr } : {}),
    ...(summary !== undefined ? { summary } : {}),
  }
}

function optionalExtraRepos(payload: Record<string, unknown>): { repo: string; baseRef?: string }[] | undefined {
  const raw = payload.extraRepos
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) throw new Error("extraRepos must be an array")
  return raw.map((entry, i) => {
    const item = objectPayload(entry)
    const repo = optionalString(item, "repo")
    if (!repo) throw new Error(`extraRepos[${i}].repo is required`)
    const baseRef = optionalString(item, "baseRef")
    return { repo, ...(baseRef ? { baseRef } : {}) }
  })
}

function dispatcherGroup(payload: Record<string, unknown>): TaskDispatcher["group"] | undefined {
  const raw = optionalString(payload, "dispatcherGroup")
  if (!raw) return undefined
  try {
    return coerceDispatcherGroup(JSON.parse(raw))
  } catch {
    return undefined
  }
}

function payloadDispatcher(payload: Record<string, unknown>): TaskDispatcher | undefined {
  const taskId = optionalString(payload, "dispatcherTaskId")
  if (!taskId) return undefined
  const group = dispatcherGroup(payload)
  return { taskId, tabId: optionalString(payload, "dispatcherTabId") || "tab-1", ...(group && { group }) }
}

function recordAddDispatch(ctx: DaemonHandlerContext, dispatcher: TaskDispatcher | undefined, task: DaemonTask): void {
  if (!dispatcher) return
  ctx.dispatches?.record({
    kind: "add",
    from: dispatcher,
    to: { taskId: task.id, tabId: "tab-1" },
    promptHead: task.title,
    delivered: true,
  })
}

function pickFields(fields: readonly unknown[]): (task: DaemonTask) => object {
  const wanted = new Set(fields)
  return (task) => Object.fromEntries(Object.entries(serializeTask(task)).filter(([key]) => wanted.has(key)))
}

export const TASK_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "task.list",
    handle(payload, ctx: DaemonHandlerContext) {
      const {
        published: asked,
        fields,
        taskPrompts,
      } = (payload ?? {}) as { published?: unknown; fields?: unknown; taskPrompts?: unknown }
      const published = asked === true
      const state = published ? ctx.bus.latest("task.snapshot") : undefined
      if (state) {
        const tasks = taskPrompts === false ? state.tasks.map(withoutPrompt) : state.tasks
        return { tasks, seq: state.seq, activeTaskId: ctx.orch.activeTaskSignal?.()?.() ?? null }
      }
      return {
        tasks: ctx.orch.listTasks().map(Array.isArray(fields) ? pickFields(fields) : serializeTask),
        activeTaskId: ctx.orch.activeTaskSignal?.()?.() ?? null,
      }
    },
  },
  {
    name: "task.get",
    handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      return { task: serializeTask(task) }
    },
  },
  {
    name: "task.create",
    async handle(payload, ctx) {
      const repo = requireString(payload, "repo")
      const dispatcher = payloadDispatcher(payload)
      const task = await ctx.orch.createTask({
        repo,
        title: optionalString(payload, "title"),
        branch: optionalString(payload, "branch"),
        baseRef: optionalString(payload, "baseRef"),
        worktreeName: optionalString(payload, "worktreeName"),
        extraRepos: optionalExtraRepos(payload),
        vendor: optionalVendor(payload, "vendor"),
        command: optionalString(payload, "command"),
        modelEffort: optionalString(payload, "effort"),
        model: optionalString(payload, "model"),
        profile: optionalString(payload, "profile"),
        groupId: optionalString(payload, "groupId"),
        forkFrom: optionalString(payload, "forkFrom"),
        forkAt: optionalNumber(payload, "forkAt"),
        parentTaskId: optionalString(payload, "parentTaskId"),
        ...(payload.worktreeOnly === true ? { worktreeOnly: true } : {}),
        ...(optionalString(payload, "workspace") === "layerfs" ? { workspace: { backend: "layerfs" } } : {}),
        ...(payload.worktreeRoot === "projects" ? { worktreeRoot: "projects" as const } : {}),
        dispatcher,
      })
      recordAddDispatch(ctx, dispatcher, task)
      return { taskId: task.id, task: serializeTask(task) }
    },
  },
  {
    name: "task.spawn",
    blocking: true,
    async handle(payload, ctx) {
      const parentTaskId = requireString(payload, "parentTaskId")
      const dispatcher = payloadDispatcher(payload)
      const result = await ctx.orch.spawnChildTask({
        parentTaskId,
        worktree: optionalBoolean(payload, "worktree") ?? true,
        ...(payload.worktreeOnly === true ? { worktreeOnly: true } : {}),
        baseRef: optionalString(payload, "baseRef"),
        isolateIn: optionalString(payload, "isolateIn"),
        title: optionalString(payload, "title"),
        vendor: optionalVendor(payload, "vendor"),
        command: optionalString(payload, "command"),
        prompt: optionalString(payload, "prompt"),
        modelEffort: payload.effort === "" ? "" : optionalString(payload, "effort"),
        model: payload.model === "" ? "" : optionalString(payload, "model"),
        profile: optionalString(payload, "profile"),
        groupId: optionalString(payload, "groupId"),
        branch: optionalString(payload, "branch"),
        worktreeName: optionalString(payload, "worktreeName"),
        lazy: optionalBoolean(payload, "lazy"),
        dispatcher,
      })
      recordAddDispatch(ctx, dispatcher, result.task)
      return {
        taskId: result.task.id,
        task: serializeTask(result.task),
        parentDirty: result.parentDirty,
        sharedLinks: result.sharedLinks,
      }
    },
  },
  {
    name: "task.rename",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      await ctx.orch.setTitle(taskId, requireString(payload, "title"))
      return {}
    },
  },
  {
    name: "task.setBranch",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      await ctx.orch.setBranch(taskId, requireString(payload, "branch"), (name) =>
        ctx.phases?.push({ name, at: Date.now() }),
      )
      return {}
    },
  },
  {
    name: "task.observeLanguage",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const text = requireString(payload, "text")
      await ctx.orch.observeLanguage(taskId, text)
      return {}
    },
  },
  {
    name: "task.setVendor",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const vendor = optionalVendor(payload, "vendor")
      if (!vendor) throw new Error("task.setVendor: vendor is required")
      const rawEffort = payload.effort
      if (rawEffort !== undefined && typeof rawEffort !== "string") throw new Error("effort must be a string")
      const rawModel = payload.model
      if (rawModel !== undefined && typeof rawModel !== "string") throw new Error("model must be a string")
      await ctx.orch.setVendor(taskId, vendor, rawEffort, rawModel)
      return {}
    },
  },
  {
    name: "task.setCommand",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      await ctx.orch.setCommand(taskId, requireString(payload, "command"), optionalVendor(payload, "vendor"))
      return {}
    },
  },
  {
    name: "task.delete",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const force = optionalBoolean(payload, "force")
      const deleteBranch = optionalBoolean(payload, "deleteBranch")
      const cascade = optionalBoolean(payload, "cascade")
      const targets = deletionTargets(ctx.orch.listTasks(), taskId, cascade)
      const tasks = new Map(targets.map((id) => [id, ctx.orch.getTask(id)]))
      const byTaskId = optionalString(payload, "requestedByTaskId")
      for (const id of targets) {
        auditDeletionRequested(
          id,
          tasks.get(id),
          {
            clientId: ctx.clientId,
            ...(byTaskId
              ? { requestedBy: { taskId: byTaskId, tabId: optionalString(payload, "requestedByTabId") || "tab-1" } }
              : {}),
          },
          { force, deleteBranch },
        )
      }
      const checkpointsLeft: CheckpointsLeft[] = []
      const accepted = await ctx.orch.prepareTaskDeletion(taskId, { force, deleteBranch, cascade }, (left) => {
        auditCheckpointsLeft(left)
        checkpointsLeft.push(left)
      })
      for (const id of targets) await releaseDeletedTask(ctx, id, tasks.get(id))
      const teardown = Object.fromEntries(
        targets.flatMap((id) => {
          const scope = teardownScope(ctx.orch.listTasks(), id, new Set(targets))
          return scope.spare.length > 0 || scope.also.length > 0 ? [[id, scope]] : []
        }),
      )
      if (accepted) for (const id of targets) ctx.deletions.enqueue(id)
      return {
        taskId,
        queued: accepted,
        ...(targets.length > 1 ? { deleted: targets } : {}),
        ...(Object.keys(teardown).length > 0 ? { teardown } : {}),
        ...(checkpointsLeft.length > 0 ? { checkpointsLeft } : {}),
      }
    },
  },
  {
    name: "task.landPreflight",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const result = await ctx.orch.landPreflight(taskId, optionalString(payload, "repo"))
      if (optionalBoolean(payload, "prs") !== true) return { result }
      return {
        result: { ...result, prs: await landPrs(ctx.orch, ctx.runtime, taskId, result, prSettledInto(ctx.outcomes)) },
      }
    },
  },
  {
    name: "task.land",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const strategy = optionalString(payload, "strategy") === "squash" ? "squash" : "merge"
      const result = await ctx.orch.landTask(taskId, {
        strategy,
        deleteBranch: optionalBoolean(payload, "deleteBranch") === true,
        removeWorktree: optionalBoolean(payload, "removeWorktree"),
        callerCwd: optionalString(payload, "callerCwd"),
        repo: optionalString(payload, "repo"),
      })
      if (result.stopped) {
        const { code, message, repo } = result.stopped
        const landed = (result.repos ?? []).flatMap((row) => (row.status === "landed" ? [row.name] : []))
        const where = `(stopped at ${repo}; already landed: ${landed.join(", ") || "none"})`
        throw Object.assign(new Error(`${message.startsWith(`${code}: `) ? "" : `${code}: `}${message} ${where}`), {
          name: "LandStoppedError",
          data: { stopped: result.stopped, repos: result.repos },
        })
      }
      await ctx.outcomes?.settle(taskId, { landed: true })
      ctx.mods?.handleUiReport({
        kind: "task.landed",
        taskId,
        detail: { strategy: result.strategy, landedOn: result.landedOn, commit: result.commit },
      })
      return { result }
    },
  },
  {
    name: "task.syncBase",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      refuseSshSession(task, "sync")
      const only = optionalString(payload, "repo")
      pickRepos(task, only)
      if (task.extraRepos?.length) return { result: await syncRepos(ctx.runtime, task, only) }
      if (!task.worktreePath) throw new Error("task has no worktree to sync")
      if (task.workspace?.backend === "remote")
        throw new Error("this task's files are on another machine; sync its branch there")
      return { result: await ctx.runtime.syncWorktreeWithBase(task.worktreePath, task.baseRef) }
    },
  },
  {
    name: "task.setParent",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const parentTaskId = payload.parentTaskId === null ? null : requireString(payload, "parentTaskId")
      return await ctx.orch.setParent(taskId, parentTaskId, optionalString(payload, "replyTab"))
    },
  },
  {
    name: "task.moveToProject",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const target = payload.repo === null ? null : requireString(payload, "repo")
      const { repo, moved } = await ctx.orch.moveTaskToProject(taskId, target)
      return { taskId, repo, moved }
    },
  },
  {
    name: "task.progress",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (payload.note !== null && typeof payload.note !== "string") throw new Error("note must be a string or null")
      await ctx.orch.setProgress(taskId, payload.note)
      return {}
    },
  },
  {
    name: "task.requireReport",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (typeof payload.required !== "boolean") throw new Error("required must be a boolean")
      await ctx.orch.setRequireReport(taskId, payload.required)
      return {}
    },
  },
  {
    name: "task.move",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const direction = requireString(payload, "direction")
      if (direction === "top") await ctx.orch.moveTaskToTop(taskId)
      else if (direction === "up" || direction === "down") await ctx.orch.moveTask(taskId, direction === "up" ? -1 : 1)
      else throw new Error("direction must be up, down or top")
      return {}
    },
  },
  {
    name: "project.move",
    async handle(payload, ctx) {
      const repo = requireString(payload, "repo")
      const target = requireString(payload, "target")
      const side = requireString(payload, "side")
      if (side !== "before" && side !== "after") throw new Error("side must be before or after")
      await ctx.orch.moveProject(repo, target, side)
      return {}
    },
  },
  {
    name: "task.status",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const status = requireString(payload, "status")
      if (!ctx.runtime.isTaskStatus(status)) throw new Error("status must be a TaskStatus")
      const linked = status === "done" ? ctx.orch.getTask(taskId) : undefined
      const prevStatus = linked?.status
      await ctx.orch.setStatus(taskId, status)
      const report = optionalWorkerReport(payload)
      if (report) await ctx.orch.setWorkerReport(taskId, report)
      if (status === "done" && prevStatus !== "done" && linked && isBuiltinModInstalled("kanban", ctx.daemon.homeDir)) {
        try {
          const next = await ctx.issues.mirrorTaskDone(linked.repo, taskId)
          if (next) publishIssueSnapshot(ctx, next)
        } catch (err) {
          logDaemonError("issue-done-mirror", err)
        }
      }
      return {}
    },
  },
  {
    name: "project.ensure",
    blocking: true,
    async handle(payload, ctx) {
      return { repo: await ctx.orch.ensureProject(requireString(payload, "repo")) }
    },
  },
  {
    name: "task.ensureWorktree",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      ctx.bus.publish("task.jobs", { taskId, kind: "ensureWorktree", phase: "running" })
      try {
        const path = await ctx.orch.ensureWorktree(taskId, {
          onProgress: (progress) =>
            ctx.bus.publish("task.jobs", { taskId, kind: "ensureWorktree", phase: "running", progress }),
        })
        ctx.bus.publish("task.jobs", { taskId, kind: "ensureWorktree", phase: "done" })
        return { worktreePath: path }
      } catch (err) {
        ctx.bus.publish("task.jobs", {
          taskId,
          kind: "ensureWorktree",
          phase: "error",
          error: err instanceof Error ? err.message : String(err),
        })
        throw err
      }
    },
  },
  {
    name: "task.setPrompt",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      await ctx.orch.setPrompt(taskId, requireString(payload, "prompt"))
      return {}
    },
  },
  {
    name: "task.setActive",
    async handle(payload, ctx) {
      const taskId = optionalString(payload, "taskId") ?? null
      await ctx.orch.setActiveTask(taskId)
      ctx.bus.publish("active-task", { taskId })
      return {}
    },
  },
]
