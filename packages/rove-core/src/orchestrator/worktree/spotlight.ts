import fs from "node:fs"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type {
  SpotlightController,
  SpotlightDisableResult,
  SpotlightEnableResult,
  SpotlightRecord,
  SpotlightStatusResult,
  SpotlightTarget,
} from "@sma1lboy/rove-daemon/daemon/contracts/spotlight-contracts.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import type { CheckpointDeps } from "./checkpoint.ts"
import { canonicalize } from "./paths.ts"
import {
  SPOTLIGHT_BASELINE_REF,
  SpotlightError,
  type SpotlightErrorCode,
  allPathsIgnored,
  applyTree,
  assertSafeWorkTree,
  baselineTreeOf,
  defaultSpotlightDeps,
  headCommit,
  restoreMainRepo,
  snapshotWorkTree,
  writeBaselineRef,
} from "./spotlight-git.ts"

export { SPOTLIGHT_BASELINE_REF, SpotlightError, type SpotlightErrorCode }

export const DEFAULT_SPOTLIGHT_DEBOUNCE_MS = 300

export interface SpotlightWatchHandle {
  close(): void
}

export type SpotlightWatchFactory = (
  dir: string,
  onEvent: (filename: string | null) => void,
  onError: (err: unknown) => void,
) => SpotlightWatchHandle

export interface SpotlightManagerOptions {
  readonly deps?: CheckpointDeps
  readonly exec?: ExecHost
  readonly debounceMs?: number
  readonly now?: () => Date
  readonly watch?: SpotlightWatchFactory
  readonly log?: (line: string) => void
  readonly logError?: (err: unknown) => void
  readonly onStateChange?: () => void
}

interface ActiveSpotlightSession {
  readonly taskId: string
  readonly workspaceTaskId: string
  readonly repo: string
  readonly worktreePath: string
  readonly branch: string
  readonly baseHead: string
  readonly baseTree: string
  readonly baselineRef: string
  readonly startedAt: string
  lastTree: string
  lastSyncedAt: string
  syncCount: number
  uncaptured: readonly string[]
  lastError?: string
  stopping: boolean
  watcher: SpotlightWatchHandle | null
  debounceTimer: ReturnType<typeof setTimeout> | null
  pendingPaths: Set<string>
  sawUnknown: boolean
}

function defaultWatch(
  dir: string,
  onEvent: (filename: string | null) => void,
  onError: (err: unknown) => void,
): SpotlightWatchHandle {
  const watcher = fs.watch(dir, { recursive: true }, (_event, filename) => {
    onEvent(typeof filename === "string" && filename.length > 0 ? filename : null)
  })
  watcher.on("error", onError)
  watcher.unref?.()
  return {
    close() {
      watcher.close()
    },
  }
}

function isGitMetaPath(rel: string): boolean {
  return rel
    .replaceAll("\\", "/")
    .split("/")
    .some((segment) => segment === ".git")
}

function toRecord(session: ActiveSpotlightSession): SpotlightRecord {
  return {
    taskId: session.taskId,
    workspaceTaskId: session.workspaceTaskId,
    repo: session.repo,
    worktreePath: session.worktreePath,
    branch: session.branch,
    baseHead: session.baseHead,
    baselineRef: session.baselineRef,
    startedAt: session.startedAt,
    lastSyncedAt: session.lastSyncedAt,
    syncCount: session.syncCount,
    uncaptured: session.uncaptured,
    ...(session.lastError ? { lastError: session.lastError } : {}),
  }
}

export class SpotlightManager implements SpotlightController {
  private readonly deps: CheckpointDeps
  private readonly exec: ExecHost
  private readonly debounceMs: number
  private readonly now: () => Date
  private readonly watchFactory: SpotlightWatchFactory
  private readonly log?: (line: string) => void
  private readonly logError?: (err: unknown) => void
  private readonly onStateChange?: () => void
  private readonly active = new Map<string, ActiveSpotlightSession>()
  private readonly queues = new Map<string, Promise<unknown>>()

  constructor(options: SpotlightManagerOptions = {}) {
    this.deps = options.deps ?? defaultSpotlightDeps
    this.exec = options.exec ?? new LocalExecHost()
    this.debounceMs = options.debounceMs ?? DEFAULT_SPOTLIGHT_DEBOUNCE_MS
    this.now = options.now ?? (() => new Date())
    this.watchFactory = options.watch ?? defaultWatch
    this.log = options.log
    this.logError = options.logError
    this.onStateChange = options.onStateChange
  }

  hasActive(): boolean {
    return this.active.size > 0
  }

  status(filter?: { readonly repo?: string; readonly taskId?: string }): SpotlightStatusResult {
    const all = [...this.active.values()].map(toRecord)
    if (filter?.taskId) {
      const match = all.find((s) => s.taskId === filter.taskId || s.workspaceTaskId === filter.taskId) ?? null
      return { active: match !== null, spotlight: match, spotlights: match ? [match] : [] }
    }
    if (filter?.repo) {
      const targetRepo = canonicalize(filter.repo)
      const match = all.find((s) => samePath(s.repo, targetRepo)) ?? null
      return { active: match !== null, spotlight: match, spotlights: match ? [match] : [] }
    }
    return { active: all.length > 0, spotlight: all.length === 1 ? (all[0] ?? null) : null, spotlights: all }
  }

  async enable(target: SpotlightTarget): Promise<SpotlightEnableResult> {
    const repoPath = canonicalize(target.repo)
    const worktreePath = canonicalize(target.worktreePath)
    if (samePath(repoPath, worktreePath)) {
      throw new SpotlightError("SPOTLIGHT_UNSUPPORTED", `task ${target.taskId} already runs in the main repo checkout`)
    }
    return this.enqueue(repoPath, async () => {
      const existing = this.active.get(repoPath)
      if (existing) {
        if (existing.workspaceTaskId === target.workspaceTaskId) {
          await this.syncSession(existing)
          return { active: true, alreadyActive: true, spotlight: toRecord(existing) }
        }
        throw new SpotlightError(
          "SPOTLIGHT_ACTIVE",
          `main repo ${repoPath} is already spotlighted by task ${existing.taskId} (${existing.branch}); disable it first with \`rove api spotlight --off --repo ${repoPath}\``,
        )
      }

      const mainInfo = await assertSafeWorkTree(this.deps, this.exec, repoPath)
      const wtInfo = await assertSafeWorkTree(this.deps, this.exec, worktreePath)
      if (!samePath(mainInfo.commonDir, wtInfo.commonDir)) {
        throw new SpotlightError(
          "SPOTLIGHT_REFUSED",
          `worktree ${worktreePath} does not share a git repository with ${repoPath}`,
        )
      }

      const dirty = await this.deps.runGit(this.exec, ["status", "--porcelain"], {
        cwd: repoPath,
        allowFail: true,
        readOnly: true,
      })
      if (dirty.exitCode !== 0) {
        throw new SpotlightError("SPOTLIGHT_FAILED", `git status failed in ${repoPath}: ${dirty.stderr.trim()}`)
      }
      if (dirty.stdout.trim()) {
        const hasBaseline = await baselineTreeOf(this.deps, this.exec, repoPath)
        const recovery = hasBaseline
          ? ` (a leftover baseline ref ${SPOTLIGHT_BASELINE_REF} exists; run \`rove api spotlight --off --repo ${repoPath}\` to restore it)`
          : ""
        throw new SpotlightError(
          "SPOTLIGHT_DIRTY_BASE",
          `main repo ${repoPath} has uncommitted or untracked changes; commit or clean them before enabling spotlight${recovery}`,
        )
      }

      const baseHead = await headCommit(this.deps, this.exec, repoPath)
      if (!baseHead) {
        throw new SpotlightError("SPOTLIGHT_REFUSED", `main repo ${repoPath} has no HEAD commit`)
      }
      const { tree: baseTree } = await snapshotWorkTree(this.deps, this.exec, repoPath, baseHead)
      const startedAt = this.now().toISOString()
      await writeBaselineRef(this.deps, this.exec, repoPath, baseTree, baseHead, target.workspaceTaskId, startedAt)

      try {
        const wtHead = await headCommit(this.deps, this.exec, worktreePath)
        const { tree: wtTree, uncaptured } = await snapshotWorkTree(this.deps, this.exec, worktreePath, wtHead)
        await applyTree(this.deps, this.exec, repoPath, baseTree, wtTree)

        const session: ActiveSpotlightSession = {
          taskId: target.taskId,
          workspaceTaskId: target.workspaceTaskId,
          repo: repoPath,
          worktreePath,
          branch: target.branch,
          baseHead,
          baseTree,
          baselineRef: SPOTLIGHT_BASELINE_REF,
          startedAt,
          lastTree: wtTree,
          lastSyncedAt: startedAt,
          syncCount: 1,
          uncaptured,
          stopping: false,
          watcher: null,
          debounceTimer: null,
          pendingPaths: new Set(),
          sawUnknown: false,
        }
        this.attachWatcher(session)
        this.active.set(repoPath, session)
        this.onStateChange?.()
        this.log?.(`enabled spotlight for task ${target.taskId} (${worktreePath} -> ${repoPath})`)
        return { active: true, alreadyActive: false, spotlight: toRecord(session) }
      } catch (err) {
        await restoreMainRepo(this.deps, this.exec, repoPath, baseTree, SPOTLIGHT_BASELINE_REF).catch((rollbackErr) =>
          this.logError?.(rollbackErr),
        )
        throw err
      }
    })
  }

  async disable(filter?: { readonly repo?: string; readonly taskId?: string }): Promise<SpotlightDisableResult> {
    const match = this.findSession(filter)
    if (match) return this.stopSession(match)

    if (filter?.repo) {
      const repoPath = canonicalize(filter.repo)
      return this.enqueue(repoPath, async () => {
        const activeAgain = this.active.get(repoPath)
        if (activeAgain) return this.teardownSession(activeAgain)
        const baselineTree = await baselineTreeOf(this.deps, this.exec, repoPath)
        if (!baselineTree) {
          return { active: false, stopped: false, restored: false, spotlight: null }
        }
        await restoreMainRepo(this.deps, this.exec, repoPath, baselineTree, SPOTLIGHT_BASELINE_REF)
        this.log?.(`recovered and restored main repo ${repoPath} from ${SPOTLIGHT_BASELINE_REF}`)
        return { active: false, stopped: true, restored: true, recovered: true, spotlight: null }
      })
    }

    return { active: false, stopped: false, restored: false, spotlight: null }
  }

  async stopForTask(taskId: string): Promise<boolean> {
    const matches = [...this.active.values()].filter((s) => s.taskId === taskId || s.workspaceTaskId === taskId)
    let stopped = false
    for (const session of matches) {
      const res = await this.stopSession(session)
      if (res.stopped) stopped = true
    }
    return stopped
  }

  async stopForWorktree(worktreePath: string): Promise<boolean> {
    const target = canonicalize(worktreePath)
    const matches = [...this.active.values()].filter((s) => samePath(s.worktreePath, target))
    let stopped = false
    for (const session of matches) {
      const res = await this.stopSession(session)
      if (res.stopped) stopped = true
    }
    return stopped
  }

  async closeAll(): Promise<void> {
    const sessions = [...this.active.values()]
    for (const session of sessions) this.disarmWatcher(session)
    await Promise.allSettled(
      sessions.map((session) =>
        this.stopSession(session).catch((err) => {
          this.logError?.(err)
        }),
      ),
    )
  }

  private findSession(filter?: { readonly repo?: string; readonly taskId?: string }): ActiveSpotlightSession | null {
    if (filter?.taskId) {
      return (
        [...this.active.values()].find((s) => s.taskId === filter.taskId || s.workspaceTaskId === filter.taskId) ?? null
      )
    }
    if (filter?.repo) {
      const repoPath = canonicalize(filter.repo)
      return this.active.get(repoPath) ?? null
    }
    if (this.active.size === 0) return null
    if (this.active.size === 1) return [...this.active.values()][0] ?? null
    throw new SpotlightError(
      "SPOTLIGHT_AMBIGUOUS",
      `multiple repositories have active spotlights (${[...this.active.keys()].join(", ")}); pass --repo or --task-id`,
    )
  }

  private disarmWatcher(session: ActiveSpotlightSession): void {
    session.stopping = true
    if (session.debounceTimer) {
      clearTimeout(session.debounceTimer)
      session.debounceTimer = null
    }
    if (session.watcher) {
      try {
        session.watcher.close()
      } catch (err) {
        this.logError?.(err)
      }
      session.watcher = null
    }
  }

  private stopSession(session: ActiveSpotlightSession): Promise<SpotlightDisableResult> {
    this.disarmWatcher(session)
    return this.enqueue(session.repo, () => this.teardownSession(session))
  }

  private async teardownSession(session: ActiveSpotlightSession): Promise<SpotlightDisableResult> {
    if (this.active.get(session.repo) !== session) {
      return { active: false, stopped: false, restored: false, spotlight: null }
    }
    this.disarmWatcher(session)
    await restoreMainRepo(this.deps, this.exec, session.repo, session.baseTree, session.baselineRef)
    this.active.delete(session.repo)
    this.onStateChange?.()
    this.log?.(`disabled spotlight for task ${session.taskId} (${session.repo} restored)`)
    return { active: false, stopped: true, restored: true, spotlight: toRecord(session) }
  }

  private attachWatcher(session: ActiveSpotlightSession): void {
    const schedule = (filename: string | null): void => {
      if (session.stopping) return
      if (filename !== null) {
        if (isGitMetaPath(filename)) return
        session.pendingPaths.add(filename)
      } else {
        session.sawUnknown = true
      }
      if (session.debounceTimer) clearTimeout(session.debounceTimer)
      session.debounceTimer = setTimeout(() => {
        session.debounceTimer = null
        if (session.stopping) return
        const paths = [...session.pendingPaths]
        const sawUnknown = session.sawUnknown
        session.pendingPaths.clear()
        session.sawUnknown = false
        void this.enqueue(session.repo, async () => {
          if (session.stopping || this.active.get(session.repo) !== session) return
          if (
            !sawUnknown &&
            paths.length > 0 &&
            (await allPathsIgnored(this.deps, this.exec, session.worktreePath, paths))
          ) {
            return
          }
          await this.syncSession(session)
        }).catch((err) => {
          session.lastError = err instanceof Error ? err.message : String(err)
          this.logError?.(err)
        })
      }, this.debounceMs)
      session.debounceTimer.unref?.()
    }

    session.watcher = this.watchFactory(session.worktreePath, schedule, (err) => {
      session.lastError = err instanceof Error ? err.message : String(err)
      this.logError?.(err)
    })
  }

  private async syncSession(session: ActiveSpotlightSession): Promise<void> {
    if (session.stopping) return
    await assertSafeWorkTree(this.deps, this.exec, session.worktreePath)
    await assertSafeWorkTree(this.deps, this.exec, session.repo)
    const wtHead = await headCommit(this.deps, this.exec, session.worktreePath)
    const { tree: nextTree, uncaptured } = await snapshotWorkTree(this.deps, this.exec, session.worktreePath, wtHead)
    session.uncaptured = uncaptured
    session.lastError = undefined
    if (nextTree === session.lastTree) return
    await applyTree(this.deps, this.exec, session.repo, session.lastTree, nextTree)
    session.lastTree = nextTree
    session.lastSyncedAt = this.now().toISOString()
    session.syncCount++
  }

  private enqueue<T>(key: string, job: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(key) ?? Promise.resolve()).then(job, job)
    const tail = result.catch(() => undefined)
    this.queues.set(key, tail)
    void tail.then(() => {
      if (this.queues.get(key) === tail) this.queues.delete(key)
    })
    return result
  }
}
