import { readRemoteWorkspace, remoteLinksOn, removeRemoteLink } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace.ts"
import { forwardVerb, requireMachine } from "../../machines/forward.ts"
import { getMachine, listMachines } from "../../machines/registry.ts"
import { disposeSandboxMachine } from "../../machines/sandbox.ts"
import type { DisposeTarget, WorkspaceBackend, WorkspaceHandle } from "./types.ts"

export class RemoteBackend implements WorkspaceBackend {
  readonly id = "remote"
  readonly capabilities = WORKSPACE_CAPABILITIES.remote

  async materialize(): Promise<WorkspaceHandle> {
    throw new Error("a remote workspace is created by `rove api add --workspace-on <machine>`")
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    const ws = readRemoteWorkspace(target.path)
    const machine = ws && getMachine(ws.machine)
    if (!ws || !machine) return removeRemoteLink(target.path)
    const box = machine.sandbox
    const sandbox = box !== undefined
    const gone = await forwardVerb(requireMachine(ws.machine), "delete", {
      "task-id": ws.taskId,
      wait: true,
      ...(opts.force ? { force: true } : {}),
    })
    const unanswered = sandbox && !gone.ok && ["MACHINE_UNREACHABLE", "MACHINE_NO_ANSWER"].includes(gone.error.code)
    if (!gone.ok && gone.error.code !== "TASK_NOT_FOUND" && !opts.force && !unanswered)
      throw new Error(gone.error.message)
    removeRemoteLink(target.path)
    if (box?.owner) {
      if (box.ownerRemote === ws.taskId) await disposeSandboxMachine(ws.machine).catch(() => undefined)
    } else if (sandbox) await closeSandboxIfUnused(ws.machine, unanswered)
  }

  async dirtyPaths(): Promise<readonly string[]> {
    return []
  }
}

export async function closeSandboxOwnedBy(taskId: string): Promise<void> {
  const owned = listMachines().filter((m) => m.sandbox?.owner === taskId)
  for (const m of owned) await disposeSandboxMachine(m.alias).catch(() => undefined)
}

export async function closeSandboxIfUnused(alias: string, unanswered = false): Promise<void> {
  const listed = unanswered ? null : await forwardVerb(requireMachine(alias), "list", {})
  const left = listed?.ok ? ((listed.result as { tasks?: unknown[] }).tasks?.length ?? 0) : remoteLinksOn(alias).length
  if (left === 0) await disposeSandboxMachine(alias).catch(() => undefined)
}
