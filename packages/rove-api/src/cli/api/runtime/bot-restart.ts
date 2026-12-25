import { statSync } from "node:fs"
import { ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import type { BotRecord } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { thisBuild } from "@sma1lboy/rove-core/engine/headless/build.ts"
import {
  type HeadlessLive,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { type CommandOwner, commandsRunning } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { sessionTimers } from "@sma1lboy/rove-core/engine/session/session-timers.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import { promptTargetOf } from "../handlers/handler-helpers.ts"
import { rewindTab } from "../rewind/rewind-point.ts"
import { patchTab, whileClosed } from "../rewind/rewind-session.ts"
import type { ApiRuntime } from "../verbs/types.ts"

const LOCK_WAIT_MS = 60_000
const STILL_MS = 30_000
const LANDING_MS = 1_000

export type BotRestart = "current" | "busy" | "holding" | "restarted"

const working = (live: HeadlessLive): boolean =>
  live.working || live.checkin === true || live.typing === true || live.ask != null || live.compacting === true

export function botRestartDue(taskId: string, tabId: string, stillMs = STILL_MS): "current" | "busy" | "due" {
  const live = readHeadlessLive(headlessLivePath(taskId, tabId))
  if (!live) return "current"
  if (live.build === thisBuild()) return "current"
  return working(live) || Date.now() - (chatMovedAt(taskId, tabId) ?? 0) < stillMs ? "busy" : "due"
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
    const due = botRestartDue(taskId, tabId)
    const live = readHeadlessLive(path)
    if (due !== "due" || !live) return due === "busy" ? "busy" : "current"
    if (await holding((await rewindTab(daemon, taskId, tabId)).task, taskId, tabId, live)) return "holding"
    await ensureBotSession(daemon, bot)
    const tab = await rewindTab(daemon, taskId, tabId)
    await patchTab(daemon, tab, { reopening: Date.now() }, [])
    await new Promise((resolve) => setTimeout(resolve, LANDING_MS))
    if (botRestartDue(taskId, tabId) !== "due") {
      await patchTab(daemon, tab, {}, ["reopening"])
      return "busy"
    }
    const movedAt = chatMovedAt(taskId, tabId)
    const sessionId = live.sessionId || tab.row.sessionId
    if (sessionId) await patchTab(daemon, tab, { sessionId, spawned: true }, [])
    await whileClosed(daemon, tab, async () => {
      const { resumed } = await runtime.reviveTab(
        daemon,
        promptTargetOf(tab.task, { worktreePath: tab.worktree }),
        tabId,
        tab.worktree,
        { replaceExited: true, awaitEngine: true, awaitInput: true, reopening: true },
      )
      if (sessionId && !resumed) throw new Error(`it did not reopen conversation ${sessionId}`)
      if (movedAt !== undefined) sendHeadlessControl(headlessControlPath(taskId, tabId), { op: "moved", at: movedAt })
    })
    return "restarted"
  }
  return withDeliveryLock(`${taskId}::${tabId}::replace`, go, { timeoutMs: LOCK_WAIT_MS })
}
