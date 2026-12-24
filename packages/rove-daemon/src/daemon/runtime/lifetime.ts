import { readRoveEnv } from "../../compat-env.ts"
import type { ChannelName } from "../contracts/channels.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"

export interface LifetimeClient {
  readonly subscribed: boolean
  readonly holdsLifetime: boolean
  readonly channels?: ReadonlySet<ChannelName> | null
}

const DEFAULT_IDLE_GRACE_MS = 3000

export const FIRST_GUI_GRACE_MS = 60_000

export function resolveIdleGraceMs(): number {
  const raw = readRoveEnv("DAEMON_IDLE_GRACE_MS")
  if (raw === undefined) return DEFAULT_IDLE_GRACE_MS
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_IDLE_GRACE_MS
}

export type ScheduleFn = (fn: () => void, ms: number) => () => void

const defaultSchedule: ScheduleFn = (fn, ms) => {
  const t = setTimeout(fn, ms)
  t.unref?.()
  return () => clearTimeout(t)
}

export interface DaemonLifetimeOptions {
  readonly clients: () => Iterable<LifetimeClient>
  readonly idleGraceMs: number
  readonly onIdleStop: () => void
  readonly firstGuiGraceMs?: number
  readonly keepAlive?: () => boolean
  readonly resident?: boolean
  readonly schedule?: ScheduleFn
  readonly log?: (event: string, message: string) => void
}

export class DaemonLifetime {
  private readonly clients: () => Iterable<LifetimeClient>
  private readonly idleGraceMs: number
  private readonly onIdleStop: () => void
  private readonly schedule: ScheduleFn
  private readonly log: (event: string, message: string) => void
  private readonly keepAlive: () => boolean
  private readonly resident: boolean
  private cancelIdle: (() => void) | null = null
  private readonly stop = new AbortController()
  readonly stopSignal = this.stop.signal

  constructor(options: DaemonLifetimeOptions) {
    this.clients = options.clients
    this.idleGraceMs = options.idleGraceMs
    this.onIdleStop = options.onIdleStop
    this.schedule = options.schedule ?? defaultSchedule
    this.log = options.log ?? logDaemonInfo
    this.keepAlive = options.keepAlive ?? (() => false)
    this.resident = options.resident ?? false
    if (this.resident) this.log("idle", "resident — idle-stop disabled")
    const bootGrace = options.firstGuiGraceMs
    if (bootGrace !== undefined && !this.resident) {
      this.log("idle", `autospawned — arming ${bootGrace}ms first-gui grace`)
      this.cancelIdle = this.schedule(() => {
        this.cancelIdle = null
        if (this.shouldStayUp()) return
        this.log("idle", "first-gui grace elapsed with no gui — self-stopping")
        this.onIdleStop()
      }, bootGrace)
    }
  }

  guiCount(): number {
    let n = 0
    for (const c of this.clients()) if (c.holdsLifetime) n++
    return n
  }

  hasSubscribers(): boolean {
    for (const c of this.clients()) if (c.subscribed) return true
    return false
  }

  hasSubscribersFor(channel: ChannelName): boolean {
    for (const c of this.clients()) {
      if (!c.subscribed) continue
      if (!c.channels || c.channels.has(channel)) return true
    }
    return false
  }

  isResident(): boolean {
    return this.resident
  }

  isStopping(): boolean {
    return this.stopSignal.aborted
  }

  markStopping(): void {
    this.stop.abort()
    this.clearIdle()
  }

  guiAttached(): void {
    this.clearIdle()
  }

  clientDisconnected(wasGui: boolean): void {
    if (wasGui) this.maybeArm()
  }

  reevaluateIdle(): void {
    this.maybeArm()
  }

  private clearIdle(): void {
    if (this.cancelIdle) {
      this.cancelIdle()
      this.cancelIdle = null
    }
  }

  private shouldStayUp(): boolean {
    if (this.isStopping() || this.resident || this.guiCount() > 0) return true
    if (!this.keepAlive()) return false
    this.log("idle", "no gui, but a keep-alive hold is active — staying up")
    return true
  }

  private maybeArm(): void {
    if (this.shouldStayUp()) return
    this.clearIdle()
    this.log("idle", `last gui gone — arming ${this.idleGraceMs}ms idle-stop grace`)
    this.cancelIdle = this.schedule(() => {
      this.cancelIdle = null
      if (this.shouldStayUp()) return
      this.log("idle", "grace elapsed with no gui — self-stopping")
      this.onIdleStop()
    }, this.idleGraceMs)
  }
}
