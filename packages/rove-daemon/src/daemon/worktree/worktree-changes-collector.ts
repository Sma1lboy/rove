import type { DaemonTask as Task, WorktreeChanges } from "../contracts/contracts.ts"
import type { WorktreeChangesPayload } from "../contracts/protocol.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { type PollCadenceConfig, type PollScheduleState, maybeStartScheduledRun } from "../runtime/poll-scheduling.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import { type WorktreeFileWatch, createWorktreeFileWatch } from "./worktree-file-watch.ts"
import { runGitStatus } from "./worktree-status-runner.ts"
export { runGitStatus, parseAheadBehind, countPorcelain, type AheadBehind } from "./worktree-status-runner.ts"
import { type SharedMtimes, outsideGit, worktreeFingerprint } from "./worktree-probe.ts"

const EMPTY_PATHS: ReadonlySet<string> = new Set<string>()

function isRemoteRepoKey(value: string): boolean {
  return value.startsWith("ssh://")
}

function sameWorktreeChanges(a: WorktreeChanges, b: WorktreeChanges): boolean {
  return (
    a.added === b.added && a.deleted === b.deleted && a.behind === b.behind && a.ahead === b.ahead && a.head === b.head
  )
}

export const DEFAULT_WORKTREE_CHANGES_TICK_MS = 2_000
export const WORKTREE_CHANGES_CONCURRENCY = 4
export const WORKTREE_CHANGES_TIMEOUT_MS = 4_000
export const WORKTREE_CHANGES_SLOW_RETRY_MS = 60_000
export const WORKTREE_CHANGES_MIN_INTERVAL_MS = 1_500
export const WORKTREE_CHANGES_QUIET_INTERVAL_MS = 60_000
export const WORKTREE_CHANGES_QUIET_MAX_MS = 10 * 60_000
export const WORKTREE_CHANGES_BUSY_INTERVAL_MS = 5_000

export interface TaskLister {
  listTasks(): readonly Task[]
}

export type WorktreeStatusRunner = (
  worktreePath: string,
  signal: AbortSignal,
  baseRef?: string,
) => Promise<WorktreeChanges>

export function trackedWorktreePaths(tasks: readonly Task[]): Map<string, string | undefined> {
  const paths = new Map<string, string | undefined>()
  for (const task of tasks) {
    if (task.archived) continue
    for (const repo of [task, ...(task.extraRepos ?? [])]) {
      if (!repo.worktreePath) continue
      if (isRemoteRepoKey(repo.repo) || isRemoteRepoKey(repo.worktreePath)) continue
      if (paths.get(repo.worktreePath) === undefined) paths.set(repo.worktreePath, repo.baseRef)
    }
  }
  return paths
}

const UNREADABLE = Symbol("worktree-changes-unreadable")
const NO_REPO = Symbol("worktree-changes-no-repo")
export const WORKTREE_CHANGES_PUBLISH_DELAY_MS = 250

interface CollectorEntry extends PollScheduleState {
  value?: WorktreeChanges | typeof UNREADABLE | typeof NO_REPO
  probe?: string | null
  quietUntil?: number
  quietMs?: number
  startedAt?: number
  wasBusy?: boolean
}

export interface WorktreeChangesCollectorOptions {
  readonly publishDelayMs?: number
  readonly cadence?: PollCadenceConfig
  readonly run?: WorktreeStatusRunner
  readonly hasSubscribers?: () => boolean
  readonly activeTaskIds?: () => Iterable<string>
  readonly quietIntervalMs?: number
  readonly quietMaxMs?: number
  readonly busyIntervalMs?: number
  readonly probe?: (worktreePath: string, baseRef?: string) => string | null
  readonly files?: WorktreeFileWatch
}

export class WorktreeChangesCollector {
  private readonly entries = new Map<string, CollectorEntry>()
  private stopped = false
  private readonly queued = new Map<string, { baseRef?: string; busy: boolean }>()
  private active = 0
  private readonly activePaths = new Set<string>()
  private drainHandle: ReturnType<typeof setImmediate> | undefined
  private publishTimer: ReturnType<typeof setTimeout> | undefined
  private readonly controllers = new Set<AbortController>()
  private readonly sharedMtimes: SharedMtimes = new Map()

  constructor(
    private readonly orch: TaskLister,
    private readonly bus: DaemonEventBus,
    private readonly options: WorktreeChangesCollectorOptions = {},
  ) {}

  tick(): void {
    if (this.stopped) return
    if (this.options.hasSubscribers && !this.options.hasSubscribers()) return
    try {
      this.sharedMtimes.clear()
      const tasks = this.orch.listTasks()
      const tracked = trackedWorktreePaths(tasks)
      let pruned = false
      for (const path of this.entries.keys()) {
        if (tracked.has(path)) continue
        const entry = this.entries.get(path)
        if (entry?.value) pruned = true
        this.entries.delete(path)
        this.queued.delete(path)
      }
      for (const path of this.queued.keys()) if (!tracked.has(path)) this.queued.delete(path)
      if (pruned) this.publish()
      this.options.files?.retain(tracked)
      const busy = this.busyPaths(tasks)
      for (const [path, baseRef] of tracked) {
        if (!this.entries.get(path)?.inFlight) this.queued.set(path, { baseRef, busy: busy.has(path) })
      }
      this.drain()
    } catch (err) {
      logDaemonError("worktree-changes", err)
    }
  }

  stop(): void {
    this.stopped = true
    this.options.files?.close()
    this.queued.clear()
    if (this.drainHandle) clearImmediate(this.drainHandle)
    if (this.publishTimer) clearTimeout(this.publishTimer)
    for (const controller of this.controllers) controller.abort()
  }

  private drain(): void {
    if (this.stopped || this.options.hasSubscribers?.() === false) return
    const limit = WORKTREE_CHANGES_CONCURRENCY
    for (const [path, demand] of this.queued) {
      if (this.active >= limit) break
      if (this.activePaths.has(path)) continue
      this.queued.delete(path)
      try {
        this.maybeCollect(path, demand.baseRef, demand.busy)
      } catch (err) {
        logDaemonError("worktree-changes", err)
      }
    }
  }

  private runFinished(path: string): void {
    this.active--
    this.activePaths.delete(path)
    if (this.stopped || this.drainHandle) return
    this.drainHandle = setImmediate(() => {
      this.drainHandle = undefined
      this.drain()
    })
  }

  private busyPaths(tasks: readonly Task[]): ReadonlySet<string> {
    const ids = this.options.activeTaskIds?.()
    if (!ids) return EMPTY_PATHS
    const active = new Set(ids)
    if (active.size === 0) return EMPTY_PATHS
    const paths = new Set<string>()
    for (const task of tasks) {
      if (!active.has(task.id)) continue
      for (const repo of [task, ...(task.extraRepos ?? [])]) if (repo.worktreePath) paths.add(repo.worktreePath)
    }
    return paths
  }

  private maybeCollect(worktreePath: string, baseRef?: string, busy = false): void {
    let entry = this.entries.get(worktreePath)
    if (!entry) {
      entry = { inFlight: false, nextAllowedAt: 0 }
      this.entries.set(worktreePath, entry)
    }
    const wasNoRepo = entry.value === NO_REPO
    if (wasNoRepo && outsideGit(worktreePath)) return
    const now = Date.now()
    const probe = this.options.probe
      ? this.options.probe(worktreePath, baseRef)
      : worktreeFingerprint(worktreePath, baseRef, this.sharedMtimes)
    const quietIntervalMs = this.options.quietIntervalMs ?? WORKTREE_CHANGES_QUIET_INTERVAL_MS
    const moved = wasNoRepo || probe !== entry.probe || (entry.wasBusy === true && !busy)
    if (!moved) {
      const busyMs = this.options.busyIntervalMs ?? WORKTREE_CHANGES_BUSY_INTERVAL_MS
      const unchanged = busy && probe !== null && this.options.files?.unchanged(worktreePath) === true
      if (now < (busy && !unchanged ? (entry.startedAt ?? 0) + busyMs : (entry.quietUntil ?? 0))) return
    }
    if (moved || busy) entry.quietMs = quietIntervalMs
    const cadence = this.options.cadence ?? {
      timeoutMs: WORKTREE_CHANGES_TIMEOUT_MS,
      slowRetryMs: WORKTREE_CHANGES_SLOW_RETRY_MS,
      minIntervalMs: WORKTREE_CHANGES_MIN_INTERVAL_MS,
    }
    const run = this.options.run ?? runGitStatus
    maybeStartScheduledRun(
      entry,
      cadence,
      (signal) => {
        entry.probe = probe
        this.options.files?.markRead(worktreePath)
        entry.wasBusy = busy
        entry.startedAt = Date.now()
        entry.quietUntil = entry.startedAt + (entry.quietMs ?? quietIntervalMs)
        this.active++
        this.activePaths.add(worktreePath)
        const controller = new AbortController()
        this.controllers.add(controller)
        const abort = () => controller.abort()
        signal.addEventListener("abort", abort, { once: true })
        return (async () => {
          try {
            return await run(worktreePath, controller.signal, baseRef)
          } catch {
            return outsideGit(worktreePath) ? NO_REPO : UNREADABLE
          } finally {
            signal.removeEventListener("abort", abort)
            this.controllers.delete(controller)
            this.runFinished(worktreePath)
          }
        })()
      },
      (value) => {
        if (this.stopped) return
        if (this.entries.get(worktreePath) !== entry) return
        const unchanged =
          entry.value === value ||
          (value === UNREADABLE && entry.value !== undefined && entry.value !== NO_REPO) ||
          (typeof entry.value === "object" && typeof value === "object" && sameWorktreeChanges(entry.value, value))
        const maxMs = this.options.quietMaxMs ?? WORKTREE_CHANGES_QUIET_MAX_MS
        entry.quietMs = unchanged ? Math.min((entry.quietMs ?? quietIntervalMs) * 2, maxMs) : quietIntervalMs
        if (unchanged) return
        entry.value = value
        this.publish()
      },
    )
  }

  private publish(): void {
    if (this.publishTimer || this.stopped) return
    this.publishTimer = setTimeout(() => {
      this.publishTimer = undefined
      if (!this.stopped) this.publishNow()
    }, this.options.publishDelayMs ?? WORKTREE_CHANGES_PUBLISH_DELAY_MS)
  }

  private publishNow(): void {
    const changes: WorktreeChangesPayload["changes"] = {}
    const unreadable: string[] = []
    const noRepo: string[] = []
    for (const [path, entry] of this.entries) {
      if (entry.value === NO_REPO) noRepo.push(path)
      if (typeof entry.value === "symbol") unreadable.push(path)
      else if (entry.value) changes[path] = entry.value
    }
    this.bus.publish("worktree.changes", {
      changes,
      ...(unreadable.length > 0 ? { unreadable } : {}),
      ...(noRepo.length > 0 ? { noRepo } : {}),
    })
  }
}

export function startWorktreeChangesCollector(
  orch: TaskLister,
  runtime: Pick<DaemonRuntimeAdapter, "runWorktreeStatus">,
  bus: DaemonEventBus,
  tickMs: number = DEFAULT_WORKTREE_CHANGES_TICK_MS,
  hasSubscribers?: () => boolean,
  activeTaskIds?: () => Iterable<string>,
): () => void {
  const collector = new WorktreeChangesCollector(orch, bus, {
    hasSubscribers,
    run: runtime.runWorktreeStatus,
    ...(activeTaskIds ? { activeTaskIds } : {}),
    ...(process.platform === "darwin" ? { files: createWorktreeFileWatch() } : {}),
  })
  return startTicker({
    name: "worktree-changes-collector",
    tickMs,
    immediate: true,
    run: () => collector.tick(),
    onStop: () => collector.stop(),
  })
}
