import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { watchTarget } from "@sma1lboy/rove-daemon/daemon/automations/watch-target.ts"
import type { ServerWebSocket } from "bun"
import { sendFrame } from "../transport/peer.ts"
import { BridgeError, pushEvent, str } from "../transport/protocol.ts"
import type { Conn } from "../transport/server-types.ts"

const RECHECK_MS = 1000

function target(args: Readonly<Record<string, unknown>>): { taskId: string; tabId: string; path: string; key: string } {
  const taskId = str(args, "taskId")
  const tabId = str(args, "tabId")
  try {
    return { taskId, tabId, path: headlessLivePath(taskId, tabId), key: `live::${taskId}::${tabId}` }
  } catch {
    throw new BridgeError("BAD_ARGS", "bad taskId or tabId")
  }
}

function subscribeLive(ws: ServerWebSocket<Conn>, args: Readonly<Record<string, unknown>>) {
  const { taskId, tabId, path, key } = target(args)
  ws.data.transcriptSubs.get(key)?.()
  mkdirSync(dirname(path), { recursive: true })
  const unwatch = watchTarget(path, () => check(), RECHECK_MS)
  let live = readHeadlessLive(path)
  let sent = JSON.stringify(live)
  const check = (): void => {
    live = readHeadlessLive(path)
    const now = JSON.stringify(live)
    if (now === sent) return
    sent = now
    sendFrame(ws, pushEvent("live.update", { taskId, tabId, live, at: Date.now() }))
  }
  const recheck = setInterval(check, RECHECK_MS)
  ws.data.transcriptSubs.set(key, () => {
    unwatch()
    clearInterval(recheck)
  })
  return { live, at: Date.now() }
}

function unsubscribeLive(ws: ServerWebSocket<Conn>, args: Readonly<Record<string, unknown>>) {
  const { key } = target(args)
  ws.data.transcriptSubs.get(key)?.()
  ws.data.transcriptSubs.delete(key)
  return {}
}

export const liveSub = (ws: ServerWebSocket<Conn>, op: string, args: Readonly<Record<string, unknown>>) =>
  op === "live.subscribe" ? subscribeLive(ws, args) : unsubscribeLive(ws, args)
