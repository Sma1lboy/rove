import type { ModRuntime } from "../../mods/runtime.ts"
import type { ObservedLanguage } from "../../prompts/observed-language.ts"
import type { DispatchRunnability } from "../automations/automation-dispatch.ts"
import { CONTINUE_NOTE, type TaskActivityState } from "../contracts/attention-contracts.ts"
import type { DaemonOrchestrator, DaemonTask, EngineQuotaUsage } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { ptyScopeFor } from "../pty/pty-alias.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import type { AttentionInboxStore } from "../stores/attention-inbox.ts"
import { InflightClaims } from "../stores/inflight-claims.ts"
import { reopenToSend } from "../tasks/reopen-tab.ts"
import { messageResetAt } from "./quota-message.ts"
import type { QuotaUsageCache } from "./quota-usage-cache.ts"

export function quotaResumeContinuePrompt(language: ObservedLanguage | undefined): string {
  const said =
    language === "zh"
      ? "从中断的地方继续这个任务。上面的对话记录里已经完成的工作不要重做。推送、部署、发消息这类操作，重复之前先查一下是不是已经做过。"
      : "Continue the task from where it stopped. The transcript above shows the work already completed — do not redo it. Before you repeat a push, a deploy or a message, check whether it already happened."
  return `${CONTINUE_NOTE} ${said}`
}

export const DEFAULT_QUOTA_RESUME_TICK_MS = 60_000

export function dueQuotaResumes(tasks: readonly DaemonTask[], nowMs: number): DaemonTask[] {
  return tasks.filter((task) => {
    if (!task.quotaResume || !task.worktreePath) return false
    if (task.deletion || task.archived) return false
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
    if (!task.worktreePath || task.deletion || task.archived) return false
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
  tabId?: string,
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
    ...(tabId ? { tabId } : {}),
  })
  logDaemonInfo("quota-resume", `armed task=${taskId} resumeAt=${resumeAt}`)
  mods?.()?.handleUiReport({
    kind: "quota.exhausted",
    taskId,
    detail: { vendor: task.vendor ?? runtime.defaultTaskVendor, resumeAt },
  })
}

export interface QuotaResumeDeps {
  readonly orch: DaemonOrchestrator
  readonly runtime: DaemonRuntimeAdapter
  readonly claims: InflightClaims
  readonly socketPath?: string
  readonly inbox?: Pick<AttentionInboxStore, "record" | "recordInterrupted" | "snapshot" | "held">
  readonly mods?: () => Pick<ModRuntime, "handleUiReport"> | null
  readonly runnability?: Pick<DispatchRunnability, "check">
  readonly onMenu?: (task: DaemonTask, tabId: string | undefined, menu: MenuEnding) => Promise<void>
  readonly now?: () => number
}

interface MenuEnding {
  readonly kind: "menu"
  readonly note?: string
  readonly justOpened: boolean
}

type Ending = { readonly kind: "delivered" | "moved-on" | "ended" | "stranded" } | MenuEnding

function waitingTab(deps: QuotaResumeDeps, task: DaemonTask): string | undefined {
  if (task.quotaResume?.tabId) return task.quotaResume.tabId
  const item = deps.inbox?.snapshot().findLast((row) => row.taskId === task.id && row.state === "rate_limited")
  return item?.tabId ?? undefined
}

async function continueWaiting(
  deps: QuotaResumeDeps,
  task: DaemonTask,
  tabId: string | undefined,
  limitedAt: string,
  stillWaiting: () => boolean,
): Promise<Ending> {
  const { orch, runtime } = deps
  const target = {
    id: task.id,
    vendor: task.vendor,
    command: task.command,
    worktreePath: task.worktreePath,
    scope: ptyScopeFor(orch.listTasks(), task.id),
  }
  const text = quotaResumeContinuePrompt(task.observedLanguage)
  const hold = () => (stillWaiting() ? null : ("busy" as const))
  const send = () =>
    tabId
      ? runtime.deliverPromptToLiveEngineTabDetailed({ ...target, tabId, once: `quota-${limitedAt}`, hold }, text)
      : runtime.deliverPromptToLiveEngineDetailed(target, text)
  let result = await send()
  let justOpened = false
  if (result.outcome === "no-engine" || result.outcome === "no-session") {
    if (task.status === "done" || task.status === "canceled") return { kind: "ended" }
    if (!tabId) return { kind: "stranded" }
    const blocked = await reopenToSend(runtime, deps.socketPath, task.id, tabId, Date.parse(limitedAt))
    justOpened = true
    if (!stillWaiting()) return { kind: "moved-on" }
    if (blocked?.reason === "closed" || blocked?.reason === "archived") return { kind: "ended" }
    if (blocked?.reason === "menu") return { kind: "menu", note: blocked.detail, justOpened }
    if (blocked) return { kind: "stranded" }
    result = await send()
  }
  if (result.outcome === "delivered") return { kind: "delivered" }
  if (result.outcome === "busy") return { kind: "moved-on" }
  if (result.outcome === "awaiting-permission")
    return { kind: "menu", note: result.error ?? ("needs" in result ? result.needs : undefined), justOpened }
  return { kind: "stranded" }
}

export async function resumeQuotaTask(deps: QuotaResumeDeps, task: DaemonTask): Promise<QuotaResumeOutcome> {
  const { orch, claims } = deps
  const taskId = task.id
  const declined = (reason: string): QuotaResumeOutcome => {
    logDaemonInfo("quota-resume", `declined task=${taskId} reason=${reason}`)
    return { taskId, status: "declined", reason }
  }
  if (claims.isClaimed(taskId, null)) return { taskId, status: "declined", reason: "busy" }
  const tabId = waitingTab(deps, task)
  const at = new Date((deps.now ?? Date.now)()).toISOString()
  const { sendingAt, ...armed } = task.quotaResume ?? { resumeAt: at, requestedAt: at }
  const strand = async () => {
    const limitedAt = Date.parse(armed.requestedAt)
    const cut = { reason: "limit", startedAt: limitedAt, stoppedAt: limitedAt } as const
    await deps.inbox?.recordInterrupted(taskId, tabId ?? "tab-1", cut, Date.parse(at))
    logDaemonInfo("quota-resume", `not continued task=${taskId} tab=${tabId ?? "?"}, left in the Inbox`)
  }
  if (sendingAt) {
    await strand()
    await orch.setQuotaResume(taskId, null)
    return { taskId, status: "not-delivered" }
  }
  const verdict = deps.runnability?.check(taskId, tabId ?? null, ["quota", "engine-dead"])
  if (verdict && !verdict.run) {
    if (verdict.reason !== "awaiting-permission") await orch.setQuotaResume(taskId, null)
    return declined(verdict.reason)
  }
  const claimId = claims.claim(taskId, null)
  const stillWaiting = () => orch.getTask(taskId)?.quotaResume?.sendingAt === at
  const settle = async (next: DaemonTask["quotaResume"] | null) => {
    if (stillWaiting()) await orch.setQuotaResume(taskId, next ?? null)
  }
  let delivered = false
  try {
    await orch.setQuotaResume(taskId, { ...armed, ...(tabId ? { tabId } : {}), sendingAt: at })
    const ending = await continueWaiting(deps, task, tabId, armed.requestedAt, stillWaiting).catch(async (err) => {
      if (stillWaiting()) await strand()
      await settle(null)
      throw err
    })
    delivered = ending.kind === "delivered"
    if (ending.kind === "menu") {
      await settle(task.quotaResume ?? null)
      await deps.onMenu?.(task, tabId, ending)
      return declined("awaiting-permission")
    }
    if (ending.kind === "stranded" && stillWaiting()) await strand()
    await settle(null)
    if (ending.kind === "moved-on") return declined("busy")
    logDaemonInfo("quota-resume", `resume task=${taskId} delivered=${delivered}`)
    deps.mods?.()?.handleUiReport({ kind: "quota.resumed", taskId, detail: { delivered } })
    return { taskId, status: delivered ? "resumed" : "not-delivered" }
  } finally {
    claims.release(claimId, delivered)
  }
}

export function startQuotaResumeRunner(
  deps: Omit<QuotaResumeDeps, "claims" | "onMenu"> & { readonly claims?: InflightClaims },
  tickMs: number = DEFAULT_QUOTA_RESUME_TICK_MS,
): ReturnType<typeof startTicker> {
  const { orch, runtime, inbox, now = Date.now } = deps
  const told = new Map<string, string | undefined>()
  const onMenu: QuotaResumeDeps["onMenu"] = async (task, tabId, { note, justOpened }) => {
    if (!inbox || told.get(task.id) === task.quotaResume?.resumeAt) return
    if (!justOpened) told.set(task.id, task.quotaResume?.resumeAt)
    if (tabId && inbox.held(task.id, tabId)?.state === "permission_needed") return
    await inbox.record(task.id, "awaiting-input", { waiting: "input", ...(note ? { note } : {}) }, tabId ?? null)
  }
  const all = { ...deps, claims: deps.claims ?? new InflightClaims(), onMenu }
  return startTicker({
    name: "quota-resume",
    tickMs,
    run: async () => {
      for (const task of dueQuotaResumes(orch.listTasks(), now())) {
        if (runtime.quotaEnabled?.(task.vendor ?? runtime.defaultTaskVendor) === false) {
          await orch.setQuotaResume(task.id, null)
          continue
        }
        await resumeQuotaTask(all, task).catch((err) => logDaemonError("quota-resume", err))
      }
    },
  })
}
