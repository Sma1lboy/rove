import {
  type HeadlessLive,
  canRenewHost,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { listHostedSessionsOrNull } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { treeOf } from "@sma1lboy/rove-core/engine/session/process-tree.ts"
import { isProcessAlive } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { recordPtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import type { TabPlace } from "../rewind/rewind-session.ts"
import { ensureHostFor } from "../tabs/session-failed.ts"

const ACCEPT_MS = 3_000
const EXIT_MS = 12_000
const POLL_MS = 50

async function drainHost(taskId: string, tabId: string, live: HeadlessLive): Promise<boolean> {
  const { pid, movedAt } = live
  const path = headlessLivePath(taskId, tabId)
  const current = readHeadlessLive(path)
  if (current?.pid !== pid || current.movedAt !== movedAt || !canRenewHost(current)) return false
  const until = Date.now() + ACCEPT_MS
  if (live.canRenew) sendHeadlessControl(headlessControlPath(taskId, tabId), { op: "renew", pid, until, movedAt })
  else process.kill(pid, "SIGTERM")
  while (isProcessAlive(pid)) {
    const seen = readHeadlessLive(path)
    if (seen && (seen.pid !== pid || !canRenewHost(seen) || seen.movedAt !== movedAt)) return false
    if (seen && live.canRenew && Date.now() >= until) return false
    if (Date.now() >= until + EXIT_MS) break
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  return true
}

export async function retireBot(tab: TabPlace, live: HeadlessLive): Promise<boolean> {
  const { key, task, tabId } = tab
  const host = await ensureHostFor(task.id, "no PTY host to update the bot in")
  try {
    const sessions = await listHostedSessionsOrNull(host.rpc)
    const session = sessions?.find((row) => row.key === key && row.alive)
    if (!session?.pid || live.pid <= 1 || live.pid === process.pid) return false
    const tree = await treeOf(session.pid)
    if (!tree.includes(live.pid) || tree.includes(process.pid)) return false
    if (!(await drainHost(task.id, tabId, live))) return false
    const result = await host.rpc.request<{ accepted?: boolean; ended?: boolean; reason?: string }>("pty.kill", {
      key,
      wait: true,
      reason: "rove-update",
      ...(session.generation && { expectedGeneration: session.generation }),
    })
    if (result.accepted === false || result.ended === false) return false
    if (!result.reason)
      recordPtyExit({
        key,
        pid: session.pid,
        reason: "rove-update",
        exit: { code: null, signal: null, at: new Date().toISOString() },
        tail: "",
      })
    return true
  } finally {
    host.close()
  }
}
