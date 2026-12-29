import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { type FollowUp, followUpsPath, keptFollowUps } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { type HeadlessLive, headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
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
  const read = (): { live: HeadlessLive | null; kept?: FollowUp[] } => {
    const live = readHeadlessLive(path)
    const kept = live ? [] : keptFollowUps(followUpsPath(taskId, tabId))
    return kept.length > 0 ? { live, kept } : { live }
  }
  const first = read()
  let sent = JSON.stringify(first)
  const check = (): void => {
    const state = read()
    const now = JSON.stringify(state)
    if (now === sent) return
    sent = now
    sendFrame(ws, pushEvent("live.update", { taskId, tabId, ...state, at: Date.now() }))
  }
  const recheck = setInterval(check, RECHECK_MS)
  ws.data.transcriptSubs.set(key, () => {
    unwatch()
    clearInterval(recheck)
  })
  return { ...first, at: Date.now() }
}

function unsubscribeLive(ws: ServerWebSocket<Conn>, args: Readonly<Record<string, unknown>>) {
  const { key } = target(args)
  ws.data.transcriptSubs.get(key)?.()
  ws.data.transcriptSubs.delete(key)
  return {}
}

export const liveSub = (ws: ServerWebSocket<Conn>, op: string, args: Readonly<Record<string, unknown>>) =>
  op === "live.subscribe" ? subscribeLive(ws, args) : unsubscribeLive(ws, args)
