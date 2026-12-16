import type { DaemonTask as Task, VendorId } from "../contracts/contracts.ts"
import type { TranscriptActivityPayload } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import {
  type PollCadenceConfig,
  type PollScheduleState,
  exponentialBackoff,
  maybeStartScheduledRun,
  shouldPoll,
} from "../runtime/poll-scheduling.ts"
import type { DaemonRuntimeAdapter, EngineTurnDetectorAdapter as EngineTurnDetector } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"

function isRemoteRepoKey(value: string): boolean {
  return value.startsWith("ssh://")
}

export const DEFAULT_TRANSCRIPT_ACTIVITY_TICK_MS = 1_500
export const TRANSCRIPT_ACTIVITY_TIMEOUT_MS = 4_000
export const TRANSCRIPT_ACTIVITY_SLOW_RETRY_MS = 60_000
export const TRANSCRIPT_ACTIVITY_MIN_INTERVAL_MS = 1_500
export const TRANSCRIPT_ACTIVITY_IDLE_MAX_MS = 30_000
export const TRANSCRIPT_ACTIVITY_MAX_IN_FLIGHT = 8

export interface TranscriptActivityEntry {
  readonly mtimeMs: number
  readonly completionId: string | null
  readonly completionAt: number
}

export function sameTranscriptActivityEntry(a: TranscriptActivityEntry, b: TranscriptActivityEntry): boolean {
  return a.mtimeMs === b.mtimeMs && a.completionId === b.completionId && a.completionAt === b.completionAt
}

export interface TaskLister {
  listTasks(): readonly Task[]
}

export type TranscriptActivityRunner = (
  worktreePath: string,
  vendor: VendorId,
  detector: EngineTurnDetector,
  signal: AbortSignal,
) => Promise<TranscriptActivityEntry>

export async function runTranscriptActivity(
  worktreePath: string,
  vendor: VendorId,
  detector: EngineTurnDetector,
  _signal: AbortSignal,
): Promise<TranscriptActivityEntry> {
  const { marker, mtimeMs } = await detector.latestActivity(worktreePath)
  const resolvedMtime = detector.supportsCompletionMarkers() ? mtimeMs : 0
  return { mtimeMs: resolvedMtime, completionId: marker?.id ?? null, completionAt: marker?.timestampMs ?? 0 }
}

export function trackedWorktrees(tasks: readonly Task[], defaultVendor: VendorId): Map<string, VendorId> {
  const map = new Map<string, VendorId>()
  const ownersFirst = [...tasks].sort((a, b) => Number(!!a.sharesWorkspaceOf) - Number(!!b.sharesWorkspaceOf))
  for (const task of ownersFirst) {
    if (task.archived) continue
    if (!task.worktreePath) continue
    if (isRemoteRepoKey(task.repo) || isRemoteRepoKey(task.worktreePath)) continue
    if (map.has(task.worktreePath)) continue
    map.set(task.worktreePath, task.vendor ?? defaultVendor)
  }
  return map
}

interface CollectorEntry extends PollScheduleState {
  vendor: VendorId
  detector: EngineTurnDetector
  quietStreak: number
  value?: TranscriptActivityEntry
}

export interface TranscriptActivityCollectorOptions {
  readonly cadence?: PollCadenceConfig
  readonly run?: TranscriptActivityRunner
  readonly hasSubscribers?: () => boolean
  readonly createDetector?: (vendor: VendorId) => EngineTurnDetector
  readonly defaultVendor: VendorId
  readonly maxInFlight?: number
}

export class TranscriptActivityCollector {
  private readonly entries = new Map<string, CollectorEntry>()
  private stopped = false
  private inFlight = 0
  private publishScheduled = false
  private waiting: Array<[string, VendorId]> = []

  constructor(
    private readonly orch: TaskLister,
    private readonly bus: DaemonEventBus,
    private readonly options: TranscriptActivityCollectorOptions,
  ) {}

  tick(): void {
    if (this.stopped) return
    if (this.options.hasSubscribers && !this.options.hasSubscribers()) return
    try {
      const tracked = trackedWorktrees(this.orch.listTasks(), this.options.defaultVendor)
      let pruned = false
      for (const path of this.entries.keys()) {
        if (tracked.has(path)) continue
        const entry = this.entries.get(path)
        if (entry?.value) pruned = true
        this.entries.delete(path)
      }
      if (pruned) this.publish()
      this.waiting = []
      for (const [path, vendor] of tracked) this.maybeCollect(path, vendor)
    } catch (err) {
      logDaemonError("transcript-activity", err)
    }
  }

  stop(): void {
    this.stopped = true
  }

  private maybeCollect(worktreePath: string, vendor: VendorId): void {
    let entry = this.entries.get(worktreePath)
    if (!entry) {
      entry = { inFlight: false, nextAllowedAt: 0, vendor, detector: this.createDetector(vendor), quietStreak: 0 }
      this.entries.set(worktreePath, entry)
    } else if (entry.vendor !== vendor) {
      entry.vendor = vendor
      entry.detector = this.createDetector(vendor)
      entry.quietStreak = 0
    }
    const cadence = this.options.cadence ?? {
      timeoutMs: TRANSCRIPT_ACTIVITY_TIMEOUT_MS,
      slowRetryMs: TRANSCRIPT_ACTIVITY_SLOW_RETRY_MS,
      minIntervalMs: TRANSCRIPT_ACTIVITY_MIN_INTERVAL_MS,
    }
    if (this.inFlight >= this.maxInFlight()) {
      if (shouldPoll(entry, Date.now())) this.waiting.push([worktreePath, vendor])
      return
    }
    const run = this.options.run ?? runTranscriptActivity
    const current = entry
    maybeStartScheduledRun(
      current,
      cadence,
      async (signal) => {
        this.inFlight++
        try {
          return await run(worktreePath, current.vendor, current.detector, signal)
        } finally {
          this.inFlight--
          if (this.waiting.length > 0) setImmediate(() => this.drain())
        }
      },
      (value) => {
        if (this.stopped) return
        if (this.entries.get(worktreePath) !== current) return
        if (current.value && sameTranscriptActivityEntry(current.value, value)) {
          current.quietStreak++
          if (cadence.minIntervalMs > 0) {
            const delay = exponentialBackoff(
              cadence.minIntervalMs,
              Math.min(current.quietStreak - 1, 5),
              TRANSCRIPT_ACTIVITY_IDLE_MAX_MS,
            )
            current.nextAllowedAt = Math.max(current.nextAllowedAt, Date.now() + delay)
          }
          return
        }
        current.quietStreak = 0
        current.value = value
        this.schedulePublish()
      },
    )
  }

  private maxInFlight(): number {
    return this.options.maxInFlight ?? TRANSCRIPT_ACTIVITY_MAX_IN_FLIGHT
  }

  private drain(): void {
    while (!this.stopped && this.inFlight < this.maxInFlight()) {
      const next = this.waiting.shift()
      if (!next) return
      if (this.entries.has(next[0])) this.maybeCollect(...next)
    }
  }

  private schedulePublish(): void {
    if (this.publishScheduled || this.stopped) return
    this.publishScheduled = true
    queueMicrotask(() => {
      this.publishScheduled = false
      if (!this.stopped) this.publish()
    })
  }

  private publish(): void {
    const activity: TranscriptActivityPayload["activity"] = {}
    for (const [path, entry] of this.entries) {
      if (entry.value) activity[path] = entry.value
    }
    this.bus.publish("transcript.activity", { activity })
  }

  private createDetector(vendor: VendorId): EngineTurnDetector {
    return (
      this.options.createDetector?.(vendor) ?? {
        latestActivity: async () => ({ marker: null, mtimeMs: 0 }),
        latestActivityInFile: async () => null,
        supportsCompletionMarkers: () => false,
      }
    )
  }
}

export function startTranscriptActivityCollector(
  orch: TaskLister,
  runtime: Pick<DaemonRuntimeAdapter, "createEngineTurnDetector" | "latestTranscriptMtime" | "defaultTaskVendor">,
  bus: DaemonEventBus,
  tickMs: number = DEFAULT_TRANSCRIPT_ACTIVITY_TICK_MS,
  hasSubscribers?: () => boolean,
): () => void {
  const collector = new TranscriptActivityCollector(orch, bus, {
    hasSubscribers,
    createDetector: runtime.createEngineTurnDetector,
    defaultVendor: runtime.defaultTaskVendor,
    run: async (path, vendor, detector, signal) => {
      const { marker, mtimeMs } = await detector.latestActivity(path)
      const resolvedMtime = detector.supportsCompletionMarkers()
        ? mtimeMs
        : await runtime.latestTranscriptMtime(vendor, path)
      void signal
      return { mtimeMs: resolvedMtime, completionId: marker?.id ?? null, completionAt: marker?.timestampMs ?? 0 }
    },
  })
  return startTicker({
    name: "transcript-activity-collector",
    tickMs,
    immediate: true,
    run: () => collector.tick(),
    onStop: () => collector.stop(),
  })
}
