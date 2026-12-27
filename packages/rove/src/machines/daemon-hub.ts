import { MachineHub } from "@sma1lboy/rove-client/machines/hub.ts"
import type { MachinesPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { startMachineAutoUpdate } from "./auto-update.ts"

const PUBLISH_DEBOUNCE_MS = 50

export function startDaemonMachineHub(bus: Pick<DaemonEventBus, "publish" | "onPublish" | "latest">): () => void {
  const hub = new MachineHub()
  let timer: ReturnType<typeof setTimeout> | null = null
  const archives = () => {
    const kept = bus.latest("machines")?.archives
    return kept ? { archives: kept } : {}
  }
  const publish = (): void => {
    timer = null
    const live = hub.liveSignal().get()
    const payload: MachinesPayload = {
      machines: hub.machinesSignal().get(),
      tasks: hub
        .tasksSignal()
        .get()
        .map((task) => ({ ...task, kind: task.kind ?? "task", pinned: task.pinned ?? false })),
      ...archives(),
      live: {
        activity: Object.fromEntries(live.activity),
        changes: Object.fromEntries(live.changes),
        tokens: Object.fromEntries(live.tokens),
        tabs: Object.fromEntries(live.tabs),
        status: Object.fromEntries(live.status),
        asks: Object.fromEntries(live.asks),
      },
    }
    bus.publish("machines", payload)
  }
  const schedule = (): void => {
    timer ??= setTimeout(publish, PUBLISH_DEBOUNCE_MS)
  }
  const stops = [hub.machinesSignal(), hub.tasksSignal(), hub.liveSignal()].map((signal) => signal.subscribe(schedule))
  stops.push(hub.onPanel((panel) => bus.publish("panel.show", panel)))
  let lastRegistry: string | null = null
  const offState = bus.onPublish((event) => {
    if (event.channel !== "state") return
    const state = (event.payload as { state: Record<string, unknown> }).state
    const text = JSON.stringify(state.machines ?? null)
    if (text === lastRegistry) return
    lastRegistry = text
    hub.sync()
  })
  hub.sync()
  publish()
  const stopAutoUpdate = startMachineAutoUpdate(hub.machinesSignal())
  return () => {
    stopAutoUpdate()
    offState()
    for (const stop of stops) stop()
    if (timer) clearTimeout(timer)
    hub.dispose()
    bus.publish("machines", {
      machines: [],
      tasks: [],
      ...archives(),
      live: { activity: {}, changes: {}, tokens: {} },
    })
  }
}
