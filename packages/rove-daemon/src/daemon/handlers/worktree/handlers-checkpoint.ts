import { tabKey } from "../../activity/open-turns.ts"
import { checkpointBefore, runningIn } from "../../checkpoints/turn-snapshots.ts"
import type { RewindRequest } from "../../contracts/checkpoint-contracts.ts"
import { optionalBoolean, optionalNumber, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

const ENGINE_BUSY: Readonly<Record<string, true>> = { running: true, permission_needed: true }

const runningOf = (ctx: DaemonHandlerContext, sharerIds: readonly string[]) =>
  ctx.openTurns && runningIn(ctx.openTurns.list(), sharerIds)

async function rewindRequest(
  payload: Record<string, unknown>,
  ctx: DaemonHandlerContext,
  running: readonly string[] | undefined,
): Promise<RewindRequest> {
  const taskId = requireString(payload, "taskId")
  const tabId = optionalString(payload, "tabId")
  const undo = optionalBoolean(payload, "undo") === true
  const before = optionalNumber(payload, "before")
  let to = optionalNumber(payload, "to")
  if (tabId && to === undefined && before !== undefined) {
    const sent = Array.isArray(payload.sent) ? payload.sent.filter((at) => typeof at === "number") : []
    to = checkpointBefore(await ctx.orch.listCheckpoints(taskId), tabKey(taskId, tabId), before, sent)?.n
    if (to === undefined) throw new Error("NO_CHECKPOINT: no snapshot of the files is left from before that message")
  }
  if (to === undefined || !Number.isInteger(to) || to < 1) throw new Error("to must be a checkpoint number (>= 1)")
  if (!tabId) return { to, ...(running ? { running } : {}) }
  const expect = optionalString(payload, "expect")
  const ask = optionalString(payload, "ask")
  if (ask && !/^[\w-]{1,64}$/.test(ask)) throw new Error("ask must be a short id")
  const engines = ctx.tabs?.get(taskId).state?.tabs.filter((tab) => tab.kind === "engine") ?? []
  return {
    to,
    who: tabKey(taskId, tabId),
    shared: ctx.orch.checkpointScope(taskId).sharerIds.length > 1 || engines.length > 1,
    includeHand: optionalBoolean(payload, "includeHand") === true,
    ...(undo ? { undo } : {}),
    ...(running ? { running } : {}),
    ...(expect ? { expect } : {}),
    ...(ask ? { ask } : {}),
  }
}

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
      const { ownerId, sharerIds } = ctx.orch.checkpointScope(taskId)
      const job = ctx.checkpoints.crediting(ownerId, runningOf(ctx, sharerIds), (by) =>
        ctx.orch.takeCheckpoint(taskId, { ...(tabId ? { tabId } : {}), ...(by ? { by } : {}) }),
      )
      return { workspaceTaskId: ownerId, ...(await ctx.checkpoints.run(ownerId, job)) }
    },
  },
  {
    name: "task.rewindPlan",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const { ownerId, sharerIds } = ctx.orch.checkpointScope(taskId)
      const plan = await ctx.checkpoints.run(ownerId, async () => {
        const running = ctx.checkpoints.credited(ownerId, runningOf(ctx, sharerIds))
        return ctx.orch.planRewind(taskId, await rewindRequest(payload, ctx, running))
      })
      return { workspaceTaskId: ownerId, ...plan }
    },
  },
  {
    name: "task.rewind",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tabId = optionalString(payload, "tabId")
      const { ownerId, sharerIds } = ctx.orch.checkpointScope(taskId)
      const isBusy = (id: string, tab: string | null) => ENGINE_BUSY[ctx.activity.stateOf(id, tab) ?? "idle"] === true
      const busy = tabId ? [taskId].filter((id) => isBusy(id, tabId)) : sharerIds.filter((id) => isBusy(id, null))
      if (busy.length > 0 && optionalBoolean(payload, "force") !== true) {
        throw new Error(
          `TASK_BUSY: ${busy.length === 1 ? "an engine is" : `${busy.length} engines are`} mid-turn or waiting on you in ${busy.join(", ")}; rewinding rewrites files under ${busy.length === 1 ? "it" : "them"}. Pass force to rewind anyway.`,
        )
      }
      const job = ctx.checkpoints.crediting(ownerId, runningOf(ctx, sharerIds), async (by) =>
        ctx.orch.rewindToCheckpoint(taskId, await rewindRequest(payload, ctx, by)),
      )
      return { workspaceTaskId: ownerId, ...(await ctx.checkpoints.run(ownerId, job)) }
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
