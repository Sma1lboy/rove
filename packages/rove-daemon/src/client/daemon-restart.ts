import { execFile } from "node:child_process"
import { readFileSync, unlinkSync, utimesSync } from "node:fs"
import {
  defaultDaemonLogPath,
  defaultDaemonPidPath,
  defaultDaemonSocketPath,
  resolveDaemonHomeDir,
} from "../daemon/infra/paths.ts"
import { type DaemonCore, newestCore, readDaemonCore, versionOnDisk } from "../daemon/runtime/daemon-core.ts"
import { runningDaemonPid } from "../daemon/runtime/lifecycle.ts"
import { CURRENT_VERSION, isNewerSemver } from "../version.ts"
import {
  DAEMON_HELLO_TIMEOUT_MS,
  DAEMON_START_ARGS,
  SPAWNED_BOOT_WAIT_MS,
  SPAWN_LOCK_WAIT_MS,
  autospawnDaemonEnv,
  resolveRoveSpawn,
  stopBeforeSpawn,
  testDaemonResponds,
  tryAcquireSpawnLock,
} from "./daemon-process.ts"
import { spawnDetachedDaemon } from "./detached-spawn.ts"
import { RoveDaemonClient } from "./index.ts"
import { pointDaemonUnitAt } from "./login-service.ts"

export function systemdUnitOf(cgroup: string): readonly string[] | null {
  const unit = /\/([^/\n]+\.service)\s*$/m.exec(cgroup)?.[1]
  if (!unit || /^user@\d+\.service$/.test(unit)) return null
  return /\/user@\d+\.service\//.test(cgroup) ? ["--user", unit] : [unit]
}

function systemctl(args: readonly string[]): Promise<string | null> {
  const { promise, resolve } = Promise.withResolvers<string | null>()
  execFile("systemctl", [...args], { timeout: 30_000 }, (err, stdout) => resolve(err ? null : stdout.trim()))
  return promise
}

async function readSupervisor(pid: number | null): Promise<readonly string[] | null> {
  if (!pid || process.platform !== "linux") return null
  try {
    const unit = systemdUnitOf(readFileSync(`/proc/${pid}/cgroup`, "utf8"))
    const main =
      unit && (await systemctl([...unit.slice(0, -1), "show", "-p", "MainPID", "--value", unit.at(-1) ?? ""]))
    return main && readFileSync(`/proc/${main}/cmdline`, "utf8").includes("\0daemon\0start") ? unit : null
  } catch {
    return null
  }
}

export interface RestartDeps {
  readonly resolveSpawn: (subcommand: readonly string[]) => string[]
  readonly running: () => Promise<Partial<DaemonCore> | null>
  readonly stop: (nextVersion: string) => Promise<unknown>
  readonly spawn: (command: string, args: string[]) => void
  readonly responds: () => Promise<boolean>
  readonly starting: () => Promise<boolean>
  readonly supervisor: () => Promise<readonly string[] | null>
  readonly pointUnit: (unit: readonly string[], invocation: readonly string[]) => boolean
  readonly restartUnit: (unit: readonly string[]) => Promise<boolean>
  readonly lockPath: string
  readonly waitMs: number
  readonly bootMs: number
  readonly force: boolean
}

export interface DaemonRestart {
  readonly version: string
  readonly keptOver?: string
}

async function runningCore(socketPath: string, pidPath: string): Promise<Partial<DaemonCore> | null> {
  const client = new RoveDaemonClient(socketPath)
  const { promise: silent, resolve: giveUp } = Promise.withResolvers<null>()
  const timer = setTimeout(() => giveUp(null), DAEMON_HELLO_TIMEOUT_MS)
  const hello = await Promise.race([
    client.request<{ roveVersion?: string; invocation?: string[] }>("hello", { tasks: false }).catch(() => null),
    silent,
  ])
  clearTimeout(timer)
  client.close()
  if (hello) return { version: hello.roveVersion, invocation: hello.invocation }
  return (await runningDaemonPid(socketPath, pidPath)) === null ? null : readDaemonCore(resolveDaemonHomeDir())
}

export function restartDeps(overrides: Partial<RestartDeps> = {}): RestartDeps {
  const socketPath = defaultDaemonSocketPath()
  const pidPath = defaultDaemonPidPath()
  const force = overrides.force ?? false
  return {
    resolveSpawn: resolveRoveSpawn,
    running: () => runningCore(socketPath, pidPath),
    stop: (roveVersion) => stopBeforeSpawn(socketPath, pidPath, { reason: "restart", roveVersion, force }),
    spawn: (command, args) =>
      spawnDetachedDaemon(command, args, autospawnDaemonEnv(process.env, "explicit-restart"), defaultDaemonLogPath()),
    responds: () => testDaemonResponds(socketPath),
    starting: async () => (await runningDaemonPid(socketPath, pidPath)) !== null,
    supervisor: async () => readSupervisor(await runningDaemonPid(socketPath, pidPath)),
    pointUnit: pointDaemonUnitAt,
    restartUnit: async (unit) => (await systemctl([...unit.slice(0, -1), "restart", unit.at(-1) ?? ""])) !== null,
    lockPath: `${pidPath}.spawn-lock`,
    waitMs: SPAWN_LOCK_WAIT_MS,
    bootMs: SPAWNED_BOOT_WAIT_MS,
    force,
    ...overrides,
  }
}

const pause = (ms: number) => new Promise((resolveTimer) => setTimeout(resolveTimer, ms))

const LOCK_BEAT_MS = 5_000
const SLOW_START = 3

export async function underSpawnLock<T>(
  deps: Pick<RestartDeps, "lockPath" | "waitMs">,
  run: () => Promise<T>,
): Promise<T> {
  const lockBy = Date.now() + deps.waitMs
  while (!tryAcquireSpawnLock(deps.lockPath)) {
    if (Date.now() >= lockBy) throw new Error("rove: another process is starting the daemon; try again in a moment")
    await pause(100)
  }
  const beat = setInterval(() => {
    try {
      const now = new Date()
      utimesSync(deps.lockPath, now, now)
    } catch {}
  }, LOCK_BEAT_MS)
  try {
    return await run()
  } finally {
    clearInterval(beat)
    try {
      unlinkSync(deps.lockPath)
    } catch {}
  }
}

async function answers(deps: RestartDeps): Promise<boolean> {
  const from = Date.now()
  const within = async (ms: number): Promise<boolean> => {
    while (Date.now() - from < ms) {
      if (await deps.responds()) return true
      await pause(50)
    }
    return false
  }
  return (await within(deps.bootMs)) || ((await deps.starting()) && (await within(deps.bootMs * SLOW_START)))
}

export async function startCore(
  deps: RestartDeps,
  core: DaemonCore,
  unit: readonly string[] | null,
  orDirectly = true,
): Promise<boolean> {
  if (unit && (await deps.restartUnit(unit)) && (await answers(deps))) return true
  if (!orDirectly) return false
  const [command, ...args] = [...core.invocation, ...DAEMON_START_ARGS]
  deps.spawn(command as string, args)
  return answers(deps)
}

export async function restartDaemon(overrides: Partial<RestartDeps> = {}): Promise<DaemonRestart> {
  const deps = restartDeps(overrides)
  const replace = async () => {
    const next = nextDaemon(deps.resolveSpawn, deps.force ? null : await deps.running(), deps.force)
    const unit = await deps.supervisor().catch(() => null)
    if (unit) deps.pointUnit(unit, next.invocation)
    await deps.stop(next.version)
    if (!(await startCore(deps, next, unit)))
      throw new Error(
        `rove: the daemon did not come back at ${defaultDaemonSocketPath()}; check ${defaultDaemonLogPath()}`,
      )
    const version = (await deps.running())?.version ?? next.version
    const wrong = deps.force ? version !== next.version : isNewerSemver(next.version, version)
    return { version, wrong, unit, next }
  }
  return underSpawnLock(deps, async () => {
    let done = await replace()
    if (done.wrong && !done.unit) done = await replace()
    const { version, wrong, unit, next } = done
    if (wrong) {
      const why = unit
        ? "its login service starts that one; run `rove daemon autostart on` from the Rove you want"
        : `check ${defaultDaemonLogPath()}`
      throw new Error(`rove: the daemon came back as ${version}, not ${next.version}; ${why}`)
    }
    return { version, ...(next.keptOver ? { keptOver: next.keptOver } : {}) }
  })
}

export function ownCore(resolveSpawn: RestartDeps["resolveSpawn"]): DaemonCore {
  const invocation = resolveSpawn(DAEMON_START_ARGS).slice(0, -DAEMON_START_ARGS.length)
  return { invocation, version: versionOnDisk(invocation) ?? CURRENT_VERSION }
}

function nextDaemon(
  resolveSpawn: RestartDeps["resolveSpawn"],
  running: Partial<DaemonCore> | null,
  force: boolean,
): DaemonCore & { readonly keptOver?: string } {
  const own = ownCore(resolveSpawn)
  const theirs = running?.invocation ? versionOnDisk(running.invocation) : null
  const other =
    running?.invocation && theirs
      ? { version: theirs, invocation: running.invocation }
      : running || force
        ? own
        : newestCore(own, resolveDaemonHomeDir())
  return other && isNewerSemver(other.version, own.version) ? { ...other, keptOver: own.version } : own
}
