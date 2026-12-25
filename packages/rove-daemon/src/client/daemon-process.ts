import { execFile } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_PRODUCT_NAME } from "../compat-env.ts"
import { DAEMON_PROTOCOL_VERSION } from "../daemon/contracts/protocol.ts"
import { defaultDaemonLogPath, defaultDaemonPidPath, defaultDaemonSocketPath } from "../daemon/infra/paths.ts"
import { isProcessAlive, runningDaemonPid, stopDaemonProcess } from "../daemon/runtime/lifecycle.ts"
import { probeUnixSocket } from "../daemon/runtime/socket-guard.ts"
import { spawnDetachedDaemon } from "./detached-spawn.ts"
import { RoveDaemonClient } from "./index.ts"

const DAEMON_START_ARGS = ["daemon", "start"] as const

const DAEMON_HELLO_TIMEOUT_MS = 3000

const BUSY_DAEMON_GRACE_MS = 15_000

const SPAWNED_BOOT_WAIT_MS = 20_000

function insideEngineSession(env: NodeJS.ProcessEnv = process.env): boolean {
  return typeof env.ROVE_TASK_ID === "string" && env.ROVE_TASK_ID !== ""
}

export function autospawnDaemonEnv(
  env: NodeJS.ProcessEnv = process.env,
  reason: DaemonSpawnReason = "autospawn",
): NodeJS.ProcessEnv {
  const {
    ROVE_TASK_ID: _task,
    ROVE_TAB_ID: _tab,
    ROVE_TUI: _tui,
    ROVE_TERMINAL_PTY: _pty,
    ROVE_TASK_ID: _roveTask,
    ROVE_TAB_ID: _roveTab,
    ROVE_TUI: _roveTui,
    ROVE_TERMINAL_PTY: _rovePty,
    ...rest
  } = env
  return {
    ...rest,
    ROVE_DAEMON_AUTOSPAWNED: "1",
    ROVE_DAEMON_SPAWN_REASON: reason,
  }
}

export type DaemonSpawnReason = "autospawn" | "explicit-restart" | "manual"

export function daemonSpawnReason(env: NodeJS.ProcessEnv = process.env): DaemonSpawnReason {
  const raw = env.ROVE_DAEMON_SPAWN_REASON
  if (raw === "explicit-restart" || raw === "autospawn") return raw
  return env.ROVE_DAEMON_AUTOSPAWNED === "1" ? "autospawn" : "manual"
}

const SPAWN_LOCK_STALE_MS = 40_000
const SPAWN_LOCK_WAIT_MS = 30_000

export function tryAcquireSpawnLock(lockPath: string, staleMs: number = SPAWN_LOCK_STALE_MS): boolean {
  const create = (): boolean => {
    mkdirSync(dirname(lockPath), { recursive: true })
    closeSync(openSync(lockPath, "wx"))
    return true
  }
  try {
    return create()
  } catch {
    try {
      if (Date.now() - statSync(lockPath).mtimeMs <= staleMs) return false
      unlinkSync(lockPath)
      return create()
    } catch {
      return false
    }
  }
}

export interface DaemonReachWaits {
  readonly helloMs: number
  readonly busyGraceMs: number
  readonly lockWaitMs: number
}

export async function ensureDaemonReachable(
  resolveSpawn: (subcommand: readonly string[]) => string[] = resolveRoveSpawn,
  spawnReason: DaemonSpawnReason = "autospawn",
  waits: Partial<DaemonReachWaits> = {},
): Promise<string> {
  const {
    helloMs = DAEMON_HELLO_TIMEOUT_MS,
    busyGraceMs = BUSY_DAEMON_GRACE_MS,
    lockWaitMs = SPAWN_LOCK_WAIT_MS,
  } = waits
  const socketPath = defaultDaemonSocketPath()
  let state = await probeDaemonSocket(socketPath, helloMs)
  if (state === "wedged" && insideEngineSession()) {
    const deadline = Date.now() + busyGraceMs
    while (state === "wedged" && Date.now() < deadline) {
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 250))
      state = await probeDaemonSocket(socketPath, helloMs)
    }
    if (state === "wedged") {
      throw new Error(
        `rove: daemon at ${socketPath} is not answering hello (busy or wedged); not restarting it from inside an engine session — retry, or run \`rove daemon restart\` from a regular shell`,
      )
    }
  }
  if (state === "alive") return socketPath

  const lockPath = `${defaultDaemonPidPath()}.spawn-lock`
  if (!tryAcquireSpawnLock(lockPath)) {
    const deadline = Date.now() + lockWaitMs
    while (Date.now() < deadline) {
      state = await probeDaemonSocket(socketPath, helloMs)
      if (state === "alive") return socketPath
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 50))
    }
    const waitedOn = await runningDaemonPid(socketPath, defaultDaemonPidPath())
    if (waitedOn !== null && waitedOn !== process.pid) {
      throw unresponsiveDaemonError(waitedOn, socketPath)
    }
    if (state === "wedged") throw unresponsiveDaemonError(null, socketPath)
    throw new Error(
      `rove: another process is starting the daemon but it never became reachable at ${socketPath}; check ${defaultDaemonLogPath()} or run \`rove doctor\``,
    )
  }
  try {
    state = await probeDaemonSocket(socketPath, helloMs)
    if (state === "alive") return socketPath

    const livePid = await runningDaemonPid(socketPath, defaultDaemonPidPath())
    const stillRunning = () => livePid !== null && livePid !== process.pid && isProcessAlive(livePid)
    const graceDeadline = Date.now() + busyGraceMs
    while ((state === "wedged" || stillRunning()) && Date.now() < graceDeadline) {
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 250))
      state = await probeDaemonSocket(socketPath, helloMs)
      if (state === "alive") return socketPath
    }

    const [command, ...args] = resolveSpawn(DAEMON_START_ARGS)

    if (stillRunning()) throw unresponsiveDaemonError(livePid, socketPath)
    if (state === "wedged") throw unresponsiveDaemonError(null, socketPath)
    await stopBeforeSpawn(socketPath, defaultDaemonPidPath(), "stop")
    spawnDetachedDaemon(command, args, autospawnDaemonEnv(process.env, spawnReason), defaultDaemonLogPath())

    const deadline = Date.now() + SPAWNED_BOOT_WAIT_MS
    while (Date.now() < deadline) {
      if (await testDaemonResponds(socketPath, helloMs)) return socketPath
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 50))
    }
    throw new Error(
      `rove: daemon did not start (or stayed wedged) at ${socketPath}; check ${defaultDaemonLogPath()} or run \`rove doctor\``,
    )
  } finally {
    try {
      unlinkSync(lockPath)
    } catch {}
  }
}

export function systemdUnitOf(cgroup: string): readonly string[] | null {
  const unit = /\/([^/\n]+\.service)\s*$/m.exec(cgroup)?.[1]
  if (!unit || /^user@\d+\.service$/.test(unit)) return null
  return /\/user@\d+\.service\//.test(cgroup) ? ["--user", unit] : [unit]
}

function readSupervisor(pid: number | null): readonly string[] | null {
  if (!pid) return null
  try {
    return systemdUnitOf(readFileSync(`/proc/${pid}/cgroup`, "utf8"))
  } catch {
    return null
  }
}

function restartUnit(unit: readonly string[]): Promise<boolean> {
  return new Promise((done) => {
    execFile("systemctl", [...unit.slice(0, -1), "restart", unit.at(-1) as string], { timeout: 30_000 }, (err) =>
      done(!err),
    )
  })
}

export interface RestartDeps {
  readonly resolveSpawn: (subcommand: readonly string[]) => string[]
  readonly stop: () => Promise<unknown>
  readonly spawn: (command: string, args: string[]) => void
  readonly responds: () => Promise<boolean>
  readonly supervisor: () => Promise<readonly string[] | null>
  readonly restartUnit: (unit: readonly string[]) => Promise<boolean>
  readonly lockPath: string
  readonly waitMs: number
}

async function stopBeforeSpawn(socketPath: string, pidPath: string, reason: "stop" | "restart"): Promise<void> {
  const { pid, method } = await stopDaemonProcess(socketPath, pidPath, { reason })
  if (method === "refused") throw new Error(`rove: daemon at ${socketPath} refused to stop; not starting another`)
  if (method === "survived") throw survivingDaemonError(pid)
  if (method !== "absent") return

  const deadline = Date.now() + 6_000
  for (;;) {
    const probe = await probeUnixSocket(socketPath)
    if (probe.state === "stale" || probe.state === "absent") return
    if (probe.state === "busy") throw new Error(`rove: cannot verify that ${socketPath} is free: ${probe.reason}`)
    if (Date.now() >= deadline) throw unresponsiveDaemonError(null, socketPath)
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 100))
  }
}

export async function restartDaemon(overrides: Partial<RestartDeps> = {}): Promise<void> {
  const socketPath = defaultDaemonSocketPath()
  const pidPath = defaultDaemonPidPath()
  const deps: RestartDeps = {
    resolveSpawn: resolveRoveSpawn,
    stop: () => stopBeforeSpawn(socketPath, pidPath, "restart"),
    spawn: (command, args) =>
      spawnDetachedDaemon(command, args, autospawnDaemonEnv(process.env, "explicit-restart"), defaultDaemonLogPath()),
    responds: () => testDaemonResponds(socketPath),
    supervisor: async () => readSupervisor(await runningDaemonPid(socketPath, pidPath)),
    restartUnit,
    lockPath: `${pidPath}.spawn-lock`,
    waitMs: SPAWN_LOCK_WAIT_MS,
    ...overrides,
  }
  const pause = (ms: number) => new Promise((resolveTimer) => setTimeout(resolveTimer, ms))
  const lockBy = Date.now() + deps.waitMs
  while (!tryAcquireSpawnLock(deps.lockPath)) {
    if (Date.now() >= lockBy) throw new Error("rove: another process is starting the daemon; try again in a moment")
    await pause(100)
  }
  try {
    const [command, ...args] = deps.resolveSpawn(DAEMON_START_ARGS)
    const unit = await deps.supervisor().catch(() => null)
    await deps.stop()
    const answersWithin = async (ms: number): Promise<boolean> => {
      const by = Date.now() + ms
      while (Date.now() < by) {
        if (await deps.responds()) return true
        await pause(50)
      }
      return false
    }
    if (unit && (await deps.restartUnit(unit)) && (await answersWithin(10_000))) return
    deps.spawn(command as string, args)
    if (await answersWithin(10_000)) return
    throw new Error(`rove: the daemon did not come back at ${socketPath}; check ${defaultDaemonLogPath()}`)
  } finally {
    try {
      unlinkSync(deps.lockPath)
    } catch {}
  }
}

export async function connectOrStartDaemon(spawnReason: DaemonSpawnReason = "autospawn"): Promise<RoveDaemonClient> {
  const socketPath = await ensureDaemonReachable(resolveRoveSpawn, spawnReason)
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  return client
}

export async function connectIfRunning(): Promise<RoveDaemonClient | null> {
  const socketPath = defaultDaemonSocketPath()
  if (!(await testDaemonResponds(socketPath))) return null
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  return client
}

export type DaemonSocketState = "alive" | "absent" | "wedged"

export async function probeDaemonSocket(
  socketPath: string,
  timeoutMs: number = DAEMON_HELLO_TIMEOUT_MS,
): Promise<DaemonSocketState> {
  const probe = new RoveDaemonClient(socketPath)
  try {
    await probe.connect()
  } catch {
    probe.close()
    return "absent"
  }
  let droppedByPeer = false
  const offClose = probe.onLifecycle("close", () => {
    droppedByPeer = true
  })
  const replied = probe
    .request("hello", { protocolVersion: DAEMON_PROTOCOL_VERSION, tasks: false })
    .then(() => true)
    .catch(() => true)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs)
  })
  const settled = await Promise.race([replied, timedOut])
  if (timer) clearTimeout(timer)
  offClose()
  probe.close()
  if (droppedByPeer) return "absent"
  return settled ? "alive" : "wedged"
}

export async function testDaemonResponds(
  socketPath: string,
  timeoutMs: number = DAEMON_HELLO_TIMEOUT_MS,
): Promise<boolean> {
  return (await probeDaemonSocket(socketPath, timeoutMs)) === "alive"
}

export class StaleInstallError extends Error {
  readonly candidates: readonly string[]
  constructor(cliName: string, dir: string, candidates: readonly string[]) {
    super(
      `${cliName}: this process is running from an install that no longer exists on disk — no ${cliName} entry near ${dir} (checked ${candidates.join(", ")}). Reinstall (\`npm install -g @sma1lboy/rove\`) and relaunch Rove.`,
    )
    this.name = "StaleInstallError"
    this.candidates = candidates
  }
}

function survivingDaemonError(pid: number | null): Error {
  const hint = process.platform === "win32" ? "; retry from the account and privilege level that started it" : ""
  return Object.assign(
    new Error(`rove: the old daemon (pid ${pid}) is still running after SIGKILL; not starting another${hint}`),
    {
      name: "SurvivingDaemonError",
    },
  )
}

const UNRESPONSIVE_DAEMON = "UnresponsiveDaemonError"

export async function unavailableDaemonMessage(socketPath: string, pidPath: string): Promise<string | null> {
  const pid = await runningDaemonPid(socketPath, pidPath)
  if (pid === null) {
    const probe = await probeUnixSocket(socketPath)
    if (probe.state === "busy") return `rove: cannot verify that ${socketPath} is free: ${probe.reason}`
    if (probe.state !== "alive") return null
  }
  return unresponsiveDaemonError(pid, socketPath).message
}

function unresponsiveDaemonError(pid: number | null, socketPath: string): Error {
  return Object.assign(
    new Error(
      pid === null
        ? `rove: a process still accepts connections at ${socketPath}, but Rove cannot verify its PID; retry \`rove daemon restart\` from the account and privilege level that started it`
        : `rove: the daemon (pid ${pid}) is running but not answering at ${socketPath}; not replacing a live daemon — retry, or run \`rove daemon restart\``,
    ),
    { name: UNRESPONSIVE_DAEMON },
  )
}

export function isUnresponsiveDaemonError(err: unknown): boolean {
  return err instanceof Error && err.name === UNRESPONSIVE_DAEMON
}

export function isStaleInstallError(err: unknown): boolean {
  return err instanceof Error && err.name === "StaleInstallError"
}

export function resolveRoveSpawn(
  subcommand: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  moduleFile: string = fileURLToPath(import.meta.url),
): string[] {
  const here = moduleFile
  if (here.startsWith("/$bunfs") || here.startsWith("B:\\~BUN")) {
    return [process.execPath, ...subcommand]
  }
  const dir = dirname(here)
  const cliName = ROVE_PRODUCT_NAME
  const candidates = [
    resolve(dir, `../cli/${cliName}.ts`),
    resolve(dir, `../../../rove/src/cli/${cliName}.ts`),
    resolve(dir, `../cli/${cliName}.js`),
    resolve(dir, "../cli/index.ts"),
    resolve(dir, "../../../rove/src/cli/index.ts"),
    resolve(dir, "../cli/index.js"),
  ]
  const entry = candidates.find((candidate) => existsSync(candidate))
  if (entry) return [process.execPath, entry, ...subcommand]
  throw new StaleInstallError(cliName, dir, candidates)
}
