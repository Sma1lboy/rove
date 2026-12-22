import { spawn } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { connect as netConnect } from "node:net"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { type MachineConfig, isRelayMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  localDaemonSocketPath,
  localPtySocketPath,
  machineSocketDir,
  machineSshArgs,
} from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { clearUnreachable, markUnreachable } from "./reachability.ts"
import { ensureRelayForwards, stopRelayForwards } from "./relay/link.ts"
import {
  daemonAnswers,
  ensureStdioForwards,
  relayAnswers,
  stopStdioForwards,
  useStdioTransport,
} from "./stdio-forward.ts"

const DIR_MODE = 0o700

type TunnelState = "connecting" | "online" | "offline" | "unsupported"

export interface TunnelHandle {
  readonly alias: string
  readonly daemonSocketPath: string
  readonly ptySocketPath: string
  state(): TunnelState
  onState(listener: (state: TunnelState) => void): () => void
  stop(): void
}

export interface StartTunnelOptions {
  readonly alias: string
  readonly config: MachineConfig
  readonly remoteDaemonSocket: string
  readonly remotePtySocket: string
  readonly home?: string
  readonly ensureFn?: () => Promise<boolean>
  readonly checkFn?: () => Promise<boolean>
  readonly setTimeoutFn?: (fn: () => void, ms: number) => unknown
}

const BACKOFF_START_MS = 500
export const OFFLINE_RETRY_MAX_MS = 30_000
const HEALTH_INTERVAL_MS = 10_000
const ATTEMPT_SLACK_MS = 45_000
export const RELAY_IDLE_CLOSE_MS = HEALTH_INTERVAL_MS * 3

export function startTunnel(opts: StartTunnelOptions): TunnelHandle {
  const home = opts.home ?? homeDir()
  const daemonSocketPath = localDaemonSocketPath(opts.alias, home, opts.config)
  const ptySocketPath = localPtySocketPath(opts.alias, home, opts.config)
  const listeners = new Set<(state: TunnelState) => void>()
  let state: TunnelState = "connecting"
  let stopped = false
  let backoff = BACKOFF_START_MS

  const setState = (next: TunnelState): void => {
    if (state === next) return
    state = next
    for (const listener of listeners) listener(next)
  }
  const handle: TunnelHandle = {
    alias: opts.alias,
    daemonSocketPath,
    ptySocketPath,
    state: () => state,
    onState: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop: () => {
      stopped = true
      if (isRelayMachine(opts.config)) stopRelayForwards(opts.alias, home)
      else if (useStdioTransport(undefined, opts.config)) stopStdioForwards(opts.alias, home)
    },
  }

  const schedule = opts.setTimeoutFn ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const stdio = (): Promise<boolean> =>
    ensureStdioForwards({ alias: opts.alias, config: opts.config, home })
      .then(() => relayAnswers(opts.alias, home))
      .catch(() => false)
  const ensure =
    opts.ensureFn ??
    (isRelayMachine(opts.config)
      ? () => ensureRelayForwards(opts.alias, opts.config, home, undefined, RELAY_IDLE_CLOSE_MS).catch(() => false)
      : useStdioTransport(undefined, opts.config)
        ? stdio
        : () =>
            ensureForwards({
              alias: opts.alias,
              config: opts.config,
              remoteDaemonSocket: opts.remoteDaemonSocket,
              remotePtySocket: opts.remotePtySocket,
              home,
            }))
  const check =
    opts.checkFn ??
    (isRelayMachine(opts.config) ? () => daemonAnswers(daemonSocketPath) : () => socketAnswers(daemonSocketPath))

  const attempt = async (): Promise<void> => {
    if (stopped) return
    const up = await ensure()
    if (stopped) return
    if (up) {
      clearUnreachable(opts.alias, home)
      backoff = BACKOFF_START_MS
      setState("online")
      schedule(() => void health(), HEALTH_INTERVAL_MS)
      return
    }
    setState("offline")
    const wait = backoff
    backoff = Math.min(backoff * 2, OFFLINE_RETRY_MAX_MS)
    markUnreachable({ ...opts.config, alias: opts.alias }, wait + ATTEMPT_SLACK_MS, home)
    schedule(() => void attempt(), wait)
  }

  const health = async (): Promise<void> => {
    if (stopped) return
    if (await check()) {
      clearUnreachable(opts.alias, home)
      if (!stopped) schedule(() => void health(), HEALTH_INTERVAL_MS)
      return
    }
    markUnreachable({ ...opts.config, alias: opts.alias }, ATTEMPT_SLACK_MS, home)
    setState("offline")
    void attempt()
  }

  void attempt()
  return handle
}

export async function ensureForwards(args: {
  readonly alias: string
  readonly config: MachineConfig
  readonly remoteDaemonSocket: string
  readonly remotePtySocket: string
  readonly home?: string
  readonly signal?: AbortSignal
}): Promise<boolean> {
  const home = args.home ?? homeDir()
  if (isRelayMachine(args.config))
    return ensureRelayForwards(args.alias, args.config, home, args.signal).catch(() => false)
  if (useStdioTransport(undefined, args.config)) {
    return ensureStdioForwards({ alias: args.alias, config: args.config, home })
      .then(() => relayAnswers(args.alias, home, args.signal))
      .catch(() => false)
  }
  const daemonLocal = localDaemonSocketPath(args.alias, home)
  const ptyLocal = localPtySocketPath(args.alias, home)
  try {
    mkdirSync(machineSocketDir(args.alias, home), { recursive: true, mode: DIR_MODE })
  } catch {}
  if (await socketAnswers(daemonLocal)) return true
  for (const path of [daemonLocal, ptyLocal]) {
    try {
      rmSync(path, { force: true })
    } catch {}
  }
  const base = machineSshArgs(args.alias, args.config, { home })
  if ((await runSsh([...base, "true"], args.signal)) !== 0) return false
  const target = base.at(-1) ?? args.alias
  const flags = base.slice(0, -1)
  const forwarded = await runSsh(
    [
      ...flags,
      "-O",
      "forward",
      "-L",
      `${daemonLocal}:${args.remoteDaemonSocket}`,
      "-L",
      `${ptyLocal}:${args.remotePtySocket}`,
      target,
    ],
    args.signal,
  )
  return forwarded === 0 && (await socketAnswers(daemonLocal))
}

function runSsh(argv: readonly string[], signal?: AbortSignal): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(argv[0] ?? "ssh", argv.slice(1), { stdio: "ignore", signal })
    child.on("error", () => resolve(-1))
    child.on("close", (code) => resolve(code ?? -1))
  })
}

function socketAnswers(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = netConnect(path)
    const done = (answer: boolean): void => {
      socket.destroy()
      resolve(answer)
    }
    socket.once("connect", () => done(true))
    socket.once("error", () => done(false))
    socket.setTimeout(1500, () => done(false))
  })
}
