import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { logClient, logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { isStaleInstallError, isUnresponsiveDaemonError } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import {
  type CellPixelSize,
  type ChannelName,
  DAEMON_PROTOCOL_VERSION,
  MIN_COMPATIBLE_PROTOCOL_VERSION,
  type SerializedTask,
  type SubscribeRole,
  isForeignDaemonHome,
  isProtocolCompatible,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type OrchestratorSignals, deserializeTask } from "./remote-orchestrator-payloads.ts"

export interface PerformInitOptions {
  readonly role: SubscribeRole
  readonly cellPixelSize?: CellPixelSize | null
  readonly channels?: readonly ChannelName[]
  readonly subscribesTasks: boolean
  readonly expectForeignHome?: boolean
  readonly onPeerIdentity?: (peer: {
    hostname: string
    homeDir: string
    daemonPid: number
    roveVersion: string
  }) => void
}

export async function runReconnectLoop(deps: {
  readonly isDisposed: () => boolean
  readonly spawnDaemon: boolean
  readonly ensureReachable: () => Promise<unknown>
  readonly init: () => Promise<void>
  readonly shouldLogAttempt: (attempt: number) => boolean
  readonly onFatal?: (err: unknown) => void
  readonly onUnresponsive?: (message: string | null) => void
  readonly maxDelayMs?: number
}): Promise<void> {
  let delayMs = deps.spawnDaemon ? Math.floor(Math.random() * 400) : 500
  let attempt = 0
  while (!deps.isDisposed()) {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
    if (deps.isDisposed()) break
    attempt++
    try {
      if (deps.spawnDaemon) await deps.ensureReachable()
      await deps.init()
      logClient("orch", `reconnected and re-subscribed after ${attempt} attempt(s) — task list re-synced`)
      deps.onUnresponsive?.(null)
      return
    } catch (err) {
      if (isStaleInstallError(err)) {
        logClientError("orch-reconnect-fatal", err)
        deps.onFatal?.(err)
        return
      }
      if (isUnresponsiveDaemonError(err)) deps.onUnresponsive?.((err as Error).message)
      if (deps.shouldLogAttempt(attempt)) logClientError("orch-reconnect", err)
      delayMs = delayMs === 0 ? 500 : Math.min(delayMs * 2, deps.maxDelayMs ?? 3000)
    }
  }
}

export function singleFlightReconnect(
  deps: Omit<Parameters<typeof runReconnectLoop>[0], "spawnDaemon">,
): (spawnDaemon: boolean) => Promise<void> {
  let current: Promise<void> | null = null
  return (spawnDaemon) => {
    if (current) return current
    logClient(
      "orch",
      spawnDaemon
        ? "daemon socket closed — starting silent spawning reconnect loop"
        : "daemon socket closed — starting non-spawning reconnect loop",
    )
    const task = runReconnectLoop({ ...deps, spawnDaemon })
    current = task
    const clear = (): void => {
      if (current === task) current = null
    }
    task.then(clear, clear)
    return task
  }
}

export async function performInit(
  client: RoveDaemonClient,
  opts: PerformInitOptions,
  signals: OrchestratorSignals,
): Promise<void> {
  const hello = await client.request<{
    tasks?: SerializedTask[]
    protocolVersion?: number
    minProtocolVersion?: number
    roveVersion?: string
    homeDir?: string
    hostname?: string
    daemonPid?: number
    capabilities?: readonly string[]
  }>("hello", {
    protocolVersion: DAEMON_PROTOCOL_VERSION,
    minProtocolVersion: MIN_COMPATIBLE_PROTOCOL_VERSION,
    tasks: false,
  })
  const daemonVersion = typeof hello.protocolVersion === "number" ? hello.protocolVersion : DAEMON_PROTOCOL_VERSION
  const daemonMin = typeof hello.minProtocolVersion === "number" ? hello.minProtocolVersion : daemonVersion
  if (
    !isProtocolCompatible({
      localVersion: DAEMON_PROTOCOL_VERSION,
      localMin: MIN_COMPATIBLE_PROTOCOL_VERSION,
      remoteVersion: daemonVersion,
      remoteMin: daemonMin,
    })
  ) {
    throw new Error(
      `Rove daemon is protocol v${daemonVersion} (min v${daemonMin}); this client is v${DAEMON_PROTOCOL_VERSION} (min v${MIN_COMPATIBLE_PROTOCOL_VERSION}). Restart the daemon (\`rove daemon restart\`) or upgrade Rove.`,
    )
  }
  const clientHome = homeDir()
  if (!opts.expectForeignHome && isForeignDaemonHome(hello.homeDir, clientHome)) {
    throw new Error(
      `Rove daemon on this socket serves ${hello.homeDir}, but this client uses ${clientHome}. A sandbox or dev daemon has taken the production socket — stop it (\`rove daemon stop\`), or unset ROVE_DAEMON_SOCKET_PATH / ROVE_DAEMON_SOCKET_PATH before starting it.`,
    )
  }
  signals.setDaemonVersionSig(typeof hello.roveVersion === "string" ? hello.roveVersion : null)
  opts.onPeerIdentity?.({
    hostname: typeof hello.hostname === "string" ? hello.hostname : "",
    homeDir: typeof hello.homeDir === "string" ? hello.homeDir : "",
    daemonPid: typeof hello.daemonPid === "number" ? hello.daemonPid : 0,
    roveVersion: typeof hello.roveVersion === "string" ? hello.roveVersion : "",
  })
  signals.setDaemonRestartingSig(false)
  if (hello.tasks && opts.subscribesTasks) {
    if (signals.taskWire) signals.taskWire.reset(hello.tasks, undefined)
    else signals.setTasks(hello.tasks.map(deserializeTask))
  }
  await client.subscribe({
    role: opts.role,
    channels: opts.channels,
    cellPixelSize: opts.cellPixelSize,
    ...(opts.subscribesTasks && signals.taskWire
      ? { taskDelta: true, taskPrompts: opts.expectForeignHome === true }
      : {}),
  })
  if (hello.capabilities?.includes("worktree.changes")) {
    if (signals.worktreeChangesAcc() === null) signals.setWorktreeChangesSig(new Map())
  } else {
    signals.setWorktreeChangesSig(null)
  }
  if (hello.capabilities?.includes("transcript.activity")) {
    if (signals.transcriptActivityAcc() === null) signals.setTranscriptActivitySig(new Map())
  } else {
    signals.setTranscriptActivitySig(null)
  }
  signals.setConnectionState("online")
  logClient("orch", `subscribed as ${opts.role} (${signals.tasksAcc().length} tasks)`)
}
