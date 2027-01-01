import type { DaemonRpcClient } from "../../client/rpc.ts"
import {
  type Automation,
  type AutomationRunStatus,
  type AutomationTrigger,
  type AutomationTriggerEvent,
  type DaemonOrchestrator,
  eventPrecheckEnv,
} from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized } from "../infra/json-file.ts"
import type { chooseEngine } from "../quota/engine-fallback.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import type { DeliveriesStore } from "../stores/deliveries-store.ts"
import type { DispatchLedger } from "../stores/dispatch-ledger.ts"
import type { GateLedger } from "../stores/gate-handoff.ts"
import type { DispatchRunnability } from "./automation-dispatch.ts"
import { lastPrecheck, precheckSkip, previousPrecheckEnv } from "./automation-precheck.ts"
import { routineRepoMissing } from "./automation-repo-check.ts"
import {
  createRoutineRunRecorder,
  dispatchAndRecordRoutine,
  emitRoutineRunEvent,
  runAutomationScript,
} from "./automation-run-exec.ts"
import { type AutomationsStore, sameRoutine } from "./automations-store.ts"
import { countCronBetween, latestCronAtOrBefore } from "./cron.ts"
import { ensureRoutineCwd } from "./routine-dir.ts"
import type { RoutinePrecheckFire } from "./routine-prompt.ts"

export const DEFAULT_AUTOMATION_TICK_MS = 60_000

export function dueAutomations(automations: readonly Automation[], nowMs: number): Automation[] {
  return automations.filter((a) => {
    if (!a.enabled || !a.schedule || !a.nextRunAt) return false
    const at = Date.parse(a.nextRunAt)
    return Number.isFinite(at) && at <= nowMs
  })
}

export function resolveDueOccurrence(
  automation: Automation,
  nowMs: number,
  tickMs: number = DEFAULT_AUTOMATION_TICK_MS,
): { scheduledFor: number; missed: boolean } | null {
  if (!automation.schedule) return null
  const notBefore = Date.parse(automation.createdAt)
  const scheduledFor = latestCronAtOrBefore(automation.schedule, nowMs, Number.isFinite(notBefore) ? notBefore : 0)
  if (scheduledFor === null) return null
  const graceMs = automation.missedRunGraceMinutes * 60_000 + Math.max(tickMs, 0)
  return { scheduledFor, missed: nowMs - scheduledFor > graceMs }
}

export type AutomationOrchestrator = Pick<DaemonOrchestrator, "createTask" | "openDirectoryTask" | "getTask"> &
  Partial<Pick<DaemonOrchestrator, "listTasks">>

export type AutomationRuntime = Pick<
  DaemonRuntimeAdapter,
  "startTaskSessionWithPrompt" | "deliverPromptToLiveEngineDetailed" | "deliverPromptToLiveEngineTabDetailed"
> &
  Partial<Pick<DaemonRuntimeAdapter, "roveApiInvocation" | "getPersistedString" | "inheritedEffort">>

export interface RunnerDeps {
  readonly store: AutomationsStore
  readonly deliveries: Pick<DeliveriesStore, "arm" | "cancel" | "setTab"> & Partial<Pick<DeliveriesStore, "get">>
  readonly orch: AutomationOrchestrator
  readonly runtime: AutomationRuntime
  readonly link: DaemonRpcClient | (() => DaemonRpcClient)
  readonly mods?: () => { handleUiReport(report: ModRunReport): void } | null
  readonly inbox?: RunnerInbox
  readonly gates?: GateLedger
  readonly runnability?: DispatchRunnability
  readonly dispatches?: Pick<DispatchLedger, "record">
  readonly now?: () => number
  readonly stopped?: () => boolean
  readonly stopping?: AbortSignal
}

export interface RunnerInbox {
  notifyEngineSwitch?(name: string, engine: string, reason: "startup" | "quota" | "recovered"): void
  notifyRoutinePause?(name: string, count: number, reason: string): void
  recordRoutineFailure(
    routine: { automationId: string; name: string; status: string; error?: string },
    taskId: string | null,
    at: number,
  ): Promise<void>
  deleteRoutineEpisode?(automationId: string, state?: "routine_failed"): Promise<void>
}

type ModRunReport = {
  readonly kind: import("../../mods/manifest.ts").ModEventName
  readonly taskId?: string
  readonly detail?: Record<string, unknown>
}

async function recordSkip(
  deps: RunnerDeps,
  automation: Automation,
  status: AutomationRunStatus,
  scheduledFor: number,
  error: string,
): Promise<void> {
  const now = deps.now ?? Date.now
  await deps.store.recordRun({
    automationId: automation.id,
    scheduledFor: new Date(scheduledFor).toISOString(),
    status,
    trigger: "scheduled",
    at: new Date(now()).toISOString(),
    error,
  })
  emitRoutineRunEvent(deps, automation, status, { scheduledFor, trigger: "scheduled" }, { error })
}

function droppedOccurrences(automation: Automation, scheduledFor: number): { count: number; firstMs: number } | null {
  if (!automation.schedule || !automation.nextRunAt) return null
  const armedAt = Date.parse(automation.nextRunAt)
  if (!Number.isFinite(armedAt) || armedAt >= scheduledFor) return null
  const count = countCronBetween(automation.schedule, armedAt, scheduledFor)
  return count > 0 ? { count, firstMs: armedAt } : null
}

export async function runAutomationOnce(
  deps: RunnerDeps,
  automation: Automation,
  args: { scheduledFor: number; trigger: AutomationTrigger; event?: AutomationTriggerEvent },
): Promise<AutomationRunStatus> {
  const now = deps.now ?? Date.now
  if (args.trigger !== "manual" && automation.failureStreak && now() < Date.parse(automation.failureStreak.retryAt))
    return "skipped_blocked"
  const reserved = deps.store.reserveRun(automation.id, args)
  try {
    return await runReserved(deps, automation, args, reserved)
  } finally {
    deps.store.closeRun(reserved.id)
  }
}

async function runReserved(
  deps: RunnerDeps,
  automation: Automation,
  args: { scheduledFor: number; trigger: AutomationTrigger; event?: AutomationTriggerEvent },
  reserved: ReturnType<AutomationsStore["reserveRun"]>,
): Promise<AutomationRunStatus> {
  let env: Readonly<Record<string, string>> | undefined = args.event
    ? eventPrecheckEnv(args.event, args.trigger === "webhook" ? "webhook" : "event")
    : undefined
  let precheck: RoutinePrecheckFire | undefined
  const now = deps.now ?? Date.now
  const routeRef: { current: ReturnType<typeof chooseEngine> } = { current: undefined }
  const record = createRoutineRunRecorder({
    deps,
    automation,
    args,
    reserved,
    now,
    getPrecheck: () => precheck,
    routeRef,
  })

  const cancelled = (): boolean => {
    const current = deps.store.get(automation.id)
    return (
      deps.stopping?.aborted === true ||
      deps.stopped?.() === true ||
      !current ||
      !sameRoutine(current, automation) ||
      (args.trigger !== "manual" && !automation.enabled)
    )
  }
  const cancel = async (): Promise<AutomationRunStatus> => {
    if (!deps.stopping?.aborted) {
      return await record("skipped_cancelled", {
        error: "routine disabled, changed, deleted or runner stopped before delivery",
      })
    }
    const again = args.trigger === "scheduled" && (await deps.store.rearm(automation.id, args.scheduledFor))
    return await record("skipped_cancelled", {
      error: `cut off: the daemon stopped before delivery${again ? "; this run starts again when the daemon is back" : ""}`,
    })
  }
  if (cancelled()) return await cancel()

  if (await routineRepoMissing(automation.repo)) {
    return await record("skipped_unavailable", { error: `repo does not exist: ${automation.repo}` })
  }

  if (args.trigger !== "manual" && automation.precheck) {
    const prev = lastPrecheck(deps.store.runsFor(automation.id))
    const checked = await precheckSkip(
      automation,
      automation.precheck,
      await ensureRoutineCwd(automation),
      env,
      prev,
      deps.stopping,
    )
    if ("cutOff" in checked) return await cancel()
    precheck = { fireOn: automation.precheck.fireOn, now: checked.precheckResult, prev }
    if (checked.reason) return await record("skipped_precheck", { error: checked.reason })
    env = { ...env, ...previousPrecheckEnv(prev) }
  }

  if (cancelled()) return await cancel()

  if (automation.script)
    return await runAutomationScript(automation.script, automation, record, now, env, deps.stopping)

  const dispatch = async () =>
    await dispatchAndRecordRoutine({
      deps,
      automation: deps.store.get(automation.id) ?? automation,
      args,
      reserved,
      now,
      precheck,
      routeRef,
      cancelled,
      cancel,
      record,
    })
  return automation.persistentSession
    ? await serialized(`standing-routine:${automation.id}`, dispatch)
    : await dispatch()
}

export async function sweepAutomations(deps: RunnerDeps, tickMs: number = DEFAULT_AUTOMATION_TICK_MS): Promise<void> {
  const now = deps.now ?? Date.now
  for (const automation of dueAutomations(deps.store.list(), now())) {
    if (deps.stopped?.() || deps.stopping?.aborted) return
    const nowMs = now()
    const occurrence = resolveDueOccurrence(automation, nowMs, tickMs)
    if (!occurrence) {
      await deps.store.advanceNextRun(automation.id, nowMs)
      continue
    }

    const dropped = droppedOccurrences(automation, occurrence.scheduledFor)

    const claimed = await deps.store.advanceNextRun(automation.id, occurrence.scheduledFor, automation.nextRunAt)
    if (!claimed) continue

    if (dropped) {
      const first = new Date(dropped.firstMs).toISOString()
      await recordSkip(
        deps,
        automation,
        "skipped_missed",
        dropped.firstMs,
        `${dropped.count} earlier occurrence${dropped.count === 1 ? "" : "s"} never ran (from ${first})`,
      ).catch((err) => logDaemonError("automation-dropped", err))
    }

    if (occurrence.missed) {
      await recordSkip(
        deps,
        automation,
        "skipped_missed",
        occurrence.scheduledFor,
        `missed by more than the ${automation.missedRunGraceMinutes}m grace window`,
      )
      continue
    }

    await runAutomationOnce(deps, claimed, {
      scheduledFor: occurrence.scheduledFor,
      trigger: "scheduled",
    }).catch((err) => logDaemonError("automation-run", err))
  }
}

export function startAutomationRunner(
  deps: RunnerDeps,
  tickMs: number = DEFAULT_AUTOMATION_TICK_MS,
): ReturnType<typeof startTicker> {
  let stopped = false
  return startTicker({
    name: "automation-sweep",
    tickMs,
    run: () => sweepAutomations({ ...deps, stopped: () => stopped }, tickMs),
    onStop: () => {
      stopped = true
    },
  })
}
