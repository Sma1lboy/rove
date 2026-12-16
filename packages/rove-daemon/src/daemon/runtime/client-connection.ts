import type { Socket } from "node:net"
import type { CellPixelSize } from "../contracts/channels-events.ts"
import { type ChannelName, type DaemonFrame, frameToLine } from "../contracts/protocol.ts"
import type { ClientWriter } from "./client-writer.ts"

export interface DaemonClientConnection {
  readonly id: number
  readonly connectedAt: Date
}

export type ClientState = DaemonClientConnection & {
  socket: Socket
  writer: ClientWriter
  subscribed: boolean
  taskDelta?: boolean
  holdsLifetime: boolean
  channels: ReadonlySet<ChannelName> | null
  cellPixelSize: CellPixelSize | null
  lastRequest?: string
}

function replacementKey(frame: DaemonFrame): string | null {
  if (frame.type !== "event") return null
  switch (frame.name) {
    case "task.snapshot":
    case "task.delta":
    case "active-task":
    case "update":
    case "attention.inbox":
    case "gates":
    case "ui-prefs":
    case "state":
    case "machines":
    case "worktree.changes":
    case "transcript.activity":
    case "usage.snapshot":
    case "usage.context":
      return frame.name
    default:
      return null
  }
}

export function writeFrame(client: Pick<ClientState, "writer">, frame: DaemonFrame): void {
  client.writer.write(frameToLine(frame), replacementKey(frame))
}

export function broadcast(clients: ReadonlySet<ClientState>, frame: DaemonFrame): void {
  const channel = frame.type === "event" && frame.name !== "daemon.stopping" ? (frame.name as ChannelName) : null
  const replaceKey = replacementKey(frame)
  let line: string | null = null
  for (const client of clients) {
    if (!client.subscribed && frame.type === "event") continue
    if (channel === "task.snapshot" && client.taskDelta) continue
    if (frame.type === "event" && frame.name === "task.delta") {
      if (!client.taskDelta || (client.channels && !client.channels.has("task.snapshot"))) continue
    } else if (channel && client.channels && !client.channels.has(channel)) continue
    line ??= frameToLine(frame)
    client.writer.write(line, replaceKey)
  }
}

export function handleClientLine(
  client: ClientState,
  line: string,
  onRequest: (req: Extract<DaemonFrame, { type: "request" }>, client: ClientState) => void,
): void {
  if (line.trim().length === 0) return
  try {
    const frame = JSON.parse(line) as DaemonFrame
    if (frame.type !== "request") throw new Error("daemon only accepts request frames from clients")
    onRequest(frame, client)
  } catch (err) {
    writeFrame(client, {
      type: "response",
      id: "parse-error",
      error: { message: err instanceof Error ? err.message : String(err) },
    })
  }
}
