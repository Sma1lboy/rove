import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { promptTargetOf } from "../handlers/handler-helpers.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import type { ApiRuntime } from "../verbs/types.ts"

export async function wakeExitedBot(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  task: SerializedTask,
  tab = "tab-1",
): Promise<boolean> {
  const cwd = taskCwd(task)
  if (!runsBot(task.connector) || task.archived || !cwd) return false
  const { tabs } = await runtime.taskTabs(task.id, taskEngineArgv(task), await ptyScopeOf(daemon, task))
  const row = tabs.find((t) => t.id === tab && t.kind === "engine")
  const lostRow = !row && tabs.length === 0 && tab === "tab-1"
  if (!lostRow && (!row || (row.alive && row.engineAlive !== false))) return false
  await runtime.reviveTab(daemon, promptTargetOf(task, { worktreePath: cwd }), tab, cwd, {
    replaceExited: true,
    awaitInput: true,
  })
  return true
}
