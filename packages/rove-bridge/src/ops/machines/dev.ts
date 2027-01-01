import { unlinkSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { replaceStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-restart.ts"
import { BridgeError } from "../../transport/protocol.ts"
import type { OpTable } from "../types.ts"
import { restartFailed } from "./update.ts"

interface DevDeps {
  readonly resetState: () => void
  readonly restartDaemon: () => Promise<void>
}

const realDeps: DevDeps = {
  restartDaemon: async () => {
    await restartDaemon()
  },
  resetState: () => {
    replaceStateFile({})
    try {
      unlinkSync(join(roveStateDir(), "tasks.json"))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new BridgeError("RESET_FAILED", `could not remove tasks.json: ${(err as Error).message}`)
      }
    }
  },
}

export function createDevOps(deps: DevDeps): OpTable {
  return {
    "dev.reset": {
      kind: "write",
      destructive: true,
      wraps:
        "Settings → Dev reset: replaceStateFile({}), remove tasks.json, then restartDaemon so its in-memory tasks go too (worktrees and engine history stay)",
      async run() {
        deps.resetState()
        await deps.restartDaemon().catch(restartFailed)
        return {}
      },
    },
    "daemon.restart": {
      kind: "write",
      destructive: true,
      wraps:
        "Settings → Dev restart: restartDaemon, which stops the daemon and starts this build's under the spawn lock (PTY host and engine sessions keep running)",
      async run() {
        await deps.restartDaemon().catch(restartFailed)
        return {}
      },
    },
  }
}

export const devOps: OpTable = createDevOps(realDeps)
