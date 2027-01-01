import { existsSync } from "node:fs"
import { resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { keepAgentsSetUp } from "@sma1lboy/rove-core/engine/routing/agent-setup.ts"
import { detectEngineStatus, findProgram } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { engineDisplayName, engineInstallWay } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { BridgeError } from "../../transport/protocol.ts"
import { text } from "../args.ts"
import type { OpTable } from "../types.ts"
import { type Install, createInstallJobs, runInstaller } from "./install-job.ts"

export interface EngineInstallDeps {
  readonly run: (command: string, onLine: (line: string) => void) => Promise<void>
  readonly found: (id: string) => Promise<boolean>
  readonly hasNpm: () => Promise<boolean>
  readonly hasShell: () => boolean
  readonly setUp: () => Promise<unknown>
}

const realDeps: EngineInstallDeps = {
  run: runInstaller,
  found: async (id) => {
    resetAvailableVendorsCache()
    return (await detectEngineStatus(id)).binary.found
  },
  hasNpm: async () => (await findProgram("npm")) !== null,
  hasShell: () => process.platform !== "win32" || existsSync(resolveSessionShell()),
  setUp: () => keepAgentsSetUp({ refresh: false }),
}

export function createEngineInstallOps(deps: EngineInstallDeps): OpTable {
  const jobs = createInstallJobs()
  const plan = async (id: string): Promise<Install | null> => {
    if (await deps.found(id)) return null
    const name = engineDisplayName(id)
    const way = engineInstallWay(id)
    if (!way) throw new BridgeError("NO_INSTALLER", `Rove knows no installer for ${name} on this computer`)
    if (!deps.hasShell())
      throw new BridgeError("NEEDS_GIT", `${name} needs Git for Windows, which is not on this computer`)
    if (way.needsNpm && !(await deps.hasNpm()))
      throw new BridgeError("NEEDS_NODE", `${name} needs Node.js, which is not on this computer`)
    return {
      name,
      command: way.command,
      run: (onLine) => deps.run(way.command, onLine),
      async found() {
        if (!(await deps.found(id))) return false
        await deps.setUp().catch(() => {})
        return true
      },
    }
  }
  return {
    "engine.install": {
      kind: "write",
      destructive: false,
      wraps:
        "the engine vendor's own installer (engineInstallWay) in a login shell without a terminal, once per engine at a time; done only when Rove finds the program",
      async run(args, ctx) {
        const id = text(args, "id", 64)
        return jobs.join(id, () => plan(id), ctx.progress)
      },
    },
  }
}

export const engineInstallOps: OpTable = createEngineInstallOps(realDeps)
