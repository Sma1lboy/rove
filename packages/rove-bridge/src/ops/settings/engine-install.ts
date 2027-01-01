import { spawn } from "node:child_process"
import { homedir } from "node:os"
import { stripVTControlCharacters } from "node:util"
import { resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { keepAgentsSetUp } from "@sma1lboy/rove-core/engine/routing/agent-setup.ts"
import { detectEngineStatus, findProgram } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { engineDisplayName, engineInstallWay } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { BridgeError } from "../../transport/protocol.ts"
import { text } from "../args.ts"
import type { OpTable } from "../types.ts"

const LIMIT_MS = 15 * 60_000
const KEPT_LINES = 3
const LINE_MAX = 300

export interface EngineInstallDeps {
  readonly run: (command: string, onLine: (line: string) => void) => Promise<void>
  readonly found: (id: string) => Promise<boolean>
  readonly hasNpm: () => Promise<boolean>
  readonly setUp: () => Promise<unknown>
}

export function runInstaller(command: string, onLine: (line: string) => void): Promise<void> {
  const windows = process.platform === "win32"
  return new Promise((resolve) => {
    const child = spawn(resolveSessionShell(), ["-ilc", command], {
      cwd: homedir(),
      detached: !windows,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    })
    const stop = () => {
      try {
        if (windows || !child.pid) child.kill("SIGKILL")
        else process.kill(-child.pid, "SIGKILL")
      } catch {}
    }
    const timer = setTimeout(stop, LIMIT_MS)
    const read = (chunk: string) => {
      for (const raw of stripVTControlCharacters(chunk).split(/[\r\n]+/)) {
        const line = raw.trim().slice(0, LINE_MAX)
        if (/\p{L}/u.test(line)) onLine(line)
      }
    }
    child.stdout.setEncoding("utf8").on("data", read)
    child.stderr.setEncoding("utf8").on("data", read)
    child.once("error", (err) => onLine(err.message))
    child.once("close", () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

const realDeps: EngineInstallDeps = {
  run: runInstaller,
  found: async (id) => {
    resetAvailableVendorsCache()
    return (await detectEngineStatus(id)).binary.found
  },
  hasNpm: async () => (await findProgram("npm")) !== null,
  setUp: () => keepAgentsSetUp({ refresh: false }),
}

interface Job {
  readonly done: Promise<{ installed: true }>
  readonly watching: Set<(line: string) => void>
}

export function createEngineInstallOps(deps: EngineInstallDeps): OpTable {
  const jobs = new Map<string, Job>()
  const install = async (id: string, watching: Job["watching"]): Promise<{ installed: true }> => {
    if (await deps.found(id)) return { installed: true }
    const name = engineDisplayName(id)
    const way = engineInstallWay(id)
    if (!way) throw new BridgeError("NO_INSTALLER", `Rove knows no installer for ${name} on this computer`)
    if (way.needsNpm && !(await deps.hasNpm()))
      throw new BridgeError("NEEDS_NODE", `${name} needs Node.js, which is not on this computer`)
    const said: string[] = []
    await deps.run(way.command, (line) => {
      said.push(line)
      if (said.length > KEPT_LINES) said.shift()
      for (const tell of watching) tell(line)
    })
    if (await deps.found(id)) {
      await deps.setUp().catch(() => {})
      return { installed: true }
    }
    throw new BridgeError("INSTALL_FAILED", said.join("\n") || `the installer of ${name} printed nothing`, {
      command: way.command,
    })
  }
  return {
    "engine.install": {
      kind: "write",
      destructive: false,
      wraps:
        "the engine vendor's own installer (engineInstallWay) in a login shell without a terminal, once per engine at a time; done only when Rove finds the program",
      async run(args, ctx) {
        const id = text(args, "id", 64)
        let job = jobs.get(id)
        if (!job) {
          const watching: Job["watching"] = new Set()
          job = { watching, done: install(id, watching).finally(() => jobs.delete(id)) }
          jobs.set(id, job)
        }
        const tell = ctx.progress
        if (tell) job.watching.add(tell)
        try {
          return await job.done
        } finally {
          if (tell) job.watching.delete(tell)
        }
      },
    },
  }
}

export const engineInstallOps: OpTable = createEngineInstallOps(realDeps)
