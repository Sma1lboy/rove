import type { ServerWebSocket } from "bun"
import { sendFrame } from "./peer.ts"
import { optStr, pushEvent, str } from "./protocol.ts"
import type { BridgeDeps, Conn } from "./server-types.ts"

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
