import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useSyncExternalStore } from "react"
import type { MachineLayerEntry } from "../../tui/panes/sidebar/machine-layer.ts"

let hub: MachineFeed | null = null

export function setMachineHub(next: MachineFeed | null): void {
  hub = next
}

const NO_MACHINES: readonly MachineLayerEntry[] = []

export function useMergedTasks(orchestrator: RemoteOrchestrator): readonly Task[] {
  const state = hub ? hub.tasksSignal() : orchestrator.tasksSignal()
  return useSyncExternalStore(state.subscribe, state.get, state.get)
}

export function useMachineRows(): readonly MachineLayerEntry[] {
  const state = hub?.machinesSignal()
  const subscribe = state?.subscribe ?? noopSubscribe
  const get = state?.get ?? emptyRows
  return useSyncExternalStore(subscribe, get, get)
}

export function useFarTabStatus(taskId: string, tabId: string): TabStatus | undefined {
  const live = hub?.liveSignal()
  const get = () => live?.get().status.get(taskId)?.tabs[tabId]
  return useSyncExternalStore(live?.subscribe ?? noopSubscribe, get, get)
}

function noopSubscribe(): () => void {
  return () => {}
}
function emptyRows(): readonly MachineLayerEntry[] {
  return NO_MACHINES
}

export function machineOfTask(taskId: string | null | undefined): string | null {
  if (!hub || !taskId) return null
  const task = hub
    .tasksSignal()
    .get()
    .find((row) => String(row.id) === taskId)
  const alias = task?.origin?.machineId
  return alias && alias !== "local" ? alias : null
}

export function remoteTaskOf(taskId: string): { machine: string; taskId: string } | undefined {
  const machine = machineOfTask(taskId)
  return machine ? { machine, taskId } : undefined
}
