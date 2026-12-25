import { describeBot } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { type BotState, botState } from "@sma1lboy/rove-core/bots/home/description.ts"
import { type FamilyGate, type FamilyRow, botNeedsCount } from "@sma1lboy/rove-core/bots/home/family.ts"
import { botTab } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { type BotRecord, botHome, listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { type DaemonRpc, openDaemonSession, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"

export interface BotListRow extends BotRecord {
  readonly home: string
  readonly state?: BotState
  readonly lastActiveAt?: string
}

async function statesOf(daemon: Pick<DaemonRpc, "request">): Promise<(taskId: string) => BotState | undefined> {
  const [status, { gates }, tasks] = await Promise.all([
    daemon.request<RowStatusPayload>("status.list"),
    daemon.request<{ gates: FamilyGate[] }>("gate.list", { status: "open" }),
    taskRows(daemon, ["id", "status", "archived", "deletion", "parentTaskId", "dispatcher"]),
  ])
  const rows = new Map(
    tasks.map((task): [string, FamilyRow] => [
      task.id,
      {
        id: task.id,
        status: task.status,
        rowStatus: status.tasks[task.id]?.task,
        archived: task.archived === true,
        deleting: task.deletion?.phase === "queued" || task.deletion?.phase === "running",
        ...(task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
        ...(task.dispatcher?.taskId ? { dispatcherTaskId: task.dispatcher.taskId } : {}),
      },
    ]),
  )
  const all = [...rows.values()]
  return (taskId) => {
    const row = rows.get(taskId)
    return row && botState(status.tasks[taskId]?.task, botNeedsCount(row, all, gates))
  }
}

export async function botListRows(daemon?: Pick<DaemonRpc, "request">): Promise<BotListRow[]> {
  const bots = listBots()
  const session =
    daemon || bots.length === 0 ? null : await openDaemonSession({ mode: "require-running" }).catch(() => null)
  const client = daemon ?? session?.client
  try {
    const stateOf = client ? await statesOf(client).catch(() => null) : null
    return bots.map((bot) => {
      const state = bot.taskId ? stateOf?.(bot.taskId) : undefined
      const at = bot.taskId ? chatMovedAt(bot.taskId, botTab(bot.taskId)) : undefined
      return {
        ...bot,
        ...describeBot(bot),
        home: botHome(bot.id),
        ...(state ? { state } : {}),
        ...(at === undefined ? {} : { lastActiveAt: new Date(at).toISOString() }),
      }
    })
  } finally {
    session?.close()
  }
}
