import type { AutomationsStore } from "../automations/automations-store.ts"
import { recordRoutineDelivery } from "../automations/routine-result.ts"
import type {
  AutomationRun,
  DaemonOrchestrator,
  EngineActivityDetail,
  EngineActivityKind,
} from "../contracts/contracts.ts"
import {
  DELIVERY_EVIDENCE_MAX_CHARS,
  DELIVERY_EVIDENCE_MAX_ITEMS,
  DELIVERY_NEXT_MAX_CHARS,
  DELIVERY_OUTCOMES,
  DELIVERY_STALL_MS,
  DELIVERY_SUMMARY_MAX_CHARS,
  type Delivery,
  type DeliveryMissingCause,
  type DeliveryReport,
  missingText,
} from "../contracts/delivery-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { AttentionInboxStore } from "./attention-inbox.ts"
import type { DeliveriesStore } from "./deliveries-store.ts"

export interface DeliveryDeps {
  readonly deliveries: DeliveriesStore
  readonly inbox: Pick<AttentionInboxStore, "recordReportMissing" | "deleteDeliveryEpisode"> &
    Partial<import("../automations/automation-runner.ts").RunnerInbox>
  readonly orch: Pick<DaemonOrchestrator, "getTask" | "setWorkerReport">
  readonly automations: Pick<
    AutomationsStore,
    "get" | "getRun" | "settleRun" | "recordResult" | "holdQuota" | "retryReminder"
  >
  readonly now?: () => number
  readonly stopEngineTab?: (taskId: string, tabId: string) => Promise<void>
  readonly retireTask?: (taskId: string) => Promise<void>
}

export type DeliveryReportInput = Omit<DeliveryReport, "at" | "evidence"> & { readonly evidence?: readonly string[] }

export function withDeliveryReport(run: AutomationRun, deliveries: Pick<DeliveriesStore, "get">): AutomationRun {
  const delivery = run.deliveryId ? deliveries.get(run.deliveryId) : undefined
  if (!delivery) return run
  const { response: _stored, ...rest } = run
  const missing = delivery.status === "missing" ? delivery.missing : undefined
  return {
    ...rest,
    deliveryStatus: delivery.missing?.cause === "rate-limited" ? "rate-limited" : delivery.status,
    ...(missing && missing.cause !== "rate-limited"
      ? { deliveryMissing: { cause: missing.cause, reason: missingText(missing) } }
      : {}),
    ...(delivery.report ? { response: { text: delivery.report.summary, at: delivery.report.at } } : {}),
  }
}

export interface RoutineFailure {
  readonly at: string
  readonly reason: string
  readonly cause?: DeliveryMissingCause
  readonly taskId?: string
  readonly tabId?: string
}

const FAILED_RUN: ReadonlySet<string> = new Set(["dispatch_failed", "script_failed", "skipped_unavailable"])

export function lastRoutineFailure(
  runs: readonly AutomationRun[],
  deliveries: Pick<DeliveriesStore, "get">,
): RoutineFailure | undefined {
  for (const run of runs) {
    const where = run.taskId ? { taskId: run.taskId, ...(run.tabId ? { tabId: run.tabId } : {}) } : {}
    const held = run.status === "skipped_blocked" && run.blocked?.reason === "report-missing"
    if (run.error && (FAILED_RUN.has(run.status) || held)) return { at: run.at, reason: run.error, ...where }
    const delivery = run.deliveryId ? deliveries.get(run.deliveryId) : undefined
    if (delivery?.report?.outcome === "failed")
      return { at: delivery.report.at, reason: delivery.report.summary, ...where }
    const missing = delivery?.missing
    if (missing && missing.cause !== "rate-limited")
      return { at: missing.at, reason: missingText(missing), cause: missing.cause, ...where }
    if (run.status === "ran" || run.response || delivery?.report || delivery?.status === "quiet") return undefined
  }
  return undefined
}

function validateReport(input: DeliveryReportInput): Omit<DeliveryReport, "at"> {
  if (!DELIVERY_OUTCOMES.includes(input.outcome)) {
    throw new Error(`outcome must be one of ${DELIVERY_OUTCOMES.join("|")}`)
  }
  const summary = typeof input.summary === "string" ? input.summary.trim() : ""
  if (summary.length === 0) throw new Error("summary is required")
  if (summary.length > DELIVERY_SUMMARY_MAX_CHARS) {
    throw new Error(`summary is ${summary.length} characters; the cap is ${DELIVERY_SUMMARY_MAX_CHARS}`)
  }
  const evidence = input.evidence ?? []
  if (evidence.length > DELIVERY_EVIDENCE_MAX_ITEMS) {
    throw new Error(`${evidence.length} evidence items; the cap is ${DELIVERY_EVIDENCE_MAX_ITEMS}`)
  }
  for (const item of evidence) {
    if (typeof item !== "string") throw new Error("evidence must be strings")
    if (item.length > DELIVERY_EVIDENCE_MAX_CHARS) {
      throw new Error(`an evidence item is ${item.length} characters; the cap is ${DELIVERY_EVIDENCE_MAX_CHARS}`)
    }
  }
  const next = input.next?.trim()
  if (next && next.length > DELIVERY_NEXT_MAX_CHARS) {
    throw new Error(`next is ${next.length} characters; the cap is ${DELIVERY_NEXT_MAX_CHARS}`)
  }
  return { outcome: input.outcome, summary, evidence: [...evidence], ...(next ? { next } : {}) }
}

function cardSummary(summary: string): string {
  const line = summary.split("\n").find((l) => l.trim().length > 0) ?? summary
  return line.length > 280 ? `${line.slice(0, 279)}…` : line
}

export async function reportDelivery(
  deps: DeliveryDeps,
  deliveryId: string,
  input: DeliveryReportInput,
): Promise<Delivery | null> {
  const report = validateReport(input)
  const saved = await deps.deliveries.setReport(deliveryId, report)
  if (!saved) return null
  const { delivery, wasMissing } = saved
  await recordRoutineDelivery(deps.automations, deps.inbox, delivery, (deps.now ?? Date.now)())
  if (wasMissing) {
    await deps.inbox
      .deleteDeliveryEpisode(deliveryId)
      .catch((err: unknown) => logDaemonError("delivery-report-inbox", err))
  }
  if (deps.orch.getTask(delivery.taskId)) {
    await deps.orch
      .setWorkerReport(delivery.taskId, { summary: cardSummary(report.summary) })
      .catch((err: unknown) => logDaemonError("delivery-report-card", err))
  }
  return delivery
}

export async function reportCurrentDelivery(
  deps: DeliveryDeps,
  taskId: string,
  tabId: string | null,
  input: DeliveryReportInput,
): Promise<Delivery | null> {
  const awaiting = deps.deliveries.awaitingFor(taskId, tabId)
  return awaiting ? await reportDelivery(deps, awaiting.id, input) : null
}

export async function noteDeliveryTurnStart(deps: DeliveryDeps, taskId: string, tabId: string | null): Promise<void> {
  await deps.deliveries.noteTurnStart(taskId, tabId).catch((err: unknown) => logDaemonError("delivery-turn-start", err))
}

export async function trackDeliveryTurn(
  deps: DeliveryDeps,
  taskId: string,
  tabId: string | null,
  kind: EngineActivityKind,
  detail: EngineActivityDetail | undefined,
): Promise<boolean> {
  if (kind === "turn-start") {
    await noteDeliveryTurnStart(deps, taskId, tabId)
    return false
  }
  if (kind === "turn-complete" || kind === "turn-interrupted" || kind === "session-end" || kind === "turn-failed") {
    const reported = await deps.deliveries.endReportedTurns(taskId, tabId).catch((err: unknown) => {
      logDaemonError("delivery-turn-end", err)
      return []
    })
    if (kind === "turn-complete") {
      const ended = await markDeliveryMissing(deps, { taskId, tabId, cause: "turn-complete", scope: "started" })
      const closed = [...reported, ...ended].filter((d) => d.source === "routine")
      const first = closed[0]
      if (first && !retireFinishedRun(deps, taskId, closed)) {
        stopIdleRoutineEngine(deps, taskId, tabId ?? first.tabId ?? "tab-1")
      }
      return first !== undefined
    }
  }
  if (kind === "turn-interrupted") {
    await markDeliveryMissing(deps, { taskId, tabId, cause: "interrupted", scope: "started" })
  } else if (kind === "session-end") {
    await markDeliveryMissing(deps, { taskId, tabId, cause: "session-end", scope: "started" })
  } else if (kind === "turn-failed") {
    const note = detail?.note ?? (detail?.failure ? `failure: ${detail.failure}` : undefined)
    const ended = await markDeliveryMissing(deps, {
      taskId,
      tabId,
      cause:
        detail?.failure === "rate_limit"
          ? "rate-limited"
          : detail?.failure === "transient"
            ? "transient-failure"
            : "turn-failed",
      scope: "started-or-oldest",
      ...(note ? { note } : {}),
    })
    return ended.some((d) => d.source === "routine")
  }
  return false
}

function stopIdleRoutineEngine(deps: DeliveryDeps, taskId: string, tabId: string): void {
  if (!deps.stopEngineTab || !deps.orch.getTask(taskId)?.routine) return
  if (deps.deliveries.awaitingOn(taskId, tabId).length > 0) return
  void deps.stopEngineTab(taskId, tabId).catch((err: unknown) => logDaemonError("routine-engine-stop", err))
}

function retireFinishedRun(deps: DeliveryDeps, taskId: string, closed: readonly Delivery[]): boolean {
  const retire = deps.retireTask
  const link = deps.orch.getTask(taskId)?.routine
  if (!retire || !link) return false
  const automation = deps.automations.get(link.automationId)
  if (!automation || automation.persistentSession || automation.sessionTaskId === taskId) return false
  if (closed.some((d) => d.report && d.report.outcome !== "done")) return false
  if (deps.deliveries.awaitingOn(taskId, null).length > 0) return false
  void (async () => {
    for (const d of closed) if (d.automationRunId) await deps.automations.settleRun(d.automationRunId, d)
    await retire(taskId)
  })().catch((err: unknown) => logDaemonError("routine-run-retire", err))
  return true
}

export async function markDeliveryMissing(
  deps: DeliveryDeps,
  event: {
    readonly taskId: string
    readonly tabId: string | null
    readonly cause: DeliveryMissingCause
    readonly note?: string
    readonly scope: "started" | "started-or-oldest" | "all"
    readonly exactTab?: boolean
  },
): Promise<Delivery[]> {
  const awaiting = deps.deliveries.awaitingOn(event.taskId, event.tabId, event.exactTab)
  const started = awaiting.filter((d) => d.turnStartedAt)
  const targets =
    event.scope === "all"
      ? awaiting
      : event.scope === "started"
        ? started.slice(0, 1)
        : [started[0] ?? awaiting[0]].filter((d): d is Delivery => d !== undefined)
  const marked: Delivery[] = []
  for (const delivery of targets) {
    const missing = await markOneMissing(deps, delivery, event.cause, event.note, event.tabId)
    if (missing) marked.push(missing)
  }
  return marked
}

async function markOneMissing(
  deps: DeliveryDeps,
  delivery: Delivery,
  cause: DeliveryMissingCause,
  note: string | undefined,
  eventTab: string | null,
): Promise<Delivery | null> {
  const quiet = delivery.source === "routine" && cause === "turn-complete"
  const missing = await (quiet
    ? deps.deliveries.markQuiet(delivery.id)
    : deps.deliveries.markMissing(delivery.id, cause, note)
  ).catch((err: unknown) => {
    logDaemonError("delivery-missing", err)
    return undefined
  })
  if (!missing) return null
  if (missing.source === "routine" && missing.automationRunId) {
    await recordRoutineDelivery(deps.automations, deps.inbox, missing, (deps.now ?? Date.now)())
    return missing
  }
  if (quiet || cause === "rate-limited") return missing
  await deps.inbox
    .recordReportMissing(
      missing.taskId,
      missing.tabId ?? eventTab,
      { id: missing.id, cause },
      note,
      (deps.now ?? Date.now)(),
    )
    .catch((err: unknown) => logDaemonError("delivery-missing-inbox", err))
  return missing
}

export async function sweepStalledDeliveries(
  deps: DeliveryDeps,
  activity: { stateOf(taskId: string, tabId: string | null): string | undefined },
  bootedAt = 0,
): Promise<void> {
  const now = (deps.now ?? Date.now)()
  for (const delivery of deps.deliveries.allAwaiting()) {
    if (now - Math.max(Date.parse(delivery.at), bootedAt) < DELIVERY_STALL_MS) continue
    const state = activity.stateOf(delivery.taskId, delivery.tabId)
    if (state === "running" || state === "permission_needed") continue
    await markOneMissing(deps, delivery, "stalled", `tab state: ${state ?? "unknown"}`, delivery.tabId)
  }
}
