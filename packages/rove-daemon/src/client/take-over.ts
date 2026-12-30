import { execFile } from "node:child_process"
import { isForeignDaemonHome } from "../daemon/contracts/protocol-compat.ts"
import { defaultDaemonPidPath, defaultDaemonSocketPath, resolveDaemonHomeDir } from "../daemon/infra/paths.ts"
import { daemonCommand } from "../daemon/infra/process-record.ts"
import {
  type DaemonCore,
  type DaemonVerdict,
  daemonVerdict,
  failedVersion,
  heldCore,
  markFailedVersion,
  mayLead,
  newestCore,
  versionOnDisk,
} from "../daemon/runtime/daemon-core.ts"
import { isNewerSemver } from "../version.ts"
import { DAEMON_HELLO_TIMEOUT_MS, stopBeforeSpawn } from "./daemon-process.ts"
import { type RestartDeps, ownCore, restartDeps, startCore, underSpawnLock } from "./daemon-restart.ts"
import { RoveDaemonClient } from "./index.ts"

const GONE_AFTER_MS = 60_000
const VERSION_CHECK_MS = 20_000
const ROUTINE_START_MS = 15 * 60_000

export interface RunningDaemon {
  readonly version: string
  readonly invocation: readonly string[] | null
  readonly dev: boolean
  readonly busy: boolean
}

export type TakeOver =
  | { readonly kind: "leave" | "wait" }
  | { readonly kind: "follow"; readonly daemon: DaemonCore }
  | { readonly kind: "led"; readonly version: string; readonly from: string }
  | { readonly kind: "failed"; readonly version: string; readonly stays: string | null; readonly service: boolean }

interface Status {
  readonly daemonPid?: number
  readonly roveVersion?: string
  readonly homeDir?: string
  readonly invocation?: readonly string[]
  readonly dev?: boolean
  readonly busy?: number
  readonly invoking?: number
  readonly providerGateway?: { readonly running?: boolean }
  readonly mcp?: { readonly running?: boolean }
}

interface Routine {
  readonly id: string
  readonly lastOccurrenceAt?: string
}

async function startingRoutine(client: RoveDaemonClient): Promise<boolean> {
  const { automations } = await client.request<{ automations: Routine[] }>("automation.list")
  for (const { id, lastOccurrenceAt } of automations) {
    const fired = Date.parse(lastOccurrenceAt ?? "")
    if (!(Date.now() - fired < ROUTINE_START_MS)) continue
    const { runs } = await client.request<{ runs: { readonly at: string }[] }>("automation.runs", { id })
    if (!runs.some((run) => Date.parse(run.at) >= fired)) return true
  }
  return false
}

async function inFlight(client: RoveDaemonClient, status: Status): Promise<boolean> {
  if ((status.busy ?? status.invoking ?? 0) > 0) return true
  if (status.providerGateway?.running || status.mcp?.running) {
    const { activity } = await client
      .request<{
        activity?: { tabs?: Record<string, Record<string, { state?: string }>> }
      }>("debug.inspect")
      .catch(() => ({ activity: undefined }))
    for (const tabs of Object.values(activity?.tabs ?? {}))
      if (Object.values(tabs).some((tab) => tab.state === "running")) return true
  }
  return status.busy === undefined && (await startingRoutine(client).catch(() => false))
}

export async function lookAtDaemon(): Promise<RunningDaemon | null> {
  const socketPath = defaultDaemonSocketPath()
  const client = new RoveDaemonClient(socketPath)
  const { promise: silent, resolve: giveUp } = Promise.withResolvers<null>()
  const timer = setTimeout(() => giveUp(null), DAEMON_HELLO_TIMEOUT_MS)
  const read = async (): Promise<RunningDaemon | null> => {
    const status = await client.request<Status>("daemon.status")
    if (!status.roveVersion || isForeignDaemonHome(status.homeDir, resolveDaemonHomeDir())) return null
    const { invocation, dev } = status.invocation
      ? { invocation: status.invocation, dev: status.dev === true }
      : daemonCommand(status.daemonPid ?? 0)
    return { version: status.roveVersion, invocation, dev, busy: await inFlight(client, status) }
  }
  try {
    return await Promise.race([read().catch(() => null), silent])
  } finally {
    clearTimeout(timer)
    client.close()
  }
}

function prints(core: DaemonCore): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>()
  const [command = "", ...args] = core.invocation
  execFile(command, [...args, "--version"], { timeout: VERSION_CHECK_MS, windowsHide: true }, (err, stdout) =>
    resolve(!err && stdout.trim().split(" ").at(-1) === core.version),
  )
  return promise
}

export interface TakeOverDeps extends RestartDeps {
  readonly look: () => Promise<RunningDaemon | null>
  readonly own: () => DaemonCore
  readonly prints: (core: DaemonCore) => Promise<boolean>
  readonly breaks: (from: string, to: string) => boolean
  readonly now: () => number
}

interface Plan {
  readonly verdict: DaemonVerdict
  readonly daemon: RunningDaemon
  readonly core: DaemonCore
}

function plan(deps: TakeOverDeps, daemon: RunningDaemon | null, homeDir: string): Plan | null {
  if (!daemon) return null
  const own = deps.own()
  const there = daemon.invocation && versionOnDisk(daemon.invocation)
  const onDisk = daemon.invocation ? (daemon.dev ? there !== null : there === daemon.version) : null
  const verdict = daemonVerdict({
    mine: own.version,
    daemon: daemon.version,
    onDisk,
    dev: daemon.dev,
    held: heldCore(homeDir) !== null,
    breaks: deps.breaks(daemon.version, own.version),
    mayLead: mayLead(own.invocation),
  })
  return { verdict, daemon, core: newestCore(own, homeDir) ?? own }
}

export function createTakeOver(given: Partial<TakeOverDeps> = {}): () => Promise<TakeOver> {
  const base = restartDeps(given)
  const deps: TakeOverDeps = {
    ...base,
    look: lookAtDaemon,
    own: () => ownCore(base.resolveSpawn),
    prints,
    breaks: () => false,
    now: Date.now,
    ...given,
  }
  const homeDir = resolveDaemonHomeDir()
  let goneSince: number | null = null

  const settled = ({ verdict, daemon, core }: Plan): TakeOver | null => {
    if (verdict !== "gone") goneSince = null
    if (verdict === "follow" && daemon.invocation)
      return { kind: "follow", daemon: { version: daemon.version, invocation: daemon.invocation } }
    if (verdict !== "lead" && verdict !== "gone") return { kind: "leave" }
    if (core.version === failedVersion(homeDir)) return { kind: "leave" }
    if (verdict === "lead" && !isNewerSemver(core.version, daemon.version)) return { kind: "leave" }
    if (verdict === "gone") {
      goneSince ??= deps.now()
      if (deps.now() - goneSince < GONE_AFTER_MS) return { kind: "wait" }
    }
    return daemon.busy ? { kind: "wait" } : null
  }

  const swap = async ({ daemon, core }: Plan, triesLeft = 1): Promise<TakeOver> => {
    const unit = await deps.supervisor().catch(() => null)
    const before = daemon.invocation && versionOnDisk(daemon.invocation) === daemon.version ? daemon.invocation : null
    const ours = unit !== null && deps.pointUnit(unit, core.invocation)
    await deps.stop(core.version)
    if (await startCore(deps, core, unit, unit === null)) {
      const version = (await deps.running())?.version ?? core.version
      if (version === core.version) return { kind: "led", version, from: daemon.version }
      if (isNewerSemver(version, core.version)) return { kind: "leave" }
      if (unit === null && triesLeft > 0) return swap({ verdict: "lead", daemon, core }, triesLeft - 1)
      markFailedVersion(homeDir, core.version)
      return { kind: "failed", version: core.version, stays: version, service: true }
    }
    markFailedVersion(homeDir, core.version)
    if (!before) return { kind: "failed", version: core.version, stays: null, service: false }
    if (unit && ours) deps.pointUnit(unit, before)
    await stopBeforeSpawn(defaultDaemonSocketPath(), defaultDaemonPidPath(), { reason: "restart", force: true })
    const back = await startCore(deps, { version: daemon.version, invocation: before }, unit)
    return { kind: "failed", version: core.version, stays: back ? daemon.version : null, service: false }
  }

  return async () => {
    const first = plan(deps, await deps.look(), homeDir)
    if (!first) return { kind: "leave" }
    const early = settled(first)
    if (early) return early
    if (!(await deps.prints(first.core))) {
      markFailedVersion(homeDir, first.core.version)
      return { kind: "failed", version: first.core.version, stays: first.daemon.version, service: false }
    }
    return underSpawnLock(deps, async () => {
      const again = plan(deps, await deps.look(), homeDir)
      if (!again) return { kind: "leave" }
      const late = settled(again)
      if (late) return late
      return again.core.version === first.core.version ? swap(again) : { kind: "wait" }
    })
  }
}
