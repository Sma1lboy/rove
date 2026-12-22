import type {
  CheckpointRecord,
  RewindResult,
  TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { VerbContext } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

interface Owned {
  readonly workspaceTaskId: string
}

export async function checkpointList(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.require("task-id")
  const res = await daemonOf(ctx).request<Owned & { checkpoints: CheckpointRecord[] }>("task.checkpointList", {
    taskId,
  })
  return { taskId, ...res }
}

export async function checkpoint(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.require("task-id")
  const res = await daemonOf(ctx).request<Owned & TakeCheckpointResult>("task.checkpoint", { taskId })
  return { taskId, ...res }
}

export async function rewind(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.require("task-id")
  const to = ctx.args.int("to")
  const res = await daemonOf(ctx).request<Owned & RewindResult>("task.rewind", {
    taskId,
    to,
    ...(ctx.args.bool("force") === true ? { force: true } : {}),
  })
  return { taskId, ...res }
}
