import { machineRequest, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { FarRequest } from "../client/remote-orchestrator.ts"

const MENU_ACTIONS: ReadonlySet<DaemonRequestName> = new Set<DaemonRequestName>([
  "task.rename",
  "task.pin",
  "task.archive",
  "task.archivePreflight",
  "task.delete",
])

export function farRequest(machineOf: (taskId: string) => string | undefined): FarRequest {
  return (name, payload) => {
    if (!MENU_ACTIONS.has(name)) return undefined
    const about = payload as { taskId?: string; taskIds?: readonly string[] }
    const taskId = about.taskId ?? about.taskIds?.[0]
    const machine = taskId === undefined ? undefined : machineOf(taskId)
    if (machine === undefined) return undefined
    return (async () => machineRequest(requireMachine(machine), name, payload as Record<string, unknown>))()
  }
}
