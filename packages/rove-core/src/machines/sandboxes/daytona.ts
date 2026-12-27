import { setTimeout as sleep } from "node:timers/promises"
import { quoteShellArg } from "../../lib/pure/shell-command.ts"
import { runPiped, runTty } from "./daytona-exec.ts"
import {
  DAYTONA_TOOLBOX,
  DaytonaApiError,
  type DaytonaSandbox,
  SANDBOX_TMP_SETUP,
  errorText,
  daytonaRequest as request,
  toolbox,
} from "./daytona-http.ts"
import type { CreatedSandbox, SandboxDriver, SandboxRunResult, SandboxSession, SandboxSize } from "./types.ts"

const AUTO_STOP_MINUTES = 60
const KEEP_STOPPED_MINUTES = 24 * 60
const START_TIMEOUT_MS = 5 * 60_000
const STOP_TIMEOUT_MS = 60_000
const SNAPSHOTS: Readonly<Record<SandboxSize, string>> = {
  small: "daytona-small",
  medium: "daytona-medium",
  large: "daytona-large",
}

function asSandbox(raw: unknown): DaytonaSandbox {
  const row = raw as Partial<DaytonaSandbox> | null
  if (!row || typeof row.id !== "string") throw new Error("Daytona returned an unexpected sandbox record")
  return row as DaytonaSandbox
}

async function getSandbox(apiKey: string, id: string): Promise<DaytonaSandbox> {
  return asSandbox(await request(apiKey, `/sandbox/${encodeURIComponent(id)}`))
}

async function waitStarted(
  apiKey: string,
  id: string,
  opts: { readonly onProgress?: (line: string) => void; readonly timeoutMs?: number } = {},
): Promise<DaytonaSandbox> {
  const deadline = Date.now() + (opts.timeoutMs ?? START_TIMEOUT_MS)
  let noted = false
  for (;;) {
    const box = await getSandbox(apiKey, id)
    const state = box.state ?? "unknown"
    if (state === "started") return box
    if (state === "error" || state === "build_failed") {
      throw new Error(`Daytona sandbox ${id} failed to start: ${box.errorReason ?? state}`)
    }
    if (state === "destroyed" || state === "destroying") {
      throw new Error(`Daytona sandbox ${id} was destroyed before it finished starting`)
    }
    if (Date.now() >= deadline) throw new Error(`Daytona sandbox ${id} did not start in time (state: ${state})`)
    if (!noted) {
      noted = true
      opts.onProgress?.("waiting for the Daytona sandbox to start")
    }
    await sleep(1000)
  }
}

async function waitStopped(apiKey: string, id: string): Promise<void> {
  const deadline = Date.now() + STOP_TIMEOUT_MS
  while (Date.now() < deadline && (await getSandbox(apiKey, id)).state === "stopping") await sleep(1000)
}

async function ensureStarted(apiKey: string, id: string, wake: boolean): Promise<DaytonaSandbox> {
  const box = await getSandbox(apiKey, id)
  if (box.state === "started") return box
  const state = box.state ?? "unknown"
  if (["stopping", "stopped", "paused", "archived"].includes(state)) {
    if (!wake) {
      throw new Error(
        `Daytona sandbox ${id} is stopped because nothing worked in it for an hour. Its files are kept for a day after that. To start it again, send its session a message or run a command in it with \`rove machine exec\``,
      )
    }
    if (state === "stopping") await waitStopped(apiKey, id)
    try {
      await request(apiKey, `/sandbox/${encodeURIComponent(id)}/start`, { method: "POST" })
    } catch (err) {
      throw new Error(`could not start Daytona sandbox ${id}: ${errorText(err)}`)
    }
    return waitStarted(apiKey, id)
  }
  if (state === "error" || state === "build_failed") {
    throw new Error(`Daytona sandbox ${id} is in an error state: ${box.errorReason ?? state}`)
  }
  if (state === "destroyed" || state === "destroying") throw new Error(`Daytona sandbox ${id} is gone`)
  return waitStarted(apiKey, id)
}

function toolboxBase(box: DaytonaSandbox): string {
  const root = (box.toolboxProxyUrl || DAYTONA_TOOLBOX).replace(/\/+$/, "")
  return `${root}/${encodeURIComponent(box.id)}`
}

function affinityOf(cpu: number | undefined): string {
  const cores = typeof cpu === "number" && cpu > 0 ? cpu : 1
  return cores <= 1 ? "0" : `0-${cores - 1}`
}

function withAffinity(command: string, affinity: string): string {
  return `taskset -c ${quoteShellArg(affinity)} sh -c ${quoteShellArg(command)}`
}

function makeSession(apiKey: string, box: DaytonaSandbox, resume = true): SandboxSession {
  const base = toolboxBase(box)
  const affinity = affinityOf(box.cpu)
  return {
    async run(command: string, opts): Promise<SandboxRunResult> {
      const timeout = opts?.timeoutMs === undefined ? 0 : Math.max(1, Math.ceil(opts.timeoutMs / 1000))
      const result = await toolbox<{ exitCode?: number; code?: number; result?: string }>(
        apiKey,
        `${base}/process/execute`,
        {
          method: "POST",
          body: JSON.stringify({ command: `${SANDBOX_TMP_SETUP}${withAffinity(command, affinity)}`, timeout }),
          timeoutMs: timeout > 0 ? timeout * 1000 + 30_000 : 0,
        },
      )
      return { exitCode: result.exitCode ?? result.code ?? 0, output: result.result ?? "" }
    },
    piped: (command) => runPiped(apiKey, base, affinity, command, { resume }),
    tty: (command) => runTty(apiKey, base, affinity, command),
  }
}

async function createBox(
  apiKey: string,
  opts: { readonly githubToken?: string; readonly size?: SandboxSize },
): Promise<DaytonaSandbox> {
  const body = {
    snapshot: SNAPSHOTS[opts.size ?? "medium"],
    labels: { createdBy: "rove" },
    autoStopInterval: AUTO_STOP_MINUTES,
    autoDeleteInterval: KEEP_STOPPED_MINUTES,
    ...(opts.githubToken ? { env: { GH_TOKEN: opts.githubToken } } : {}),
  }
  try {
    return asSandbox(
      await request(apiKey, "/sandbox", { method: "POST", body: JSON.stringify(body), timeoutMs: 120_000 }),
    )
  } catch (err) {
    if (err instanceof DaytonaApiError) {
      if (/limit|exceed|quota|capacity|no room/i.test(err.message)) {
        throw new Error(`Daytona has no room for another sandbox (quota limit): ${err.message}`)
      }
      throw new Error(`Daytona could not open a sandbox (${err.message})`)
    }
    const why = errorText(err)
    throw new Error(`${why.charAt(0).toUpperCase()}${why.slice(1)}`)
  }
}

async function listRunning(apiKey: string): Promise<Set<string>> {
  const ids = new Set<string>()
  let cursor: string | undefined
  for (;;) {
    const query = new URLSearchParams({ limit: "200", ...(cursor ? { cursor } : {}) })
    const page = (await request(apiKey, `/sandbox?${query.toString()}`)) as {
      items?: readonly DaytonaSandbox[]
      nextCursor?: string | null
    }
    for (const item of page.items ?? []) {
      if (!item?.id) continue
      if (item.id.startsWith("DESTROYED_")) continue
      if (item.state === "destroyed" || item.state === "destroying") continue
      if (item.desiredState === "destroyed") continue
      ids.add(item.id)
    }
    if (!page.nextCursor) return ids
    cursor = page.nextCursor
  }
}

export const daytonaDriver: SandboxDriver = {
  id: "daytona",
  label: "Daytona",
  keyEnv: "DAYTONA_API_KEY",
  aliasPrefix: "daytona",
  keyHint: "get a key at https://app.daytona.io/dashboard/keys",
  async verifyKey(apiKey: string): Promise<void> {
    try {
      await request(apiKey, "/sandbox?limit=1", { timeoutMs: 20_000 })
    } catch (err) {
      if (err instanceof DaytonaApiError) {
        if (err.status === 401 || err.status === 403) {
          throw new Error(`Daytona did not accept this key (${err.message})`)
        }
        throw new Error(`Daytona could not check this key (${err.message})`)
      }
      const why = errorText(err)
      throw new Error(
        `${why.charAt(0).toUpperCase()}${why.slice(1)}. Check this computer's internet connection, then try again`,
      )
    }
  },
  async create(apiKey, opts): Promise<CreatedSandbox> {
    const created = await createBox(apiKey, opts)
    let box = created
    if (created.state !== "started") {
      opts.onProgress?.("waiting for the Daytona sandbox to start")
      try {
        box = await waitStarted(apiKey, created.id, opts)
      } catch (err) {
        await daytonaDriver.kill(apiKey, created.id).catch(() => undefined)
        throw err
      }
    }
    return {
      id: box.id,
      session: makeSession(apiKey, box),
      close: async () => {
        await daytonaDriver.kill(apiKey, box.id)
      },
    }
  },
  async connect(apiKey: string, id: string, opts = {}): Promise<SandboxSession> {
    let box: DaytonaSandbox
    try {
      box = await ensureStarted(apiKey, id, opts.wake !== false)
    } catch (err) {
      if (err instanceof DaytonaApiError && (err.status === 404 || err.status === 410)) {
        throw new Error(`Daytona sandbox ${id} is gone (closed or deleted)`)
      }
      throw err
    }
    return makeSession(apiKey, box, opts.wake !== false)
  },
  idle: {
    async renew(apiKey: string, id: string): Promise<void> {
      await request(apiKey, `/sandbox/${encodeURIComponent(id)}/last-activity`, { method: "POST" })
    },
    async stop(apiKey: string, id: string): Promise<void> {
      const { autoDeleteInterval } = await getSandbox(apiKey, id)
      if (autoDeleteInterval !== KEEP_STOPPED_MINUTES) {
        await request(apiKey, `/sandbox/${encodeURIComponent(id)}/autodelete/${KEEP_STOPPED_MINUTES}`, {
          method: "POST",
        })
      }
      await request(apiKey, `/sandbox/${encodeURIComponent(id)}/stop`, { method: "POST" })
    },
    async keptUntil(apiKey: string, id: string): Promise<string | null> {
      const box = await getSandbox(apiKey, id)
      if (box.state !== "stopped") return null
      const until = Date.parse(box.updatedAt ?? "") + (box.autoDeleteInterval ?? 0) * 60_000
      return Number.isNaN(until) ? null : new Date(until).toISOString()
    },
  },
  running: listRunning,
  async kill(apiKey: string, id: string): Promise<void> {
    try {
      await request(apiKey, `/sandbox/${encodeURIComponent(id)}`, { method: "DELETE", timeoutMs: 60_000 })
    } catch (err) {
      if (err instanceof DaytonaApiError && (err.status === 404 || err.status === 410)) return
      if (err instanceof DaytonaApiError) throw new Error(`Daytona refused to close the sandbox (${err.message})`)
      throw err
    }
  },
  setupCommand({ githubToken }: { readonly githubToken?: string }): string {
    const install = "npm install -g @sma1lboy/rove@next"
    if (!githubToken) return install
    const helper = quoteShellArg('!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f')
    return `${install} && git config --global credential.https://github.com.helper ${helper}`
  },
}
