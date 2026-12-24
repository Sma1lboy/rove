import { type DaemonRpc, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type PtyScope, ptyScopeFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"

export async function ptyScopeOf(daemon: DaemonRpc, task: Pick<SerializedTask, "id" | "ptyAlias">): Promise<PtyScope> {
  const tasks = await taskRows(daemon, ["id", "ptyAlias"]).catch(() => [])
  const scope = ptyScopeFor(tasks, task.id)
  return task.ptyAlias ? { ...scope, alias: task.ptyAlias } : scope
}
