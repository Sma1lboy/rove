import type { TaskRow } from "rove-bridge/protocol"

export interface PortHome {
  readonly taskId: string
  readonly machine: string
  readonly label: string
}

export function portHome(
  task: Pick<TaskRow, "id" | "machine" | "workspaceOn"> | null | undefined,
): PortHome | undefined {
  const machine = task?.machine?.id ?? task?.workspaceOn
  return task && machine ? { taskId: task.id, machine, label: task.machine?.label ?? machine } : undefined
}

export const askedOf = (home: PortHome | undefined) =>
  home ? { taskId: home.taskId, machine: home.machine } : undefined
