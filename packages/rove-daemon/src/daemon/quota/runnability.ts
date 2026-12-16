import type { DispatchRunnability } from "../automations/automation-dispatch.ts"
import type {
  DaemonOrchestrator,
  DaemonTask,
  EngineActivityDetail,
  EngineQuotaUsage,
  TaskActivityState,
} from "../contracts/contracts.ts"
import type { Delivery } from "../contracts/delivery-contracts.ts"
import type { RunnabilityVerdict, SkipReason, SkipVerdict } from "../contracts/runnability-contracts.ts"
import type { DeliveriesStore } from "../stores/deliveries-store.ts"
import type { GatesStore } from "../stores/gates-store.ts"
import { exhaustedResetAtMs } from "./quota-resume.ts"

export interface ActivityReading {
  readonly state: TaskActivityState
  readonly detail?: EngineActivityDetail
}

export interface RunnabilityDeps {
  readonly orch: Pick<DaemonOrchestrator, "getTask">
  readonly activity: { entryOf(taskId: string, tabId: string | null): ActivityReading | undefined }
  readonly gates: Pick<GatesStore, "list">
  readonly deliveries: Pick<DeliveriesStore, "listForTask" | "claims">
  readonly now?: () => number
  readonly quotaResetAtMs?: (vendor: string | undefined, nowMs: number) => number | null
}

export interface RunnabilityOptions {
  readonly ignore?: readonly SkipReason[]
}

export const NEW_TAB = "new"

const skip = (reason: SkipReason, extra: Omit<SkipVerdict, "run" | "reason"> = {}): SkipVerdict => ({
  run: false,
  reason,
  ...extra,
})

function newestDelivery(deps: RunnabilityDeps, taskId: string, tabId: string | null): Delivery | undefined {
  return deps.deliveries
    .listForTask(taskId)
    .find((d) => d.status !== "skipped" && (tabId === null || d.tabId === null || d.tabId === tabId))
}

const isEngineMiss = (delivery: Delivery): boolean =>
  delivery.status === "missing" &&
  (delivery.missing?.cause === "rate-limited" || delivery.missing?.cause === "transient-failure")

function missingDetail(delivery: Delivery): string {
  const missing = delivery.missing
  return `${delivery.id} ended without a report (${missing?.cause ?? "unknown"})${missing?.note ? `: ${missing.note}` : ""}`
}

function quotaUntil(deps: RunnabilityDeps, task: DaemonTask, nowMs: number): string | null {
  const armed = task.quotaResume ? Date.parse(task.quotaResume.resumeAt) : Number.NaN
  if (armed > nowMs) return task.quotaResume?.resumeAt ?? null
  const cached = deps.quotaResetAtMs?.(task.vendor, nowMs) ?? null
  return cached === null ? null : new Date(cached).toISOString()
}

export function evaluateRunnability(
  deps: RunnabilityDeps,
  taskId: string,
  tabId: string | null,
  opts: RunnabilityOptions = {},
): RunnabilityVerdict {
  const now = (deps.now ?? Date.now)()
  const ignored = (reason: SkipReason): boolean => opts.ignore?.includes(reason) === true
  const task = deps.orch.getTask(taskId)
  if (!task || task.deletion) return skip("task-missing")

  const openGates = deps.gates.list({ taskId, status: "open" })
  if (openGates.length > 0 && !ignored("awaiting-owner")) {
    return skip("awaiting-owner", {
      detail: openGates[0]?.question,
      gateIds: openGates.map((g) => g.id),
    })
  }

  const fresh = tabId === NEW_TAB
  const tab = fresh ? null : tabId
  const found = newestDelivery(deps, taskId, tab)
  const routineMiss = found?.source === "routine" && !!found.automationRunId && found.status === "missing"
  const newest = found && (isEngineMiss(found) || routineMiss) ? undefined : found
  if (newest?.status === "missing" && !newest.dismissedAt && !ignored("report-missing")) {
    return skip("report-missing", { detail: missingDetail(newest) })
  }
  if (fresh) return { run: true }

  const entry = deps.activity.entryOf(taskId, tab)
  const failure = entry?.detail?.failure
  if (entry?.state === "rate_limited" && failure !== "billing" && !ignored("quota")) {
    const until = quotaUntil(deps, task, now)
    if (until !== null) {
      return skip("quota", { until, ...(entry.detail?.note ? { detail: entry.detail.note } : {}) })
    }
  }
  const errored =
    (entry?.state === "error" && failure !== "transient" && !routineMiss) ||
    (entry?.state === "rate_limited" && failure === "billing")
  if (errored && !ignored("engine-error")) {
    return skip("engine-error", { detail: entry?.detail?.note ?? (failure ? `failure: ${failure}` : undefined) })
  }
  if (entry?.state === "dead" && !ignored("engine-dead")) return skip("engine-dead")
  if (entry?.state === "permission_needed" && !ignored("awaiting-permission")) return skip("awaiting-permission")

  if (!ignored("busy")) {
    if (entry?.state === "running") return skip("busy", { detail: "a turn is running" })
    if (newest?.status === "awaiting") return skip("busy", { detail: `${newest.id} is still awaiting its report` })
    if (deps.deliveries.claims.isClaimed(taskId, tab)) return skip("busy", { detail: "a tick is being delivered" })
  }
  return { run: true }
}

export function quotaResetReader(
  quota: { peek(vendor: string): EngineQuotaUsage | null },
  defaultVendor: string,
): NonNullable<RunnabilityDeps["quotaResetAtMs"]> {
  return (vendor, nowMs) => {
    const usage = quota.peek(vendor ?? defaultVendor)
    return usage ? exhaustedResetAtMs(usage, nowMs) : null
  }
}

export function createDispatchRunnability(
  deps: RunnabilityDeps,
  quota: { peek(vendor: string): EngineQuotaUsage | null },
  defaultVendor: string,
): DispatchRunnability {
  const resetAtMs = quotaResetReader(quota, defaultVendor)
  const withReset: RunnabilityDeps = { ...deps, quotaResetAtMs: resetAtMs }
  return {
    check: (taskId, tabId, ignore) => evaluateRunnability(withReset, taskId, tabId, ignore ? { ignore } : {}),
    freshQuota(vendor) {
      const resetAt = resetAtMs(vendor, (deps.now ?? Date.now)())
      return resetAt === null ? undefined : skip("quota", { until: new Date(resetAt).toISOString() })
    },
  }
}
