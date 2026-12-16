import type { ServerWebSocket } from "bun"
import { sendFrame } from "../transport/peer.ts"
import { optStr, pushEvent, str } from "../transport/protocol.ts"
import type { BridgeDeps, Conn } from "../transport/server-types.ts"
import { liveSub } from "./live-subs.ts"

export function subscribeTranscript(
  deps: BridgeDeps,
  ws: ServerWebSocket<Conn>,
  args: Readonly<Record<string, unknown>>,
): { streaming: boolean } {
  const taskId = str(args, "taskId")
  const tab = optStr(args, "tab")
  const cursor = optStr(args, "cursor") ?? null
  if (!deps.transcripts) return { streaming: false }
  const key = `${taskId}::${tab ?? ""}`
  ws.data.transcriptSubs.get(key)?.()
  const unsub = deps.transcripts.subscribe({ taskId, tab, cursor }, (update) =>
    sendFrame(ws, pushEvent("transcript.update", update)),
  )
  ws.data.transcriptSubs.set(key, unsub)
  return { streaming: true }
}

export function unsubscribeTranscript(
  ws: ServerWebSocket<Conn>,
  args: Readonly<Record<string, unknown>>,
): Record<string, never> {
  const taskId = str(args, "taskId")
  const tab = optStr(args, "tab")
  const key = `${taskId}::${tab ?? ""}`
  ws.data.transcriptSubs.get(key)?.()
  ws.data.transcriptSubs.delete(key)
  return {}
}

export function subscription(
  deps: BridgeDeps,
  ws: ServerWebSocket<Conn>,
  op: string,
  args: Readonly<Record<string, unknown>>,
) {
  if (op === "transcript.subscribe") return subscribeTranscript(deps, ws, args)
  if (op === "transcript.unsubscribe") return unsubscribeTranscript(ws, args)
  return liveSub(ws, op, args)
}
