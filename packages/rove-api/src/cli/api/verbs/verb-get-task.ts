import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { readRunnability } from "../handlers/session/handlers-runnability.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import { F } from "./flags.ts"
import type { VerbContext, VerbSpec } from "./types.ts"

export async function getTask(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const res = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
  const { tabs, running } = await ctx.runtime.taskTabs(
    taskId,
    taskEngineArgv(res.task),
    await ptyScopeOf(daemon, res.task),
  )
  const runnability = await readRunnability(daemon, taskId)
  return { task: res.task, running, tabs, ...(runnability ? { runnability } : {}) }
}

export const GET_TASK_VERB: VerbSpec = {
  name: "get-task",
  brief: "Read one task's metadata and terminal tabs.",
  group: "read",
  summary:
    "Read one task's metadata + terminal tabs. `.running` = any hosted engine tab is live; `.tabs[]` (id/kind/vendor/liveVendor/lastTitle/alive) is the discovery read for `send --tab tab-N`; `.task.dispatcher` = the Rove session (task+tab) that created it, when one did; `.task.prStatus.checkState` (none|pending|passing|failing|unknown) is Rove's OWN CI truth for the branch's PR — `passing` is what \"CI is green\" means, never a local test run. `.task.worktreePath` is where the files live; the user only ever sees `.task.title` and `.task.branch`, so refer to the task by those.",
  flags: [F.taskId()],
  handler: getTask,
}
