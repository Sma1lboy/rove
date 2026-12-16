import type { TaskRow } from "rove-bridge/protocol"
import { RAIL_STATES, type RailState, stateOf } from "../rail/rail-states.ts"

const REASONS: ReadonlySet<string> = new Set([
  "refused",
  "timeout",
  "host-key-changed",
  "host-key-unverified",
  "auth-denied",
  "unresolved",
  "ssh-failed",
  "no-rove",
  "no-daemon",
  "bad-status",
  "handshake",
  "no-forwarding",
  "lost",
  "sandbox-silent",
])

export function reasonKey(reason: string | null | undefined): string | null {
  return reason && REASONS.has(reason) ? `machines.reason.${reason}` : null
}

export function tasksOfMachine(tasks: readonly TaskRow[], alias: string): TaskRow[] {
  return tasks.filter(
    (task) => (task.machine?.id === alias || task.workspaceOn === alias) && !task.routine && !task.deleting,
  )
}

export function groupByState(
  tasks: readonly TaskRow[],
): Array<{ readonly state: RailState; readonly tasks: TaskRow[] }> {
  const groups = RAIL_STATES.map((state) => ({ state, tasks: [] as TaskRow[] }))
  for (const task of tasks) groups[RAIL_STATES.indexOf(stateOf(task))]?.tasks.push(task)
  return groups.filter((group) => group.tasks.length > 0)
}
