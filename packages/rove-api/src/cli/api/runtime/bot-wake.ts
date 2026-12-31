import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { compareByExitAtDesc, readPtyExitStore } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { isEngineQuit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-watch.ts"
import { promptTargetOf } from "../handlers/handler-helpers.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import type { ApiRuntime } from "../verbs/types.ts"

export async function wakeExitedBot(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  task: SerializedTask,
  tab = "tab-1",
): Promise<boolean> {
  return runsBot(task.connector) && (await wakeExitedTab(daemon, runtime, task, tab)) === "reopened"
}

export async function wakeExitedTab(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  task: SerializedTask,
  tab: string,
  forAnswer = false,
  since = 0,
): Promise<"reopened" | "alive" | "closed" | "archived" | "failed"> {
  const cwd = taskCwd(task)
  if (task.archived) return "archived"
  if (task.deletion || !cwd) return "failed"
  const scope = await ptyScopeOf(daemon, task)
  const { tabs } = await runtime.taskTabs(task.id, taskEngineArgv(task), scope)
  const row = tabs.find((t) => t.id === tab && t.kind === "engine")
  const lostRow = !row && tabs.length === 0 && tab === "tab-1"
  if (row?.alive && row.engineAlive !== false) return "alive"
  if (forAnswer) {
    const key = hostedKeyFor(task.id, tab, scope)
    if (!key || key !== `${task.id}::${tab}`) return "failed"
    const { records, readable } = readPtyExitStore()
    if (!readable) return "failed"
    const last = Object.values(records)
      .filter((exit) => exit.key === key && Date.parse(exit.at) >= since)
      .sort(compareByExitAtDesc)[0]
    if (!row || last?.reason === "owner-stop" || (last && isEngineQuit(last))) return "closed"
  }
  if (!row && !lostRow) return "failed"
  const revived = await runtime.reviveTab(daemon, promptTargetOf(task, { worktreePath: cwd }), tab, cwd, {
    replaceExited: !forAnswer || row?.alive === true,
    awaitInput: true,
    ...(forAnswer ? { requireResume: true } : {}),
  })
  return forAnswer && revived.revived && !revived.resumed ? "failed" : "reopened"
}
