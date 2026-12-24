import type { Socket } from "node:net"
import type { CellPixelSize } from "../contracts/channels-events.ts"
import { hears } from "../contracts/channels.ts"
import { type ChannelName, type DaemonEventName, type DaemonFrame, frameToLine } from "../contracts/protocol.ts"
import { withoutPrompt } from "../tasks/serialize-task.ts"
import { type TaskDelta, type TaskListState, withoutPrompts } from "../tasks/task-delta.ts"
import type { ClientWriter } from "./client-writer.ts"

export interface DaemonClientConnection {
  readonly id: number
  readonly connectedAt: Date
}

export type ClientState = DaemonClientConnection & {
  socket: Socket
  writer: ClientWriter
  gone: AbortController
  subscribed: boolean
  taskDelta?: boolean
  taskPrompts?: boolean
  holdsLifetime: boolean
  channels: ReadonlySet<ChannelName> | null
  far?: boolean
  cellPixelSize: CellPixelSize | null
  lastRequest?: string
}

function replacementKey(frame: DaemonFrame): string | null {
  if (frame.type !== "event") return null
  switch (frame.name) {
    case "task.snapshot":
    case "active-task":
    case "update":
    case "attention.inbox":
    case "gates":
    case "ui-prefs":
    case "state":
    case "machines":
    case "connectors":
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
  client.writer.write(frameToLine(frame), replacementKey(frame), frame.type === "response")
}

function pushTo(client: Pick<ClientState, "writer" | "gone">): (batch: unknown) => Promise<void> {
  return async (batch) => {
    const { signal } = client.gone
    if (signal.aborted) return
    writeFrame(client, { type: "event", name: "api.progress", payload: batch })
    const left = Promise.withResolvers<void>()
    const leave = () => left.resolve()
    signal.addEventListener("abort", leave, { once: true })
    await Promise.race([client.writer.caughtUp(), left.promise])
    signal.removeEventListener("abort", leave)
  }
}

export function callerOf(client: Pick<ClientState, "writer" | "gone">, req: { readonly from?: unknown }) {
  const from = req.from === undefined ? {} : { from: String(req.from) }
  const tell = (name: DaemonEventName, payload: unknown) => writeFrame(client, { type: "event", name, payload })
  return { gone: client.gone.signal, progress: pushTo(client), tell, ...from }
}

function deltaLines(delta: TaskDelta, state: () => TaskListState): { delta(): string; snapshot(): string } {
  let line: string | null = null
  let snapshot: string | null = null
  return {
    delta: () => {
      line ??= frameToLine({ type: "event", name: "task.delta", payload: delta })
      return line
    },
    snapshot: () => {
      snapshot ??= frameToLine({ type: "event", name: "task.snapshot", payload: state() })
      return snapshot
    },
  }
}

export function broadcastTaskDelta(clients: ReadonlySet<ClientState>, delta: TaskDelta, state: TaskListState): void {
  const full = deltaLines(delta, () => state)
  const lean = deltaLines({ ...delta, upsert: delta.upsert.map(withoutPrompt) }, () => withoutPrompts(state))
  for (const client of clients) {
    if (!client.subscribed || !client.taskDelta) continue
    if (client.channels && !client.channels.has("task.snapshot")) continue
    const lines = client.taskPrompts === false ? lean : full
    client.writer.writeDelta(lines.delta(), "task.snapshot", lines.snapshot)
  }
}

export function broadcast(clients: ReadonlySet<ClientState>, frame: DaemonFrame): void {
  const channel = frame.type === "event" && frame.name !== "daemon.stopping" ? (frame.name as ChannelName) : null
  const replaceKey = replacementKey(frame)
  let line: string | null = null
  for (const client of clients) {
    if (!client.subscribed && frame.type === "event") continue
    if (channel === "task.snapshot" && client.taskDelta) continue
    if (channel && !hears(client, channel)) continue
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
    if (frame.from !== undefined) client.far = true
    onRequest(frame, client)
  } catch (err) {
    writeFrame(client, {
      type: "response",
      id: "parse-error",
      error: { message: err instanceof Error ? err.message : String(err) },
    })
  }
}
