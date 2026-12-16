import { BridgeError } from "../../transport/protocol.ts"
import { flag, taskId } from "../args.ts"
import type { Args, OpContext } from "../types.ts"

export async function commandFromTask(
  args: Args,
  ctx: OpContext,
  where: { engine: string | undefined; machine: string | undefined; parallel: boolean },
): Promise<string | null> {
  if (args.commandFrom === undefined || args.commandFrom === null || args.commandFrom === "") return null
  const id = taskId(args, "commandFrom")
  if (where.machine) throw new BridgeError("BAD_ARGS", "commandFrom needs a task on this machine")
  if (where.parallel) throw new BridgeError("BAD_ARGS", "commandFrom conflicts with count and agents")
  if (!where.engine) throw new BridgeError("BAD_ARGS", "commandFrom needs the engine the source task runs")
  if (ctx.api.machineOf?.(id)) throw new BridgeError("BAD_ARGS", "commandFrom needs a task on this machine")
  const { task } = await ctx.api.verb<{ task: { vendor?: string; command?: string } }>("get-task", [
    flag("task-id", id),
  ])
  if (task.vendor !== where.engine) {
    throw new BridgeError("BAD_ARGS", "commandFrom is only for the engine that task runs; pick that engine or drop it")
  }
  return task.command ?? null
}
