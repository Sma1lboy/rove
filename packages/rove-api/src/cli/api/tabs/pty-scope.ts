import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { type PtyScope, ptyScopeFor } from "@sma1lboy/rove-daemon/daemon/pty-alias"

export async function ptyScopeOf(daemon: DaemonRpc, task: Pick<SerializedTask, "id" | "ptyAlias">): Promise<PtyScope> {
  const listed = await daemon.request<{ tasks: SerializedTask[] }>("task.list", {}).catch(() => ({ tasks: [] }))
  const scope = ptyScopeFor(listed.tasks, task.id)
  return task.ptyAlias ? { ...scope, alias: task.ptyAlias } : scope
}
