import { type MachineEntry, dedupeMachines, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"

export const MACHINE_LIST_DEADLINE_MS = 8_000

export interface MergeDeps {
  readonly machines: () => readonly MachineEntry[]
  readonly tasksOf: (entry: MachineEntry, signal: AbortSignal) => Promise<SerializedTask[] | null>
  readonly deadlineMs: number
}

export async function mergeTaskList(
  local: { tasks?: SerializedTask[] },
  deps: Partial<MergeDeps> = {},
): Promise<{ tasks: SerializedTask[]; unreachableMachines?: string[] }> {
  const machines = dedupeMachines((deps.machines ?? listMachines)())
  if (machines.length === 0) return local as { tasks: SerializedTask[] }
  const tasksOf = deps.tasksOf ?? (await import("@sma1lboy/rove-core/machines/forward.ts")).machineTasks
  const deadlineMs = deps.deadlineMs ?? MACHINE_LIST_DEADLINE_MS
  const tasks: SerializedTask[] = (local.tasks ?? []).map((task) => ({
    ...task,
    origin: { machineId: "local", hostLabel: "local" },
  }))
  const answers = await Promise.all(
    machines.map((entry) => {
      const late = Promise.withResolvers<null>()
      const abort = new AbortController()
      const timer = setTimeout(() => {
        abort.abort()
        late.resolve(null)
      }, deadlineMs)
      return Promise.race([tasksOf(entry, abort.signal).catch(() => null), late.promise]).finally(() =>
        clearTimeout(timer),
      )
    }),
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
