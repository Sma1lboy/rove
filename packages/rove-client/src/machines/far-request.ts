import { machineRequest, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { RPC_HOME } from "@sma1lboy/rove-core/machines/rpc-home.ts"
import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { FarRequest } from "../client/remote-orchestrator.ts"

function goesThere(name: DaemonRequestName): boolean {
  if (name === "task.setActive") return false
  return name === "task.archivePreflight" || RPC_HOME[name] === "session" || RPC_HOME[name] === "code"
}

export function farRequest(machineOf: (taskId: string) => string | undefined): FarRequest {
  return (name, payload) => {
    if (!goesThere(name)) return undefined
    const about = (payload ?? {}) as { taskId?: string; taskIds?: readonly string[] }
    const taskId = about.taskId ?? about.taskIds?.[0]
    const machine = taskId === undefined ? undefined : machineOf(taskId)
    if (machine === undefined) return undefined
    return (async () => machineRequest(requireMachine(machine), name, payload as Record<string, unknown>))()
  }
}
