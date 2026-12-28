import type { ModRuntime } from "../../mods/runtime.ts"
import type { ObservedLanguage } from "../../prompts/observed-language.ts"
import type { DispatchRunnability } from "../automations/automation-dispatch.ts"
import type { TaskActivityState } from "../contracts/attention-contracts.ts"
import type { DaemonOrchestrator, DaemonTask, EngineQuotaUsage } from "../contracts/contracts.ts"
import { refusedAtMenu } from "../contracts/protocol.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { ptyScopeFor } from "../pty/pty-alias.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import type { AttentionInboxStore } from "../stores/attention-inbox.ts"
import { InflightClaims } from "../stores/inflight-claims.ts"
import { messageResetAt } from "./quota-message.ts"
import type { QuotaUsageCache } from "./quota-usage-cache.ts"

export function quotaResumeContinuePrompt(language: ObservedLanguage | undefined): string {
  return language === "zh"
    ? "从中断的地方继续这个任务。上面的对话记录里已经完成的工作不要重做。"
    : "Continue the task from where it stopped. The transcript above shows the work already completed — do not redo it."
}

export const DEFAULT_QUOTA_RESUME_TICK_MS = 60_000

export function dueQuotaResumes(tasks: readonly DaemonTask[], nowMs: number): DaemonTask[] {
  return tasks.filter((task) => {
    if (!task.quotaResume || !task.worktreePath) return false
    if (task.deletion) return false
    const at = Date.parse(task.quotaResume.resumeAt)
    return Number.isFinite(at) && at <= nowMs
  })
}

export function quotaWaitingTasks(
  tasks: readonly DaemonTask[],
  entryOf: (
    taskId: string,
  ) => { readonly state: TaskActivityState; readonly detail?: { readonly failure?: string } } | undefined,
): DaemonTask[] {
  return tasks.filter((task) => {
    if (!task.worktreePath || task.deletion) return false
    if (task.quotaResume) return true
    const entry = entryOf(task.id)
    return entry?.state === "rate_limited" && entry.detail?.failure !== "billing"
  })
}

export type QuotaResumeOutcome =
  | { readonly taskId: string; readonly status: "resumed" }
  | { readonly taskId: string; readonly status: "not-delivered" }
  | { readonly taskId: string; readonly status: "declined"; readonly reason: string }

export function exhaustedResetAtMs(usage: EngineQuotaUsage, nowMs: number): number | null {
  if (usage.via && usage.accounts?.some((a) => a.unread)) return null
  const candidates = usage.windows
    .filter((w) => w.percent >= 100 && w.resetsAt != null && w.resetsAt > nowMs)
    .map((w) => w.resetsAt as number)
  return candidates.length > 0 ? Math.min(...candidates) : null
}

export async function scheduleQuotaResume(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  cache: QuotaUsageCache,
  taskId: string,
  now: () => number = Date.now,
  mods?: () => Pick<ModRuntime, "handleUiReport"> | null,
  note?: string,
): Promise<void> {
  const task = orch.getTask(taskId)
  if (!task || !task.worktreePath || task.deletion) return

  let resetAtMs = note ? messageResetAt(note, now()) : null
  if (resetAtMs === null) {
    const usage = await cache.get(task.vendor ?? runtime.defaultTaskVendor, 0)
    resetAtMs = usage ? exhaustedResetAtMs(usage, now()) : null
  }
  if (resetAtMs == null) return

  const resumeAt = new Date(resetAtMs).toISOString()
  await orch.setQuotaResume(taskId, {
    resumeAt,
    requestedAt: new Date(now()).toISOString(),
  })
  logDaemonInfo("quota-resume", `armed task=${taskId} resumeAt=${resumeAt}`)
  mods?.()?.handleUiReport({
    kind: "quota.exhausted",
    taskId,
    detail: { vendor: task.vendor ?? runtime.defaultTaskVendor, resumeAt },
  })
}

export async function resumeQuotaTask(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  task: DaemonTask,
  claims: InflightClaims,
  mods?: () => Pick<ModRuntime, "handleUiReport"> | null,
  runnability?: Pick<DispatchRunnability, "check">,
  onMenu?: (task: DaemonTask, err: Error) => Promise<void>,
): Promise<QuotaResumeOutcome> {
  if (claims.isClaimed(task.id, null)) return { taskId: task.id, status: "declined", reason: "busy" }
  const verdict = runnability?.check(task.id, null, ["quota"])
  if (verdict && !verdict.run) {
    if (verdict.reason !== "awaiting-permission") await orch.setQuotaResume(task.id, null)
    logDaemonInfo("quota-resume", `declined task=${task.id} reason=${verdict.reason}`)
    return { taskId: task.id, status: "declined", reason: verdict.reason }
  }
  const claimId = claims.claim(task.id, null)
  let delivered = false
  try {
    await orch.setQuotaResume(task.id, null)
    delivered = await runtime.deliverPromptToLiveEngine(
      {
        id: task.id,
        vendor: task.vendor,
        command: task.command,
        worktreePath: task.worktreePath,
        scope: ptyScopeFor(orch.listTasks(), task.id),
      },
      quotaResumeContinuePrompt(task.observedLanguage),
    )
    logDaemonInfo("quota-resume", `resume task=${task.id} delivered=${delivered}`)
    mods?.()?.handleUiReport({ kind: "quota.resumed", taskId: task.id, detail: { delivered } })
    return { taskId: task.id, status: delivered ? "resumed" : "not-delivered" }
  } catch (err) {
    if (!refusedAtMenu(err)) throw err
    if (task.quotaResume) await orch.setQuotaResume(task.id, task.quotaResume)
    await onMenu?.(task, err as Error)
    logDaemonInfo("quota-resume", `declined task=${task.id} reason=awaiting-permission`)
    return { taskId: task.id, status: "declined", reason: "awaiting-permission" }
  } finally {
    claims.release(claimId, delivered)
  }
}

export function startQuotaResumeRunner(
  orch: DaemonOrchestrator,
  runtime: DaemonRuntimeAdapter,
  tickMs: number = DEFAULT_QUOTA_RESUME_TICK_MS,
  now: () => number = Date.now,
  mods?: () => Pick<ModRuntime, "handleUiReport"> | null,
  runnability?: DispatchRunnability,
  claims: InflightClaims = new InflightClaims(),
  inbox?: Pick<AttentionInboxStore, "record">,
): ReturnType<typeof startTicker> {
  const told = new Map<string, string | undefined>()
  const tellOnce = async (task: DaemonTask, err: Error) => {
    if (!inbox || told.get(task.id) === task.quotaResume?.resumeAt) return
    told.set(task.id, task.quotaResume?.resumeAt)
    const { tabIds } = (err as Error & { data?: { tabIds?: readonly string[] } }).data ?? {}
    await inbox.record(task.id, "awaiting-input", { waiting: "input", note: err.message }, tabIds?.[0] ?? null)
  }
  return startTicker({
    name: "quota-resume",
    tickMs,
    run: async () => {
      for (const task of dueQuotaResumes(orch.listTasks(), now())) {
        if (runtime.quotaEnabled?.(task.vendor ?? runtime.defaultTaskVendor) === false) {
          await orch.setQuotaResume(task.id, null)
          continue
        }
        await resumeQuotaTask(orch, runtime, task, claims, mods, runnability, tellOnce).catch((err) =>
          logDaemonError("quota-resume", err),
        )
      }
    },
  })
}
