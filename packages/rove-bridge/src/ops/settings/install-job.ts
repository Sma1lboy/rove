import { spawn } from "node:child_process"
import { homedir } from "node:os"
import { stripVTControlCharacters } from "node:util"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { BridgeError } from "../../transport/protocol.ts"

const LIMIT_MS = 15 * 60_000
const KEPT_LINES = 3
const LINE_MAX = 300

type Tell = (line: string) => void

export function installerEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.toLowerCase() !== "psmodulepath"))
}

export function runInstaller(command: string, onLine: Tell): Promise<void> {
  const windows = process.platform === "win32"
  return new Promise((resolve) => {
    const child = spawn(resolveSessionShell(), ["-ilc", command], {
      cwd: homedir(),
      env: installerEnv(),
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

export interface Install {
  readonly name: string
  readonly command: string
  readonly run: (onLine: Tell) => Promise<void>
  readonly found: () => boolean | Promise<boolean>
}

interface Job {
  readonly done: Promise<{ installed: true }>
  readonly watching: Set<Tell>
  readonly said: string[]
}

export interface InstallJobs {
  readonly running: (id: string) => boolean
  readonly join: (id: string, plan: () => Promise<Install | null>, tell?: Tell) => Promise<{ installed: true }>
}

export function createInstallJobs(): InstallJobs {
  const jobs = new Map<string, Job>()
  const work = async (plan: () => Promise<Install | null>, { watching, said }: Omit<Job, "done">) => {
    const install = await plan()
    if (!install) return { installed: true as const }
    const hear = (line: string) => {
      said.push(line)
      if (said.length > KEPT_LINES) said.shift()
      for (const tell of watching) tell(line)
    }
    await install.run(hear).catch((err: unknown) => hear(err instanceof Error ? err.message : String(err)))
    if (await install.found()) return { installed: true as const }
    throw new BridgeError("INSTALL_FAILED", said.join("\n") || `the installer of ${install.name} printed nothing`, {
      command: install.command,
    })
  }
  return {
    running: (id) => jobs.has(id),
    async join(id, plan, tell) {
      let job = jobs.get(id)
      if (!job) {
        const heard = { watching: new Set<Tell>(), said: [] }
        job = { ...heard, done: work(plan, heard).finally(() => jobs.delete(id)) }
        jobs.set(id, job)
      }
      if (tell) {
        for (const line of job.said) tell(line)
        job.watching.add(tell)
      }
      try {
        return await job.done
      } finally {
        if (tell) job.watching.delete(tell)
      }
    },
  }
}
