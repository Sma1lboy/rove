import { BOT_CONNECTOR } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { promptTargetOf } from "./handler-helpers.ts"
import { ptyScopeOf } from "./pty-scope.ts"
import type { ApiRuntime } from "./types.ts"

// A bot has no terminal anyone types in: an engine that exited there crashed, so the next message brings it back.
export async function wakeExitedBot(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  task: SerializedTask,
  tab = "tab-1",
): Promise<boolean> {
  const cwd = taskCwd(task)
  if (task.connector !== BOT_CONNECTOR || task.archived || !cwd) return false
  const { tabs } = await runtime.taskTabs(task.id, taskEngineArgv(task), await ptyScopeOf(daemon, task))
  const row = tabs.find((t) => t.id === tab && t.kind === "engine")
  if (!row || (row.alive && row.engineAlive !== false)) return false
  await runtime.reviveTab(daemon, promptTargetOf(task, { worktreePath: cwd }), tab, cwd, {
    replaceExited: true,
    awaitEngine: true,
  })
  return true
}
