import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { taskEdit } from "../lib/optimistic.ts"

export function demoMove(op: string, args: Readonly<Record<string, unknown>>, subscribed: object): boolean {
  const payload = subscribed as { tasks: readonly TaskRow[] }
  if (!Array.isArray(payload.tasks)) return false
  if (op === "project.move") {
    payload.tasks = taskEdit(op, args, payload.tasks)?.(payload as TasksPayload).tasks ?? payload.tasks
    return true
  }
  if (op !== "task.move") return false
  const rows = payload.tasks.map((row) => ({ ...row }))
  const at = rows.findIndex((row) => row.id === args.taskId)
  const row = rows[at]
  const other = rows[at + (args.direction === "up" ? -1 : 1)]
  if (row && other && row.repo === other.repo) [row.order, other.order] = [other.order ?? 0, row.order ?? 0]
  payload.tasks = rows.sort((x, y) => Number(x.order) - Number(y.order))
  return true
}
