import type { DaemonActivityRegistry } from "./activity-registry.ts"
import type { DaemonOrchestrator, EngineContextUsage, VendorId } from "./contracts.ts"
import { logDaemonError } from "./crash-log.ts"
import type { DaemonEventBus } from "./event-bus.ts"
import { computeNextAllowedAt } from "./poll-scheduling.ts"
import type { DaemonRuntimeAdapter, PollCadenceConfig, PollScheduleState } from "./runtime.ts"

export const DEFAULT_CONTEXT_USAGE_TICK_MS = 10_000
export const CONTEXT_USAGE_TIMEOUT_MS = 4_000
export const CONTEXT_USAGE_SLOW_RETRY_MS = 60_000
export const CONTEXT_USAGE_MIN_INTERVAL_MS = 5_000

export interface ContextUsageTarget {
  readonly key: string
  readonly vendor: VendorId
  readonly sessionId: string
}

export function sameContextUsage(a: EngineContextUsage, b: EngineContextUsage): boolean {
  return (
    a.contextTokens === b.contextTokens &&
    a.contextWindowTokens === b.contextWindowTokens &&
    a.approximate === b.approximate &&
    a.inputTokens === b.inputTokens &&
    a.outputTokens === b.outputTokens &&
    a.cacheReadTokens === b.cacheReadTokens &&
    a.cacheCreationTokens === b.cacheCreationTokens &&
    JSON.stringify(a.parts) === JSON.stringify(b.parts)
  )
}

export function contextUsageTargets(
  states: readonly { taskId: string; tabId?: string; sessionId?: string }[],
  getVendor: (taskId: string) => VendorId | undefined,
): ContextUsageTarget[] {
  const seen = new Set<string>()
  const targets: ContextUsageTarget[] = []
  for (const state of states) {
    if (!state.tabId || !state.sessionId) continue
    const vendor = getVendor(state.taskId)
    if (!vendor) continue
    const key = `${state.taskId}::${state.tabId}`
    if (seen.has(key)) continue
    seen.add(key)
    targets.push({ key, vendor, sessionId: state.sessionId })
  }
  return targets
}

interface Entry extends PollScheduleState {
  value?: EngineContextUsage
  sessionId?: string
}

export interface ContextUsageCollectorOptions {
  readonly cadence?: PollCadenceConfig
  readonly read?: (target: ContextUsageTarget, signal: AbortSignal) => Promise<EngineContextUsage | null>
  readonly hasSubscribers?: () => boolean
}

export class ContextUsageCollector {
  private readonly entries = new Map<string, Entry>()
  private stopped = false

  constructor(
    private readonly registry: Pick<DaemonActivityRegistry, "liveSessions">,
    private readonly orch: Pick<DaemonOrchestrator, "getTask">,
    private readonly bus: DaemonEventBus,
    private readonly runtime: Pick<DaemonRuntimeAdapter, "readEngineContextUsage">,
    private readonly options: ContextUsageCollectorOptions = {},
  ) {}

  tick(): void {
    if (this.stopped) return
    if (this.options.hasSubscribers && !this.options.hasSubscribers()) return
    try {
      const targets = contextUsageTargets(this.registry.liveSessions(), (id) => this.orch.getTask(id)?.vendor)
      const live = new Set(targets.map((t) => t.key))
      let pruned = false
      for (const key of [...this.entries.keys()]) {
        if (live.has(key)) continue
        if (this.entries.get(key)?.value) pruned = true
        this.entries.delete(key)
      }
      if (pruned) this.publish()
      for (const target of targets) this.collect(target)
    } catch (err) {
      logDaemonError("context-usage", err)
    }
  }

  stop(): void {
    this.stopped = true
  }

  private collect(target: ContextUsageTarget): void {
    let entry = this.entries.get(target.key)
    if (!entry) {
      entry = { inFlight: false, nextAllowedAt: 0 }
      this.entries.set(target.key, entry)
    }
    if (entry.sessionId !== undefined && entry.sessionId !== target.sessionId) {
      const had = entry.value !== undefined
      entry.value = undefined
      entry.nextAllowedAt = 0
      entry.sessionId = target.sessionId
      if (had) this.publish()
    }
    entry.sessionId = target.sessionId
    const cadence = this.options.cadence ?? {
      timeoutMs: CONTEXT_USAGE_TIMEOUT_MS,
      slowRetryMs: CONTEXT_USAGE_SLOW_RETRY_MS,
      minIntervalMs: CONTEXT_USAGE_MIN_INTERVAL_MS,
    }
    const read =
      this.options.read ?? ((t: ContextUsageTarget) => this.runtime.readEngineContextUsage(t.vendor, t.sessionId))
    const startedAt = Date.now()
    if (entry.inFlight || startedAt < entry.nextAllowedAt) return
    entry.inFlight = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), cadence.timeoutMs)
    const held = entry
    void read(target, controller.signal)
      .then((value) => {
        if (controller.signal.aborted || this.stopped) return
        if (this.entries.get(target.key) !== held) return
        if (!value) return
        if (held.value && sameContextUsage(held.value, value)) return
        held.value = value
        this.publish()
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer)
        const finishedAt = Date.now()
        held.nextAllowedAt = computeNextAllowedAt(startedAt, finishedAt, controller.signal.aborted, cadence)
        held.inFlight = false
      })
  }

  private publish(): void {
    const context: Record<string, EngineContextUsage> = {}
    for (const [key, entry] of this.entries) if (entry.value) context[key] = entry.value
    this.bus.publish("usage.context", { context })
  }
}

export function startContextUsageCollector(
  registry: Pick<DaemonActivityRegistry, "liveSessions">,
  orch: Pick<DaemonOrchestrator, "getTask">,
  bus: DaemonEventBus,
  runtime: Pick<DaemonRuntimeAdapter, "readEngineContextUsage">,
  tickMs: number = DEFAULT_CONTEXT_USAGE_TICK_MS,
  hasSubscribers?: () => boolean,
): () => void {
  if (tickMs <= 0) return () => {}
  const collector = new ContextUsageCollector(registry, orch, bus, runtime, { hasSubscribers })
  collector.tick()
  const timer = setInterval(() => collector.tick(), tickMs)
  timer.unref?.()
  return () => {
    clearInterval(timer)
    collector.stop()
  }
}
