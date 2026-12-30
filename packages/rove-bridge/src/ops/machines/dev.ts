import { unlinkSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { replaceStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-restart.ts"
import { BridgeError } from "../../transport/protocol.ts"
import type { OpTable } from "../types.ts"
import { restartFailed } from "./update.ts"

interface DevDeps {
  readonly installHooks: () => Promise<void>
  readonly uninstallHooks: () => Promise<void>
  readonly resetState: () => void
  readonly restartDaemon: () => Promise<void>
}

const realDeps: DevDeps = {
  restartDaemon: async () => {
    await restartDaemon()
  },
  installHooks: async () => {
    const { ensureGlobalRoveHooks } = await import("@sma1lboy/rove-api/cli/hook-cmd.ts")
    await ensureGlobalRoveHooks({ quiet: true })
  },
  uninstallHooks: async () => {
    const { activityHookAdapters } = await import("@sma1lboy/rove-core/engine/hooks/hook-adapter.ts")
    await Promise.all(
      activityHookAdapters().map(async (adapter) => {
        try {
          await adapter.removeActivityHooks(adapter.globalSettingsPath())
        } catch {}
      }),
    )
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
    "engines.hooks.install": {
      kind: "write",
      destructive: true,
      wraps: "Settings → Engines install row: ensureGlobalRoveHooks into every engine's own config",
      async run() {
        await deps.installHooks()
        return {}
      },
    },
    "engines.hooks.uninstall": {
      kind: "write",
      destructive: true,
      wraps: "Settings → Engines uninstall row: removeActivityHooks for every hook adapter",
      async run() {
        await deps.uninstallHooks()
        return {}
      },
    },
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
