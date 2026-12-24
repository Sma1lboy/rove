import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { RemoteOrchestrator } from "../client/remote-orchestrator.ts"
import { farRequest } from "./far-request.ts"
import { type MachineStatus, NO_LIVE, type RemoteLive, stampOrigin } from "./hub.ts"

interface Remote {
  readonly machines: readonly MachineStatus[]
  readonly tasks: readonly Task[]
  readonly live: RemoteLive
}

export function decodeMachines(payload: unknown): Remote | null {
  const p = payload as { machines?: unknown; tasks?: unknown; live?: Record<string, unknown> } | null
  if (!p || !Array.isArray(p.machines) || !Array.isArray(p.tasks) || !p.live || typeof p.live !== "object") return null
  const map = (value: unknown) =>
    new Map(value && typeof value === "object" ? Object.entries(value as Record<string, never>) : [])
  const activity = map(p.live.activity)
  const status = map(p.live.status)
  for (const task of p.tasks as Task[]) {
    if (!task?.origin?.stale) continue
    activity.delete(String(task.id))
    status.delete(String(task.id))
  }
  return {
    machines: p.machines as MachineStatus[],
    tasks: p.tasks as Task[],
    live: {
      activity,
      changes: map(p.live.changes),
      tokens: map(p.live.tokens),
      tabs: map(p.live.tabs),
      status,
      asks: map(p.live.asks),
    },
  }
}

export class MachineFeed {
  private readonly machinesAcc = createStateCell<readonly MachineStatus[]>([], "machines.status")
  private readonly remoteTasksAcc = createStateCell<readonly Task[] | null>(null, "machines.remoteTasks")
  private readonly tasksAcc: ReadableState<Task[]>
  private merged: { local: Task[]; remote: readonly Task[]; value: Task[] } | null = null
  private readonly liveAcc = createStateCell<RemoteLive>(NO_LIVE, "machines.live")
  private readonly stops: Array<() => void>

  constructor(private readonly local: RemoteOrchestrator) {
    this.tasksAcc = this.mergedTasks()
    const raw = local.rawChannelSignal("machines")
    const take = (): void => {
      const payload = raw.get()
      if (payload === null) {
        this.liveAcc.set({ ...this.liveAcc.get(), activity: new Map() })
        return
      }
      const next = decodeMachines(payload)
      if (!next) return
      this.machinesAcc.set(next.machines)
      this.liveAcc.set(next.live)
      this.remoteTasksAcc.set(next.machines.length === 0 ? null : next.tasks)
    }
    this.stops = [raw.subscribe(take)]
    take()
    local.sendFarTasksWith(
      farRequest((taskId) => this.remoteTasksAcc.get()?.find((task) => String(task.id) === taskId)?.origin?.machineId),
    )
  }

  machinesSignal(): ReadableState<readonly MachineStatus[]> {
    return this.machinesAcc
  }

  tasksSignal(): ReadableState<Task[]> {
    return this.tasksAcc
  }

  liveSignal(): ReadableState<RemoteLive> {
    return this.liveAcc
  }

  private mergedTasks(): ReadableState<Task[]> {
    const localTasks = this.local.tasksSignal()
    const get = (): Task[] => {
      const local = localTasks.get()
      const remote = this.remoteTasksAcc.get()
      if (remote === null) return local
      if (this.merged?.local !== local || this.merged.remote !== remote) {
        const value = [...local.map((task) => stampOrigin(task, "local", "local")), ...remote]
        this.merged = { local, remote, value }
      }
      return this.merged.value
    }
    const state = get as ReadableState<Task[]>
    state.get = get
    state.subscribe = (listener) => {
      const stopLocal = localTasks.subscribe(listener)
      const stopRemote = this.remoteTasksAcc.subscribe(listener)
      return () => {
        stopLocal()
        stopRemote()
      }
    }
    return state
  }

  dispose(): void {
    for (const stop of this.stops) stop()
  }
}
