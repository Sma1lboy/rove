import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { readdir, rename, rm, stat } from "node:fs/promises"
import { basename, delimiter, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { logDaemonInfo } from "../daemon/infra/crash-log.ts"
import {
  defaultPtyFreezeDir,
  defaultPtyHostLogPath,
  defaultPtyHostPidPath,
  defaultPtyHostSocketPath,
} from "../daemon/infra/paths.ts"
import { processOfRecord } from "../daemon/infra/process-record.ts"
import { isUnderKey } from "../daemon/pty/pty-alias.ts"
import { FREEZE_TTL_MS } from "../daemon/pty/pty-freeze-store.ts"
import type { PtySessionInfo } from "../daemon/pty/pty-observability.ts"
import { isProcessAlive, stopDaemonProcess } from "../daemon/runtime/lifecycle.ts"
import { readPidFile } from "../daemon/runtime/socket-guard.ts"
import {
  type DaemonSocketState,
  newestStart,
  probeDaemonSocket,
  resolveRoveSpawn,
  testDaemonResponds,
} from "./daemon-process.ts"
import { spawnDetachedDaemon } from "./detached-spawn.ts"
import { settledList } from "./emptied-host.ts"
import { RoveDaemonClient } from "./index.ts"
import { windowsPowershellPath } from "./win-detached-launch.ts"

const PTY_HOST_START_ARGS = ["pty-host"] as const

const PTY_HOST_NODE_BUNDLE = "pty-host-node.mjs"
const PTY_HOST_NODE_DEV_CACHE = "../../.cache/pty-host-node.mjs"
const PTY_HOST_NODE_ENTRY = "../daemon/pty/pty-host-node-entry.ts"

export interface NodePtyHostResolution {
  readonly platform?: NodeJS.Platform
  readonly moduleDir?: string
  readonly exists?: (path: string) => boolean
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly bundle?: (entry: string, outFile: string) => Promise<{ success: boolean; logs: readonly unknown[] }>
}

export function resolveNodeBinary(
  env: Readonly<Record<string, string | undefined>> = process.env,
  exists: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter((dir) => dir.length > 0)
  const suffixes =
    platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter((ext) => ext.length > 0) : [""]
  for (const dir of dirs) {
    for (const suffix of suffixes) {
      const candidate = join(dir, `node${suffix}`)
      if (exists(candidate)) return candidate
    }
  }
  return null
}

export interface BundleIo {
  build: (config: {
    entrypoints: string[]
    outdir: string
    target: string
    format: string
    naming: string
    external: string[]
  }) => Promise<{ success: boolean; logs: readonly unknown[] }>
  rename: (from: string, to: string) => Promise<void>
  discard: (path: string) => Promise<void>
}

export async function bundleWithBun(entry: string, outFile: string, io?: BundleIo) {
  const {
    build,
    rename: move,
    discard,
  } = io ?? {
    build: (config: Parameters<BundleIo["build"]>[0]) => Bun.build(config as Parameters<typeof Bun.build>[0]),
    rename,
    discard: (path: string) => rm(path, { force: true }),
  }
  const staging = `${outFile}.${process.pid}.tmp`
  const built = await build({
    entrypoints: [entry],
    outdir: dirname(staging),
    target: "node",
    format: "esm",
    naming: basename(staging),
    external: ["node-pty"],
  })
  if (!built.success) {
    await discard(staging).catch(() => {})
    return built
  }
  await move(staging, outFile)
  return built
}

export async function resolveNodePtyHostSpawn(deps: NodePtyHostResolution = {}): Promise<string[] | null> {
  const platform = deps.platform ?? process.platform
  if (platform !== "win32") return null
  const here = deps.moduleDir ?? dirname(fileURLToPath(import.meta.url))
  const exists = deps.exists ?? existsSync
  const bundle = deps.bundle ?? bundleWithBun

  const node = resolveNodeBinary(deps.env ?? process.env, exists, platform)
  if (!node) {
    throw new Error(
      "Rove: the Windows PTY host runs under node, but no node was found on PATH. " +
        "Install Node.js (https://nodejs.org) and restart Rove — engine and terminal sessions cannot start without it.",
    )
  }

  const packaged = resolve(here, PTY_HOST_NODE_BUNDLE)
  if (exists(packaged)) return [node, packaged]

  const entry = resolve(here, PTY_HOST_NODE_ENTRY)
  if (!exists(entry)) {
    throw new Error(`Rove: no Windows PTY host found (looked for ${packaged} and ${entry})`)
  }
  const cache = resolve(here, PTY_HOST_NODE_DEV_CACHE)
  const built = await bundle(entry, cache)
  if (!built.success) {
    throw new Error(`Rove: could not build the Windows PTY host — ${built.logs.map(String).join("; ")}`)
  }
  return [node, cache]
}

const BUSY_PTY_HOST_GRACE_MS = 15_000
const SPAWNED_PTY_HOST_BOOT_WAIT_MS = 20_000

const CHILD_PROBE_TIMEOUT_MS = 5_000

export interface ChildProbeDeps {
  readonly platform?: NodeJS.Platform
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly timeoutMs?: number
  readonly exists?: (path: string) => boolean
  readonly run?: (command: readonly string[], timeoutMs: number) => Promise<string>
}

export function childProbeCommand(deps: ChildProbeDeps = {}): readonly string[] {
  const env = deps.env ?? process.env
  if ((deps.platform ?? process.platform) !== "win32") return ["ps", "-A", "-o", "ppid="]
  return [
    windowsPowershellPath(env, deps.exists ?? existsSync),
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " +
      "Get-CimInstance -ClassName Win32_Process -Property ParentProcessId | " +
      "Select-Object -ExpandProperty ParentProcessId",
  ]
}

export function runChildProbe(command: readonly string[], timeoutMs: number): Promise<string> {
  return new Promise((done, fail) => {
    const proc = spawn(command[0] ?? "", command.slice(1), { stdio: ["ignore", "pipe", "ignore"] })
    let out = ""
    const finish = (err: Error | null): void => {
      clearTimeout(timer)
      try {
        proc.kill()
      } catch {}
      if (err) fail(err)
      else done(out)
    }
    const timer = setTimeout(() => finish(new Error(`did not answer within ${timeoutMs}ms`)), timeoutMs)
    proc.stdout?.on("data", (chunk) => {
      out += String(chunk)
    })
    proc.on("error", (err) => finish(err))
    proc.on("close", (code, signal) =>
      finish(code === 0 && signal === null ? null : new Error(`exited with ${signal ?? `code ${code}`}`)),
    )
  })
}

export async function liveChildCount(pid: number, deps: ChildProbeDeps = {}): Promise<number | null> {
  const timeoutMs = deps.timeoutMs ?? CHILD_PROBE_TIMEOUT_MS
  const command = childProbeCommand(deps)
  const run = deps.run ?? runChildProbe
  let text: string
  try {
    text = await run(command, timeoutMs)
  } catch {
    return null
  }
  const rows = text
    .split("\n")
    .map((row) => row.trim())
    .filter((row) => row.length > 0)
  if (rows.length === 0 || rows.some((row) => !/^\d+$/.test(row))) return null
  return rows.filter((row) => Number(row) === pid).length
}

export async function ensurePtyHostReachable(): Promise<string> {
  const socketPath = defaultPtyHostSocketPath()
  const firstProbe = await probeDaemonSocket(socketPath)
  if (firstProbe === "alive") return socketPath

  const recordedPid = await readPidFile(defaultPtyHostPidPath())
  const hostPid =
    recordedPid !== null &&
    recordedPid !== process.pid &&
    isProcessAlive(recordedPid) &&
    processOfRecord(recordedPid, defaultPtyHostPidPath()) !== "other"
      ? recordedPid
      : null
  if (hostPid !== null || firstProbe === "wedged") {
    const deadline = Date.now() + BUSY_PTY_HOST_GRACE_MS
    let state: DaemonSocketState = firstProbe
    while (Date.now() < deadline) {
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 250))
      state = await probeDaemonSocket(socketPath)
      if (state === "alive") return socketPath
      if (hostPid === null ? state === "absent" : !isProcessAlive(hostPid)) break
    }
    if (hostPid === null && state === "wedged") {
      throw new Error(
        `rove: the pty host at ${socketPath} accepts connections but is not answering, and no live pid is recorded for it, so Rove cannot tell whether it still holds live sessions — refusing to restart it, which would kill every engine running in them. Inspect it with \`rove api pty-list\`, run \`rove reset\` to end every session and start fresh, or stop its process yourself once you have accepted losing those sessions.`,
      )
    }
    if (hostPid !== null && isProcessAlive(hostPid)) {
      const sessions = await liveChildCount(hostPid)
      if (sessions === null) {
        throw new Error(
          `rove: the pty host (pid ${hostPid}) is not answering and Rove could not read this machine's process table, so it cannot tell whether the host still holds live sessions — refusing to restart it, which would kill every engine running in them. Inspect it with \`rove api pty-list\`, or kill ${hostPid} yourself once you have accepted losing those sessions.`,
        )
      }
      if (sessions > 0) {
        throw new Error(
          `rove: the pty host (pid ${hostPid}) is not answering but still holds ${sessions} live session(s) — refusing to restart it, which would kill every engine running in them. Inspect it with \`rove api pty-list\`, or kill ${hostPid} yourself once you have accepted losing those sessions.`,
        )
      }
    }
  }

  const stopped = await stopDaemonProcess(socketPath, defaultPtyHostPidPath()).catch(() => undefined)
  if (stopped?.method === "refused") {
    throw new Error(
      `rove: the pty host at ${socketPath} still holds live sessions and declined to stop — not replacing it, which would kill every engine running in them. Inspect it with \`rove api pty-list\`, or run \`rove reset\` to end them and start fresh.`,
    )
  }

  const [command, ...args] = (await resolveNodePtyHostSpawn()) ?? newestStart(resolveRoveSpawn, PTY_HOST_START_ARGS)
  spawnDetachedDaemon(command ?? "", args, process.env, defaultPtyHostLogPath())

  const deadline = Date.now() + SPAWNED_PTY_HOST_BOOT_WAIT_MS
  while (Date.now() < deadline) {
    if (await testDaemonResponds(socketPath)) return socketPath
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 50))
  }
  throw new Error(
    `rove: pty host did not start (or stayed wedged) at ${socketPath}; check ${defaultPtyHostLogPath()} or run \`rove doctor\``,
  )
}

export async function sweepPtyHostSessions(
  liveTaskIds: () => readonly string[] | null,
  homeDir?: string,
  aliasedKeys: () => readonly string[] = () => [],
): Promise<void> {
  const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
  try {
    await client.connect()
    const { sessions } = await client.request<{ sessions: PtySessionInfo[] }>("pty.list")
    let current: { tasks: Set<string>; aliased: readonly string[] } | undefined
    for (const session of sessions) {
      if (!current) {
        const ids = liveTaskIds()
        if (ids === null) return
        current = { tasks: new Set(ids), aliased: aliasedKeys() }
      }
      if (current.tasks.has(session.key.split("::")[0] ?? session.key)) continue
      if (current.aliased.some((base) => isUnderKey(session.key, base))) continue
      if (!session.generation) {
        logDaemonInfo(
          "pty-sweep",
          `skipped ${session.key}: host has no session generation; restart it when sessions can be interrupted`,
        )
        continue
      }
      await client.request("pty.kill", { key: session.key, expectedGeneration: session.generation })
      current = undefined
    }
  } catch {
  } finally {
    client.close()
  }
}

export async function listPtyHostSessions(homeDir?: string): Promise<PtySessionInfo[] | null> {
  const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
  try {
    await client.connect()
    const { sessions, emptyIsFinal } = await client.request<{ sessions?: PtySessionInfo[]; emptyIsFinal?: boolean }>(
      "pty.list",
    )
    return Array.isArray(sessions) && settledList(homeDir, { sessions, emptyIsFinal }) ? sessions : null
  } catch (err) {
    if (err instanceof Error && "code" in err && (err.code === "ENOENT" || err.code === "ECONNREFUSED")) {
      const pid = await readPidFile(defaultPtyHostPidPath(homeDir))
      return pid !== null && isProcessAlive(pid) ? null : []
    }
    return null
  } finally {
    client.close()
  }
}

export async function hasFrozenPtySessions(homeDir?: string): Promise<boolean> {
  const dir = defaultPtyFreezeDir(homeDir)
  try {
    for (const name of await readdir(dir)) {
      if (!name.endsWith(".json")) continue
      const mtimeMs = await stat(join(dir, name))
        .then((st) => st.mtimeMs)
        .catch(() => 0)
      if (Date.now() - mtimeMs <= FREEZE_TTL_MS) return true
    }
  } catch {}
  return false
}

export async function ptyHostHasLiveSessions(homeDir?: string): Promise<boolean | null> {
  const sessions = await listPtyHostSessions(homeDir)
  if (!sessions || sessions.some((s) => typeof s.alive !== "boolean")) return null
  return sessions.some((s) => s.alive)
}
