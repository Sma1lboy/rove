import { workspaceCapabilities } from "../../workspace.ts"
import type { DaemonOrchestrator, DaemonTask as Task } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { logOncePerChange } from "../infra/log-once.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import { makeGhPrRunners } from "./pr-gh-runner.ts"
import { pollableSessionPrs, sessionPrJobs, sessionPrKey } from "./session-pr-poll.ts"

export interface GhPrView {
  readonly number?: number
  readonly state?: string
  readonly statusCheckRollup?: readonly unknown[]
  readonly [key: string]: unknown
}

export type PrViewErrorKind =
  | "missing-binary"
  | "worktree-missing"
  | "auth"
  | "timeout"
  | "network"
  | "parse"
  | "no-remote"
  | "unknown"

export const DEFAULT_PR_STATUS_POLL_MS = 30_000
export const NO_PR_BACKOFF_MS = 5 * 60_000
export const SETTLED_BACKOFF_MS = 10 * 60_000
export const PR_FAILURE_BASE_MS = DEFAULT_PR_STATUS_POLL_MS
export const PR_FAILURE_CAP_MS = 15 * 60_000
export const NO_REMOTE_BACKOFF_MS = 30 * 60_000
export const PR_POLL_JITTER_RATIO = 0.2
export const PR_POLL_CONCURRENCY = 8

export type PrViewResult =
  | { kind: "pr"; view: GhPrView }
  | { kind: "empty" }
  | { kind: "error"; error: PrViewErrorKind }

export type PrViewRunner = (
  worktreePath: string,
  branch: string,
  pinned?: number,
  pinnedOpen?: boolean,
  resting?: boolean,
) => Promise<PrViewResult>

export type PrUrlRunner = (ref: string, cwd?: string, closed?: boolean) => Promise<PrViewResult>

export function isPrPollable(task: Task): boolean {
  return isRepoPollable(task, task)
}

export function isRepoPollable(task: Task, view: { repo: string; branch: string; worktreePath?: string }): boolean {
  if (!workspaceCapabilities(task).ownsBranch) return false
  if (!view.branch || !view.worktreePath) return false
  if (view.repo.startsWith("ssh://") || view.worktreePath.startsWith("ssh://")) return false
  return true
}

export interface PrPollEntry {
  readonly nextAllowedAt: number
  readonly failures: number
  readonly resting?: boolean
}

export type PrPollSchedule = Map<string, PrPollEntry>

const EXTRA_KEY_SEP = "::"

function pollKey(taskId: string, extraName: string | undefined): string {
  return extraName === undefined ? taskId : `${taskId}${EXTRA_KEY_SEP}${extraName}`
}

export type PrSettledListener = (taskId: string, justNow: boolean) => void

export interface PrStatusPassOptions {
  readonly runtime: Pick<DaemonRuntimeAdapter, "prStatus">
  readonly run: PrViewRunner
  readonly runUrl?: PrUrlRunner
  readonly now: number
  readonly at: string
  readonly schedule: PrPollSchedule
  readonly tickMs?: number
  readonly rand?: () => number
  readonly onSettled?: PrSettledListener
}

async function setPrStaleMarker(
  orch: DaemonOrchestrator,
  taskId: string,
  extraName: string | undefined,
  error: string | undefined,
): Promise<boolean> {
  const row = orch.getTask(taskId)
  const prev = extraName === undefined ? row?.prStatus : row?.extraRepos?.find((e) => e.name === extraName)?.prStatus
  if (!prev || prev.lastError === error) return false
  const { lastError: _cleared, ...rest } = prev
  await orch.setPRStatus(taskId, error === undefined ? rest : { ...rest, lastError: error }, extraName)
  return true
}

interface DuePollItem {
  readonly task: Task
  readonly extraName: string | undefined
  readonly repo: DuePollRepo
  readonly prevFailures: number
  readonly resting: boolean
}

export function prOpen(pr: { readonly lifecycle?: string } | undefined): boolean {
  return pr !== undefined && pr.lifecycle !== "merged" && pr.lifecycle !== "closed"
}

interface PrPollBackoffConfig {
  readonly tickMs: number
  readonly settledMs: number
  readonly noPrMs: number
  readonly noRemoteMs: number
  readonly failureBaseMs: number
  readonly failureCapMs: number
  readonly jitterRatio: number
}

function pruneAndCollectDuePolls(
  tasks: readonly Task[],
  schedule: PrPollSchedule,
  now: number,
  activeTaskId: string | null,
): DuePollItem[] {
  const liveKeys = new Set<string>()
  for (const task of tasks) {
    liveKeys.add(task.id)
    for (const extra of task.extraRepos ?? []) liveKeys.add(pollKey(task.id, extra.name))
    for (const { url } of pollableSessionPrs(task)) liveKeys.add(sessionPrKey(task.id, url))
  }
  for (const key of schedule.keys()) {
    if (!liveKeys.has(key)) schedule.delete(key)
  }
  const due: DuePollItem[] = []
  for (const task of tasks) {
    const repos: Array<{ extraName: string | undefined; repo: DuePollRepo }> = [
      { extraName: undefined, repo: task },
      ...(task.extraRepos ?? []).map((e) => ({ extraName: e.name as string | undefined, repo: e })),
    ]
    for (const { extraName, repo } of repos) {
      const key = pollKey(task.id, extraName)
      if (!isRepoPollable(task, repo)) {
        schedule.delete(key)
        continue
      }
      const entry = schedule.get(key)
      const resting = task.archived === true && task.id !== activeTaskId && !prOpen(repo.prStatus)
      const woke = entry?.resting === true && !resting
      if (entry && !woke && now < entry.nextAllowedAt) continue
      due.push({ task, extraName, repo, prevFailures: entry?.failures ?? 0, resting })
    }
  }
  return due
}

async function pollRepoPrStatus(
  orch: DaemonOrchestrator,
  opts: PrStatusPassOptions,
  cfg: PrPollBackoffConfig,
  item: DuePollItem,
): Promise<string | undefined> {
  const { task, extraName, repo, prevFailures, resting } = item
  const key = pollKey(task.id, extraName)
  const label = extraName === undefined ? task.id : `${task.id} repo ${extraName}`
  try {
    const prev = extraName === undefined ? task.prStatus : task.extraRepos?.find((e) => e.name === extraName)?.prStatus
    const result = await opts.run(repo.worktreePath ?? "", repo.branch, prev?.number, prOpen(prev), resting)
    if (result.kind === "error") {
      logOncePerChange(
        `pr-poll:${key}`,
        "pr-status-poller",
        `gh pr list failed (${result.error}) for task ${label} [${repo.branch}] — keeping last PR status, backing off`,
      )
      const marked = await setPrStaleMarker(orch, task.id, extraName, result.error)
      opts.schedule.set(
        key,
        opts.runtime.prStatus.nextPoll({ kind: "error", error: result.error }, prevFailures, opts.now, cfg, opts.rand),
      )
      return marked ? task.id : undefined
    }
    if (result.kind === "empty") {
      logOncePerChange(`pr-poll:${key}`, "pr-status-poller", undefined)
      const marked = await setPrStaleMarker(orch, task.id, extraName, undefined)
      opts.schedule.set(key, {
        ...opts.runtime.prStatus.nextPoll({ kind: "empty" }, prevFailures, opts.now, cfg, opts.rand),
        resting,
      })
      return marked ? task.id : undefined
    }
    logOncePerChange(`pr-poll:${key}`, "pr-status-poller", undefined)
    const next = opts.runtime.prStatus.mapView(result.view, opts.at)
    const current = orch.getTask(task.id)
    if (!current) {
      opts.schedule.delete(key)
      return undefined
    }
    const currentPr =
      extraName === undefined ? current.prStatus : current.extraRepos?.find((e) => e.name === extraName)?.prStatus
    const wasStale = currentPr?.lastError !== undefined
    let changedId: string | undefined
    if (wasStale || !opts.runtime.prStatus.sameStatus(currentPr, next ?? undefined)) {
      await orch.setPRStatus(task.id, next, extraName)
      changedId = task.id
    }
    const settled = next?.lifecycle === "merged" || next?.lifecycle === "closed"
    if (settled) opts.onSettled?.(task.id, currentPr?.lifecycle !== next.lifecycle)
    opts.schedule.set(
      key,
      opts.runtime.prStatus.nextPoll({ kind: "pr", settled }, prevFailures, opts.now, cfg, opts.rand),
    )
    return changedId
  } catch (err) {
    logDaemonError("pr-status-poller", err)
    const marked = await setPrStaleMarker(orch, task.id, extraName, "network").catch(() => false)
    opts.schedule.set(
      key,
      opts.runtime.prStatus.nextPoll({ kind: "error", error: "network" }, prevFailures, opts.now, cfg, opts.rand),
    )
    return marked ? task.id : undefined
  }
}

export async function runPrStatusPass(orch: DaemonOrchestrator, opts: PrStatusPassOptions): Promise<string[]> {
  const cfg: PrPollBackoffConfig = {
    tickMs: opts.tickMs ?? DEFAULT_PR_STATUS_POLL_MS,
    settledMs: SETTLED_BACKOFF_MS,
    noPrMs: NO_PR_BACKOFF_MS,
    noRemoteMs: NO_REMOTE_BACKOFF_MS,
    failureBaseMs: PR_FAILURE_BASE_MS,
    failureCapMs: PR_FAILURE_CAP_MS,
    jitterRatio: PR_POLL_JITTER_RATIO,
  }
  const tasks = orch.listTasks()
  const due = pruneAndCollectDuePolls(tasks, opts.schedule, opts.now, orch.activeTaskSignal?.()?.() ?? null)
  const sessionJobs = opts.runUrl
    ? sessionPrJobs(orch, tasks, {
        runtime: opts.runtime,
        run: opts.runUrl,
        now: opts.now,
        at: opts.at,
        schedule: opts.schedule,
        cfg,
        rand: opts.rand,
        onSettled: opts.onSettled,
      })
    : []
  const total = due.length + sessionJobs.length
  const slots = new Array<string | undefined>(total)
  let cursor = 0
  const worker = async (): Promise<void> => {
    for (let i = cursor++; i < total; i = cursor++) {
      if (i >= due.length) {
        slots[i] = await sessionJobs[i - due.length]?.()
        continue
      }
      const item = due[i]
      if (item) slots[i] = await pollRepoPrStatus(orch, opts, cfg, item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PR_POLL_CONCURRENCY, total) }, worker))
  return [...new Set(slots.filter((id): id is string => id !== undefined))]
}

interface DuePollRepo {
  readonly repo: string
  readonly branch: string
  readonly worktreePath?: string
  readonly prStatus?: Task["prStatus"]
}

export function startPrStatusPoller(
  orch: DaemonOrchestrator,
  runtime: Pick<DaemonRuntimeAdapter, "prStatus">,
  intervalMs: number = DEFAULT_PR_STATUS_POLL_MS,
  hasSubscribers?: () => boolean,
  run?: PrViewRunner,
  hasWorkingAgent?: () => boolean,
  runUrl?: PrUrlRunner,
  refreshMs?: () => number | undefined,
  onSettled?: PrSettledListener,
): ReturnType<typeof startTicker> {
  const schedule: PrPollSchedule = new Map()
  const gh = makeGhPrRunners(runtime.prStatus.classify, runtime.prStatus.viewFields)
  return startTicker({
    name: "pr-status-poller",
    tickMs: intervalMs,
    ...(hasSubscribers ? { gate: () => hasSubscribers() || (hasWorkingAgent?.() ?? false) } : {}),
    run: () => {
      const cadence = refreshMs?.() ?? intervalMs
      if (cadence <= 0) return undefined
      return runPrStatusPass(orch, {
        runtime,
        run: run ?? gh.run,
        runUrl: runUrl ?? gh.runUrl,
        now: Date.now(),
        at: new Date().toISOString(),
        schedule,
        tickMs: Math.max(cadence, intervalMs),
        onSettled,
      })
    },
  })
}
