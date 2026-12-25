import { type MachineEntry, dedupeMachines, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { MACHINE_LIST_DEADLINE_MS, withinDeadline } from "./deadline.ts"
import { recheckInBackground } from "./reachability.ts"

export { MACHINE_LIST_DEADLINE_MS, withinDeadline }

export interface MergeDeps {
  readonly machines: () => readonly MachineEntry[]
  readonly tasksOf: (
    entry: MachineEntry,
    signal: AbortSignal,
    fields?: readonly string[],
  ) => Promise<SerializedTask[] | null>
  readonly deadlineMs: number
  readonly recheck: (alias: string) => void
}

export async function mergeTaskList(
  local: { tasks?: SerializedTask[] },
  deps: Partial<MergeDeps> = {},
  fields?: readonly string[],
): Promise<{ tasks: SerializedTask[]; unreachableMachines?: string[] }> {
  const machines = dedupeMachines((deps.machines ?? listMachines)())
  if (machines.length === 0) return local as { tasks: SerializedTask[] }
  const tasksOf = deps.tasksOf ?? (await import("@sma1lboy/rove-core/machines/forward.ts")).machineTasks
  const recheck = deps.recheck ?? recheckInBackground
  const deadlineMs = deps.deadlineMs ?? MACHINE_LIST_DEADLINE_MS
  const tasks: SerializedTask[] = (local.tasks ?? []).map((task) => ({
    ...task,
    origin: { machineId: "local", hostLabel: "local" },
  }))
  const answers = await Promise.all(
    machines.map((entry) =>
      withinDeadline((signal) => {
        signal.addEventListener("abort", () => recheck(entry.alias), { once: true })
        return tasksOf(entry, signal, fields)
      }, deadlineMs),
    ),
  )
  const unreachableMachines: string[] = []
  machines.forEach((entry, i) => {
    const remote = answers[i]
    if (!remote) {
      unreachableMachines.push(entry.alias)
      return
    }
    for (const task of remote) {
      const kind = (task.kind as string) === "main" ? "dir" : task.kind
      tasks.push({ ...task, kind, origin: { machineId: entry.alias, hostLabel: entry.alias } })
    }
  })
  return unreachableMachines.length > 0 ? { tasks, unreachableMachines } : { tasks }
}
