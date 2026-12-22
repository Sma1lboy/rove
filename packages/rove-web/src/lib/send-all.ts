import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import { forgetUnsent } from "../transcript/outbox-store.ts"
import { taskEdit } from "./optimistic.ts"

const ARCHIVES_AT_ONCE = 6

export function sendAll<T = unknown>(
  model: AppModel,
  tasks: readonly TaskRow[],
  op: string,
  args: (task: TaskRow) => Record<string, unknown>,
): Promise<PromiseSettledResult<T>[]> {
  const lanes = new Map<string, Promise<unknown>>()
  return Promise.allSettled(
    tasks.map((task, i) => {
      const params = { taskId: task.id, ...args(task) }
      const lane = task.machine?.id ?? (op === "task.archive" ? `here-${i % ARCHIVES_AT_ONCE}` : "")
      const send = (lanes.get(lane) ?? Promise.resolve()).then(() => model.client.request<T>(op, params))
      if (op === "task.delete") void send.then(() => forgetUnsent(task.id)).catch(() => {})
      lanes.set(
        lane,
        send.catch(() => {}),
      )
      const edit = taskEdit(op, params)
      return edit ? model.optimistic(edit, () => send) : send
    }),
  )
}
