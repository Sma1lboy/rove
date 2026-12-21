import { worktreeRowLabel } from "@sma1lboy/rove-client/sidebar/tree-labels.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

export function rowLabels(tasks: readonly SerializedTask[]): ReadonlyMap<string, string> {
  return new Map(tasks.map((task) => [task.id, worktreeRowLabel(task as unknown as Task)]))
}
