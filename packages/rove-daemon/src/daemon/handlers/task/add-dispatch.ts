import { coerceDispatcherGroup } from "../../../task-tree.ts"
import type { DaemonTask, TaskDispatcher } from "../../contracts/contracts.ts"
import { optionalString } from "../handler-validators.ts"
import type { DaemonHandlerContext } from "../handlers.ts"

function dispatcherGroup(payload: Record<string, unknown>): TaskDispatcher["group"] | undefined {
  const raw = optionalString(payload, "dispatcherGroup")
  if (!raw) return undefined
  try {
    return coerceDispatcherGroup(JSON.parse(raw))
  } catch {
    return undefined
  }
}

export function payloadDispatcher(payload: Record<string, unknown>): TaskDispatcher | undefined {
  const taskId = optionalString(payload, "dispatcherTaskId")
  if (!taskId) return undefined
  const group = dispatcherGroup(payload)
  return { taskId, tabId: optionalString(payload, "dispatcherTabId") || "tab-1", ...(group && { group }) }
}

export function recordAddDispatch(
  ctx: DaemonHandlerContext,
  dispatcher: TaskDispatcher | undefined,
  task: DaemonTask,
): void {
  if (!dispatcher) return
  ctx.dispatches?.record({
    kind: "add",
    from: dispatcher,
    to: { taskId: task.id, tabId: "tab-1" },
    promptHead: task.title,
    delivered: true,
  })
}
