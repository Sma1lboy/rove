import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { DispatchFeed } from "../dispatch-feed.ts"
import { EngineEventFeed } from "../engine-events.ts"
import { PanelFeed } from "../panels.ts"
import { type FarStatus, RowStatusFeed } from "../row-status.ts"
import { SPACE_CHANNELS, wireSpaces } from "../spaces/space-wiring.ts"

const STATUS_RECONNECT_MS = 1_000
const STATUS_RECONNECT_MAX_MS = 30_000

export async function connectStatusClient(daemonSocket: string, far: FarStatus) {
  const statusClient = new RoveDaemonClient(daemonSocket)
  const rowStatus = new RowStatusFeed(statusClient, far)
  const dispatches = new DispatchFeed(statusClient)
  const panels = new PanelFeed()
  statusClient.onChannel("panel.show", (panel) => panels.push(panel))
  const engineEvents = new EngineEventFeed()
  statusClient.onChannel("engine.event", (event) => engineEvents.push(event))
  const participantListeners = new Set<() => void>()
  const fireParticipants = () => {
    for (const listener of participantListeners) listener()
  }
  statusClient.onChannel("participants", fireParticipants)
  const onParticipants = (listener: () => void) => {
    participantListeners.add(listener)
    return () => participantListeners.delete(listener)
  }
  const engineStateListeners = new Set<(taskId: string) => void>()
  statusClient.onChannel("engine-state", (ev) => {
    for (const listener of engineStateListeners) listener(ev.taskId)
  })
  const onEngineState = (listener: (taskId: string) => void) => {
    engineStateListeners.add(listener)
    return () => engineStateListeners.delete(listener)
  }
  const { spaces, spaceFeed, resync: resyncSpaces } = wireSpaces(statusClient)
  let statusRetryMs = STATUS_RECONNECT_MS
  const syncStatus = async (): Promise<void> => {
    try {
      await statusClient.subscribe({
        channels: [
          "row.status",
          "dispatch.snapshot",
          "panel.show",
          "tabs.changed",
          "engine-state",
          "engine.lifecycle",
          "engine.event",
          "participants",
          ...SPACE_CHANNELS,
        ],
        role: "pane",
      })
      await Promise.all([rowStatus.resync(), dispatches.resync(), resyncSpaces()])
      fireParticipants()
      statusRetryMs = STATUS_RECONNECT_MS
    } catch {
      statusClient.forceDisconnect()
      setTimeout(() => void syncStatus(), statusRetryMs)
      statusRetryMs = Math.min(statusRetryMs * 2, STATUS_RECONNECT_MAX_MS)
    }
  }
  statusClient.onLifecycle("close", () => {
    setTimeout(() => void syncStatus(), STATUS_RECONNECT_MS)
  })
  await syncStatus()
  return { statusClient, rowStatus, dispatches, panels, engineEvents, onParticipants, onEngineState, spaces, spaceFeed }
}
