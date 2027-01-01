import { statSync } from "node:fs"
import { ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import type { BotRecord } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { thisBuild } from "@sma1lboy/rove-core/engine/headless/build.ts"
import {
  type HeadlessLive,
  canRenewHost,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { type CommandOwner, commandsRunning } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import { withHostDelivery } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { sessionTimers } from "@sma1lboy/rove-core/engine/session/session-timers.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import { promptTargetOf } from "../handlers/handler-helpers.ts"
import { rewindTab } from "../rewind/rewind-point.ts"
import { patchTab, whileReopening } from "../rewind/rewind-session.ts"
import type { ApiRuntime } from "../verbs/types.ts"
import { retireBot } from "./retire-bot.ts"

const STILL_MS = 30_000

export type BotRestart = "current" | "busy" | "holding" | "restarted"

export async function botRestartDue(
  taskId: string,
  tabId: string,
  stillMs = STILL_MS,
): Promise<"current" | "busy" | "due"> {
  const live = readHeadlessLive(headlessLivePath(taskId, tabId))
  if (!live) return "current"
  if (live.build === (await thisBuild(live.engine))) return "current"
  return !canRenewHost(live) || Date.now() - (chatMovedAt(taskId, tabId) ?? 0) < stillMs ? "busy" : "due"
}

async function holding(owner: CommandOwner, taskId: string, tabId: string, live: HeadlessLive): Promise<boolean> {
  const { sessionId, engine } = live
  if (!sessionId) return false
  if ((await commandsRunning(owner, [{ id: tabId, vendor: engine, sessionId }])) === true) return true
  const since = statSync(headlessControlPath(taskId, tabId), { throwIfNoEntry: false })?.birthtimeMs ?? 0
  return sessionTimers(engine, sessionId, since)
}

export async function restartBot(
  daemon: DaemonRpc,
  runtime: Pick<ApiRuntime, "reviveTab">,
  bot: BotRecord & { readonly taskId: string },
  tabId = "tab-1",
): Promise<BotRestart> {
  const { taskId } = bot
  const path = headlessLivePath(taskId, tabId)
  const go = async (): Promise<BotRestart> => {
    const due = await botRestartDue(taskId, tabId)
    const live = readHeadlessLive(path)
    if (due !== "due" || !live) return due === "busy" ? "busy" : "current"
    if (await holding((await rewindTab(daemon, taskId, tabId)).task, taskId, tabId, live)) return "holding"
    await ensureBotSession(daemon, bot)
    const tab = await rewindTab(daemon, taskId, tabId)
    return whileReopening(
      daemon,
      tab,
      () =>
        withHostDelivery(tab.key, async (): Promise<BotRestart> => {
          const current = readHeadlessLive(path)
          if (
            current?.pid !== live.pid ||
            current.sessionId !== live.sessionId ||
            (await botRestartDue(taskId, tabId)) !== "due"
          )
            return "busy"
          const movedAt = chatMovedAt(taskId, tabId)
          const sessionId = current.sessionId || tab.row.sessionId
          if (sessionId) await patchTab(daemon, tab, { sessionId, spawned: true }, [])
          if (!(await retireBot(tab, current))) return "busy"
          const { resumed } = await runtime.reviveTab(
            daemon,
            promptTargetOf(tab.task, { worktreePath: tab.worktree }),
            tabId,
            tab.worktree,
            { awaitEngine: true, awaitInput: true, reopening: true },
          )
          if (sessionId && !resumed) throw new Error(`it did not reopen conversation ${sessionId}`)
          if (movedAt !== undefined)
            sendHeadlessControl(headlessControlPath(taskId, tabId), {
              op: "moved",
              at: movedAt,
              ...(current.error ? { error: current.error } : {}),
            })
          return "restarted"
        }),
      true,
    )
  }
  return withHostDelivery(`${taskId}::${tabId}::replace`, go)
}
