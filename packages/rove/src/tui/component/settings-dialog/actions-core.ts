import { unlinkSync } from "node:fs"
import { join } from "node:path"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"

export function hasRestartableDaemon(orchestrator: RoveOrchestrator | undefined): orchestrator is RemoteOrchestrator {
  return orchestrator instanceof RemoteOrchestrator
}

export function removeTasksFileForReset(): void {
  try {
    unlinkSync(join(roveStateDir(), "tasks.json"))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("Rove: failed to delete tasks.json during reset:", err)
    }
  }
}
