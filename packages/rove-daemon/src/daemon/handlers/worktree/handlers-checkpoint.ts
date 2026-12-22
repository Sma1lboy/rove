import { optionalBoolean, optionalNumber, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

const ENGINE_BUSY: Readonly<Record<string, true>> = { running: true, permission_needed: true }

export const CHECKPOINT_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "task.checkpointList",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const { ownerId } = ctx.orch.checkpointScope(taskId)
      const checkpoints = await ctx.checkpoints.run(ownerId, () => ctx.orch.listCheckpoints(taskId))
      return { workspaceTaskId: ownerId, checkpoints }
    },
  },
  {
    name: "task.checkpoint",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tabId = optionalString(payload, "tabId")
      const { ownerId } = ctx.orch.checkpointScope(taskId)
      const result = await ctx.checkpoints.run(ownerId, () =>
        ctx.orch.takeCheckpoint(taskId, tabId ? { tabId } : undefined),
      )
      return { workspaceTaskId: ownerId, ...result }
    },
  },
  {
    name: "task.rewind",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const to = optionalNumber(payload, "to")
      if (to === undefined || !Number.isInteger(to) || to < 1) throw new Error("to must be a checkpoint number (>= 1)")
      const { ownerId, sharerIds } = ctx.orch.checkpointScope(taskId)
      const busy = sharerIds.filter((id) => ENGINE_BUSY[ctx.activity.stateOf(id, null) ?? "idle"] === true)
      if (busy.length > 0 && optionalBoolean(payload, "force") !== true) {
        throw new Error(
          `TASK_BUSY: ${busy.length === 1 ? "an engine is" : `${busy.length} engines are`} mid-turn or waiting on you in ${busy.join(", ")}; rewinding rewrites files under ${busy.length === 1 ? "it" : "them"}. Pass force to rewind anyway.`,
        )
      }
      const result = await ctx.checkpoints.run(ownerId, () => ctx.orch.rewindToCheckpoint(taskId, to))
      return { workspaceTaskId: ownerId, ...result }
    },
  },
  {
    name: "task.exportBranch",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const { ownerId } = ctx.orch.checkpointScope(taskId)
      return { workspaceTaskId: ownerId, ...(await ctx.checkpoints.run(ownerId, () => ctx.orch.exportBranch(taskId))) }
    },
  },
]
