import { readRemoteWorkspace, removeRemoteLink } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace"
import { forwardVerb, requireMachine } from "../../machines/forward.ts"
import { disposeSandboxMachine, sandboxGone } from "../../machines/sandbox.ts"
import type { DisposeTarget, WorkspaceBackend, WorkspaceHandle } from "./types.ts"

// A sandbox that ran out took its worktree with it: nothing is left for a refused delete to protect.
async function expired(machine: string, code: string): Promise<boolean> {
  return code === "MACHINE_UNREACHABLE" && (await sandboxGone(machine).catch(() => false))
}

export class RemoteBackend implements WorkspaceBackend {
  readonly id = "remote"
  readonly capabilities = WORKSPACE_CAPABILITIES.remote

  async materialize(): Promise<WorkspaceHandle> {
    throw new Error("a remote workspace is created by `rove api add --workspace-on <machine>`")
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    const ws = readRemoteWorkspace(target.path)
    if (ws) {
      const gone = await forwardVerb(requireMachine(ws.machine), "delete", {
        "task-id": ws.taskId,
        wait: true,
        ...(opts.force ? { force: true } : {}),
      })
      if (
        !gone.ok &&
        gone.error.code !== "TASK_NOT_FOUND" &&
        !opts.force &&
        !(await expired(ws.machine, gone.error.code))
      )
        throw new Error(gone.error.message)
    }
    removeRemoteLink(target.path)
    if (ws) await disposeSandboxMachine(ws.machine)
  }

  async dirtyPaths(): Promise<readonly string[]> {
    return []
  }
}
