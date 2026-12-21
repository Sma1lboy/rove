import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"

export async function openLocalOrchestrator(): Promise<Orchestrator> {
  const { TaskIndexStore } = await import("@sma1lboy/rove-core/orchestrator/index/store.ts")
  const { GitWorktreeManager } = await import("@sma1lboy/rove-core/orchestrator/worktree/manager.ts")
  const { Orchestrator } = await import("@sma1lboy/rove-core/orchestrator/core.ts")
  const store = new TaskIndexStore()
  await store.load()
  return new Orchestrator({ store, worktrees: new GitWorktreeManager() })
}

export async function withDaemonOrLocal<T>(bridge: {
  daemon: (client: RoveDaemonClient) => Promise<T>
  local: (orch: Orchestrator) => Promise<T>
}): Promise<T> {
  const client = await connectIfRunning()
  if (client) {
    try {
      return await bridge.daemon(client)
    } finally {
      client.close()
    }
  }
  const orch = await openLocalOrchestrator()
  return bridge.local(orch)
}
