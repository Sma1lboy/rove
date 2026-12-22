import type { DaemonActivityRegistry } from "../activity/activity-registry.ts"
import type { CellPixelSize } from "../contracts/channels-events.ts"
import { type ChannelName, normalizeChannelFilter } from "../contracts/channels.ts"
import type { DaemonEventName } from "../contracts/protocol.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { type TaskListState, withoutPrompts } from "../tasks/task-delta.ts"
import type { DaemonEventBus } from "./event-bus.ts"
import type { DaemonLifetime } from "./lifetime.ts"

export interface SubscribingClient {
  readonly id: number
  subscribed: boolean
  taskDelta?: boolean
  taskPrompts?: boolean
  holdsLifetime: boolean
  channels: ReadonlySet<ChannelName> | null
  cellPixelSize: CellPixelSize | null
}

function readCellPixelSize(payload: Record<string, unknown>): CellPixelSize | null {
  const width = payload.cellPixelWidth
  const height = payload.cellPixelHeight
  if (typeof width !== "number" || typeof height !== "number") return null
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null
  if (width <= 0 || height <= 0) return null
  return { width, height }
}

export interface SubscribeDeps {
  readonly bus: DaemonEventBus
  readonly activity: DaemonActivityRegistry
  readonly lifetime: DaemonLifetime
  readonly clientCount: () => number
  readonly writeEvent: (client: SubscribingClient, name: DaemonEventName, payload: unknown) => void
}

export function handleSubscribe(
  client: SubscribingClient,
  payload: Record<string, unknown>,
  deps: SubscribeDeps,
): Record<string, never> {
  const wasSubscribed = client.subscribed
  client.subscribed = true
  client.taskDelta = payload.taskDelta === true
  client.taskPrompts = !client.taskDelta || payload.taskPrompts !== false
  const role = payload.role === "gui" ? "gui" : "pane"
  client.holdsLifetime = role === "gui"
  client.channels = normalizeChannelFilter(payload.channels)
  client.cellPixelSize = client.holdsLifetime ? readCellPixelSize(payload) : null
  const firstSubscriber = !wasSubscribed
  if (client.holdsLifetime) deps.lifetime.guiAttached()
  logDaemonInfo(
    "conn",
    `client #${client.id} subscribed as ${role}${client.channels ? ` [${[...client.channels].join(",")}]` : ""} — ${deps.clientCount()} client(s), ${deps.lifetime.guiCount()} gui${firstSubscriber ? " (collectors resume)" : ""}`,
  )
  for (const event of deps.bus.snapshot()) {
    if (client.channels && !client.channels.has(event.channel)) continue
    const lean = event.channel === "task.snapshot" && !client.taskPrompts
    const payload = lean ? withoutPrompts(event.payload as TaskListState) : event.payload
    deps.writeEvent(client, event.channel as DaemonEventName, payload)
  }
  if (!client.channels || client.channels.has("engine-state")) {
    for (const payload of deps.activity.replaySnapshot()) {
      deps.writeEvent(client, "engine-state", payload)
    }
  }
  return {}
}
