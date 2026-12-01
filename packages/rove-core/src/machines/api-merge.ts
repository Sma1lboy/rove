import { machineTasks } from "@sma1lboy/rove-core/machines/forward.ts"
import { dedupeMachines, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"

export async function mergeTaskList(local: { tasks?: SerializedTask[] }): Promise<{ tasks: SerializedTask[] }> {
  const machines = dedupeMachines(listMachines())
  if (machines.length === 0) return local as { tasks: SerializedTask[] }
  const tasks: SerializedTask[] = (local.tasks ?? []).map((task) => ({
    ...task,
    origin: { machineId: "local", hostLabel: "local" },
  }))
  for (const entry of machines) {
    const remote = await machineTasks(entry)
    if (!remote) continue
    const hostLabel = entry.alias
    for (const task of remote) {
      const kind = (task.kind as string) === "main" ? "dir" : task.kind
      tasks.push({ ...task, kind, origin: { machineId: entry.alias, hostLabel } })
    }
  }
  return { tasks }
}
