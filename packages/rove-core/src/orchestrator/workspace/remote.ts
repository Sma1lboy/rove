import { readRemoteWorkspace, removeRemoteLink } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace"
import { forwardVerb, requireMachine } from "../../machines/forward.ts"
import { getMachine } from "../../machines/registry.ts"
import { disposeSandboxMachine, sandboxRunning } from "../../machines/sandbox.ts"
import type { DisposeTarget, WorkspaceBackend, WorkspaceHandle } from "./types.ts"

export class RemoteBackend implements WorkspaceBackend {
  readonly id = "remote"
  readonly capabilities = WORKSPACE_CAPABILITIES.remote

  async materialize(): Promise<WorkspaceHandle> {
    throw new Error("a remote workspace is created by `rove api add --workspace-on <machine>`")
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    const ws = readRemoteWorkspace(target.path)
    const sandbox = ws ? getMachine(ws.machine)?.sandbox !== undefined : false
    if (ws && (!sandbox || (await sandboxRunning(ws.machine)))) {
      const gone = await forwardVerb(requireMachine(ws.machine), "delete", {
        "task-id": ws.taskId,
        wait: true,
        ...(opts.force ? { force: true } : {}),
      })
      if (!gone.ok && gone.error.code !== "TASK_NOT_FOUND" && !opts.force) throw new Error(gone.error.message)
    }
    removeRemoteLink(target.path)
    if (ws && sandbox) await closeSandboxIfUnused(ws.machine)
  }

  async dirtyPaths(): Promise<readonly string[]> {
    return []
  }
}

export async function closeSandboxIfUnused(alias: string): Promise<void> {
  const listed = await forwardVerb(requireMachine(alias), "list", {})
  const left = listed.ok ? ((listed.result as { tasks?: unknown[] }).tasks?.length ?? 0) : null
  if (left === 0 || (left === null && !(await sandboxRunning(alias)))) await disposeSandboxMachine(alias)
}
