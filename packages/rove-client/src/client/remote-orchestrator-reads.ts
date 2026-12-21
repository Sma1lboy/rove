import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Unsubscribe } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { deserializeTask } from "./remote-orchestrator-payloads.ts"

export function subscribeTasksOp(
  tasks: ReadableState<Task[]>,
  listener: (snapshot: readonly Task[]) => void,
): Unsubscribe {
  try {
    listener(tasks())
  } catch (err) {
    console.error("[rove RemoteOrchestrator] task listener threw on subscribe:", err)
  }
  return tasks.subscribe(() => {
    try {
      listener(tasks.get())
    } catch (err) {
      console.error("[rove RemoteOrchestrator] task listener threw:", err)
    }
  })
}

export async function legacyAdoptedTasksOp(client: RoveDaemonClient): Promise<readonly Task[]> {
  const res = await client.request<{ tasks: SerializedTask[] }>("worktree.legacyAdopted", {})
  return res.tasks.map(deserializeTask)
}
