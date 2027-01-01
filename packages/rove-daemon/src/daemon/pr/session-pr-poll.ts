import type { DaemonOrchestrator, DaemonTask as Task } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { logOncePerChange } from "../infra/log-once.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { PrPollSchedule, PrSettledListener, PrUrlRunner } from "./pr-status-collector.ts"

export function sessionPrKey(taskId: string, url: string): string {
  return `${taskId}::pr::${url}`
}

export function pollableSessionPrs(task: Task): NonNullable<Task["sessionPrs"]> {
  if (!task.sessionPrs?.length) return []
  if (task.repo.startsWith("ssh://") || task.worktreePath?.startsWith("ssh://")) return []
  return task.sessionPrs
}

export interface SessionPrPassContext {
  readonly runtime: Pick<DaemonRuntimeAdapter, "prStatus">
  readonly run: PrUrlRunner
  readonly now: number
  readonly at: string
  readonly schedule: PrPollSchedule
  readonly cfg: unknown
  readonly rand?: () => number
  readonly onSettled?: PrSettledListener
}

export function sessionPrJobs(
  orch: DaemonOrchestrator,
  tasks: readonly Task[],
  ctx: SessionPrPassContext,
): Array<() => Promise<string | undefined>> {
  const jobs: Array<() => Promise<string | undefined>> = []
  for (const task of tasks) {
    for (const { url, status } of pollableSessionPrs(task)) {
      if (status?.lifecycle === "merged") continue
      const entry = ctx.schedule.get(sessionPrKey(task.id, url))
      if (entry && ctx.now < entry.nextAllowedAt) continue
      jobs.push(() => pollSessionPr(orch, task.id, url, entry?.failures ?? 0, status?.lifecycle === "closed", ctx))
    }
  }
  return jobs
}

async function pollSessionPr(
  orch: DaemonOrchestrator,
  taskId: string,
  url: string,
  prevFailures: number,
  closed: boolean,
  ctx: SessionPrPassContext,
): Promise<string | undefined> {
  const { runtime, schedule, now, cfg, rand } = ctx
  const key = sessionPrKey(taskId, url)
  try {
    const result = await ctx.run(url, undefined, closed)
    if (result.kind === "error") {
      logOncePerChange(
        `session-pr:${key}`,
        "pr-status-poller",
        `gh pr view failed (${result.error}) for task ${taskId} session PR ${url} — keeping last status, backing off`,
      )
      schedule.set(key, runtime.prStatus.nextPoll({ kind: "error", error: result.error }, prevFailures, now, cfg, rand))
      return undefined
    }
    logOncePerChange(`session-pr:${key}`, "pr-status-poller", undefined)
    const next = result.kind === "pr" ? runtime.prStatus.mapView(result.view, ctx.at) : null
    if (!next) {
      schedule.set(key, runtime.prStatus.nextPoll({ kind: "empty" }, prevFailures, now, cfg, rand))
      return undefined
    }
    const attached = orch.getTask(taskId)?.sessionPrs?.find((p) => p.url === url)
    if (!attached) {
      schedule.delete(key)
      return undefined
    }
    let changed: string | undefined
    if (attached.status?.lastError !== undefined || !runtime.prStatus.sameStatus(attached.status, next)) {
      await orch.setSessionPrStatus(taskId, url, next)
      changed = taskId
    }
    const settled = next.lifecycle === "merged" || next.lifecycle === "closed"
    if (settled) ctx.onSettled?.(taskId, attached.status?.lifecycle !== next.lifecycle)
    schedule.set(key, runtime.prStatus.nextPoll({ kind: "pr", settled }, prevFailures, now, cfg, rand))
    return changed
  } catch (err) {
    logDaemonError("pr-status-poller", err)
    schedule.set(key, runtime.prStatus.nextPoll({ kind: "error", error: "network" }, prevFailures, now, cfg, rand))
    return undefined
  }
}
