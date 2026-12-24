import type { TaskRow } from "rove-bridge/protocol"

export const ownsCode = (task: Pick<TaskRow, "kind" | "workspaceOn" | "ownsBranch">): boolean =>
  task.kind === "task" || (task.workspaceOn !== undefined && task.ownsBranch === true)

export const codeAway = (task: Pick<TaskRow, "machine" | "workspaceOn" | "ownsBranch">): boolean =>
  task.machine?.stale === true || (task.workspaceOn !== undefined && task.ownsBranch !== true)

export const codeHost = (task: Pick<TaskRow, "machine" | "workspaceOn">): string | undefined =>
  task.machine?.label ?? task.workspaceOn

export const canFork = (task: TaskRow): boolean =>
  ownsCode(task) && !codeAway(task) && !task.noProject && !task.noWorktree
