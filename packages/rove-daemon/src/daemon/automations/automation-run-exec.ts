import {
  type Automation,
  type AutomationPrecheck,
  type AutomationPrecheckResult,
  type AutomationRunResponse,
  type AutomationRunStatus,
  type AutomationTrigger,
  type AutomationTriggerEvent,
  automationRunNeedsAttention,
} from "../contracts/contracts.ts"
import { SHOULD_RUN_SKIP_EXIT_CODE, type SkipVerdict, parseSkipVerdict } from "../contracts/runnability-contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { chooseEngine, routineQueue } from "../quota/engine-fallback.ts"
import type { DispatchOutcome } from "./automation-dispatch.ts"
import { dispatchAutomation } from "./automation-dispatch.ts"
import { automationEnvPolicy } from "./automation-env.ts"
import { isReminder } from "./automation-event-contracts.ts"
import { formatPrecheckSkip, precheckPassed, runAutomationPrecheck } from "./automation-precheck.ts"
import type { RunnerDeps } from "./automation-runner.ts"
import { ensureRoutineCwd } from "./routine-dir.ts"
import {
  type RoutinePrecheckFire,
  routinePromptHash,
  sessionHoldsPrompt,
  withRoutineRunHeader,
} from "./routine-prompt.ts"
import { recordRoutineDelivery, recordRoutineResult } from "./routine-result.ts"

export interface RecordRunExtra {
  taskId?: string
  tabId?: string
  error?: string
  deliveryId?: string
  promptHash?: string
  promptElided?: true
  precheckResult?: AutomationPrecheckResult
  blocked?: SkipVerdict
  response?: AutomationRunResponse
}

export type RecordRunFn = (status: AutomationRunStatus, extra?: RecordRunExtra) => Promise<AutomationRunStatus>

type ModRunReport = {
  readonly kind: import("../../mods/manifest.ts").ModEventName
  readonly taskId?: string
  readonly detail?: Record<string, unknown>
}

function runEventFor(status: AutomationRunStatus): ModRunReport["kind"] {
  if (status === "dispatched" || status === "revived" || status === "ran") return "automation.dispatched"
  if (status === "dispatch_failed" || status === "script_failed") return "automation.failed"
  return "automation.skipped"
}

export function emitRoutineRunEvent(
  deps: RunnerDeps,
  automation: Automation,
  status: AutomationRunStatus,
  args: { scheduledFor: number; trigger: AutomationTrigger },
  extra: { taskId?: string; tabId?: string; error?: string },
): void {
  if (extra.taskId && (status === "dispatched" || status === "revived" || status === "dispatch_failed")) {
    deps.dispatches?.record({
      kind: "routine",
      from: null,
      routine: automation.name,
      to: { taskId: extra.taskId, tabId: extra.tabId ?? null },
      promptHead: automation.prompt,
      delivered: status !== "dispatch_failed",
      ...(extra.error ? { reason: extra.error } : {}),
    })
  }
  deps.mods?.()?.handleUiReport({
    kind: runEventFor(status),
    ...(extra.taskId ? { taskId: extra.taskId } : {}),
    detail: {
      automationId: automation.id,
      name: automation.name,
      ...(automation.repo ? { repo: automation.repo } : {}),
      status,
      trigger: args.trigger,
      scheduledFor: new Date(args.scheduledFor).toISOString(),
      ...(extra.tabId ? { tabId: extra.tabId } : {}),
      ...(extra.error ? { error: extra.error } : {}),
    },
  })
}

const clip = (text: string): string => (text.length <= 500 ? text : `${text.slice(0, 250)} … ${text.slice(-250)}`)

function skipVerdictIn(stdout: string): SkipVerdict | undefined {
  for (const text of [stdout, stdout.split("\n").at(-1) ?? ""]) {
    try {
      const out = JSON.parse(text) as { skipped?: unknown }
      const verdict = parseSkipVerdict(out?.skipped) ?? parseSkipVerdict(out)
      if (verdict) return verdict
    } catch {}
  }
  return undefined
}

export async function runAutomationScript(
  script: AutomationPrecheck,
  automation: Automation,
  record: RecordRunFn,
  now: () => number,
  env?: Readonly<Record<string, string>>,
  stopping?: AbortSignal,
): Promise<AutomationRunStatus> {
  const result = await runAutomationPrecheck(
    script,
    await ensureRoutineCwd(automation),
    undefined,
    env,
    automationEnvPolicy(automation),
    stopping,
  )
  const stdout = result.stdout.trim()
  const response = stdout ? { response: { text: stdout, at: new Date(now()).toISOString() } } : {}
  if (precheckPassed(result)) return await record("ran", response)
  const blocked = skipVerdictIn(stdout)
  const otherAnswer = !blocked && stdout.endsWith("}")
  if (result.exitCode === SHOULD_RUN_SKIP_EXIT_CODE && !result.timedOut && !otherAnswer) {
    return await record("skipped_blocked", {
      ...response,
      ...(blocked ? { blocked } : {}),
      error: blocked ? `skipped: ${blocked.reason}${blocked.detail ? ` (${blocked.detail})` : ""}` : "script skipped",
    })
  }
  const reason = result.cutOff
    ? "cut off: the daemon stopped while the script was running"
    : formatPrecheckSkip(result).replace(/^precheck/, "script")
  const stderr = result.stderr.trim()
  logDaemonInfo("automation", `${automation.name}: ${reason}`)
  return await record("script_failed", {
    ...response,
    error: stderr ? `${reason}: ${clip(stderr)}` : reason,
  })
}

export function createRoutineRunRecorder(opts: {
  readonly deps: RunnerDeps
  readonly automation: Automation
  readonly args: { scheduledFor: number; trigger: AutomationTrigger; event?: AutomationTriggerEvent }
  readonly reserved: ReturnType<RunnerDeps["store"]["reserveRun"]>
  readonly now: () => number
  readonly getPrecheck: () => RoutinePrecheckFire | undefined
  readonly routeRef: { current: ReturnType<typeof chooseEngine> }
}): RecordRunFn {
  const { deps, automation, args, reserved, now, getPrecheck, routeRef } = opts
  return async (status, extra = {}) => {
    if (status !== "dispatched" && status !== "revived" && status !== "dispatch_failed") routeRef.current = undefined
    const route = routeRef.current
    const precheck = getPrecheck()
    const task = extra.taskId && !extra.blocked ? deps.orch.getTask(extra.taskId) : undefined
    const engine =
      task?.vendor ?? route?.selected.vendor ?? (extra.taskId && !extra.blocked ? automation.vendor : undefined)
    const engineModel = task?.model ?? (route ? route.selected.model : automation.model)
    const run = await deps.store.recordRun(
      {
        automationId: automation.id,
        scheduledFor: new Date(args.scheduledFor).toISOString(),
        status,
        trigger: args.trigger,
        ...(args.event ? { event: args.event.summary } : {}),
        at: new Date(now()).toISOString(),
        ...(precheck ? { precheckResult: precheck.now } : {}),
        ...extra,
        ...(engine ? { engine, ...(engineModel ? { engineModel } : {}) } : {}),
        ...(route?.reason ? { engineSwitch: route.reason } : {}),
      },
      reserved,
      route?.route,
    )
    if (route?.reason) {
      deps.inbox?.notifyEngineSwitch?.(
        automation.name,
        [route.selected.vendor, route.selected.model].filter(Boolean).join(":"),
        route.reason,
      )
    }
    emitRoutineRunEvent(deps, automation, status, args, extra)
    const unsent = automationRunNeedsAttention(status) || status === "skipped_blocked"
    if (unsent && isReminder(automation)) {
      const until = Date.parse(run.blocked?.until ?? "")
      await deps.store.retryReminder(run, run.error ?? run.blocked?.reason ?? status, until > now() ? until : null)
    } else if (automationRunNeedsAttention(status) || status === "ran") {
      await recordRoutineResult(
        deps.store,
        deps.inbox,
        run,
        status === "ran" ? undefined : (run.error ?? status),
        now(),
      )
    } else if (run.deliveryId) {
      const delivery = deps.deliveries.get?.(run.deliveryId)
      if (delivery) await recordRoutineDelivery(deps.store, deps.inbox, delivery, now())
    }
    return status
  }
}

export async function dispatchAndRecordRoutine(opts: {
  readonly deps: RunnerDeps
  readonly automation: Automation
  readonly args: { scheduledFor: number; trigger: AutomationTrigger; event?: AutomationTriggerEvent }
  readonly reserved: ReturnType<RunnerDeps["store"]["reserveRun"]>
  readonly now: () => number
  readonly precheck: RoutinePrecheckFire | undefined
  readonly routeRef: { current: ReturnType<typeof chooseEngine> }
  readonly cancelled: () => boolean
  readonly cancel: () => Promise<AutomationRunStatus>
  readonly record: RecordRunFn
}): Promise<AutomationRunStatus> {
  const { deps, automation, args, reserved, now, precheck, routeRef, cancelled, cancel, record } = opts
  let outcome: DispatchOutcome
  let deliveryId: string | undefined
  let elided = false
  let elidedLive = false
  const settleDelivery = async (delivered: { tabId?: string } | null): Promise<void> => {
    if (!deliveryId) return
    const id = deliveryId
    if (delivered === null) deliveryId = undefined
    await (delivered === null
      ? deps.deliveries.cancel(id)
      : deps.deliveries.setTab(id, delivered.tabId ?? "tab-1")
    ).catch((err: unknown) => logDaemonError("automation-delivery", err))
  }
  try {
    let queue: ReturnType<typeof routineQueue> = []
    try {
      queue = routineQueue(automation, deps.runtime.getPersistedString?.("engineFallback"))
    } catch (error) {
      logDaemonError("routine-fallback", error)
    }
    if (queue.length) {
      routeRef.current = chooseEngine(
        automation,
        queue,
        now(),
        (vendor) => deps.runnability?.freshQuota(vendor)?.until,
        (vendor) => deps.runtime.inheritedEffort?.(automation, vendor),
      )
      if (!routeRef.current) return await record("skipped_blocked", { blocked: { run: false, reason: "quota" } })
    }
    outcome = await dispatchAutomation(
      {
        canDeliver: () => !cancelled(),
        orch: deps.orch,
        runtime: deps.runtime,
        link: () => (typeof deps.link === "function" ? deps.link() : deps.link),
        ...(deps.gates ? { gates: deps.gates } : {}),
        ...(deps.runnability && args.trigger !== "manual" ? { runnability: deps.runnability } : {}),
        ...(deps.now ? { now: deps.now } : {}),
      },
      routeRef.current?.selected ?? automation,
      async (target) => {
        deliveryId ??= (
          await deps.deliveries.arm({
            taskId: target.taskId,
            tabId: target.tabId,
            source: "routine",
            automationRunId: reserved.id,
            promptHead: automation.prompt,
          })
        ).id
        elided = sessionHoldsPrompt(automation, deps.store.runsFor(automation.id), target)
        if (!target.fresh) elidedLive = elided
        const api = deps.runtime.roveApiInvocation?.() ?? "rove api"
        return withRoutineRunHeader(automation, reserved, api, deliveryId, args.event, elided, precheck)
      },
    )
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    logDaemonError("automation-dispatch", err)
    await settleDelivery(null)
    return await record("skipped_unavailable", { error })
  }
  if (outcome.status === "revived" && outcome.resumed) elided = elidedLive
  await settleDelivery(outcome.status === "dispatched" || outcome.status === "revived" ? outcome : null)

  if (outcome.status === "skipped_cancelled" && !outcome.taskId) return await cancel()

  if (outcome.sessionTaskIdToSet) {
    const linked = await deps.store
      .linkSessionTask(automation.id, outcome.sessionTaskIdToSet, automation)
      .catch((err) => {
        logDaemonError("automation-session-link", err)
        return true
      })
    if (!linked) logDaemonInfo("automation", `${automation.name}: not adopting ${outcome.sessionTaskIdToSet}`)
  } else if (outcome.sessionTaskIdToClear) {
    await deps.store
      .update(automation.id, { sessionTaskId: null })
      .catch((err) => logDaemonError("automation-session-unlink", err))
  }

  if (outcome.status === "dispatched" || outcome.status === "revived") {
    const tab = outcome.tabId ? ` tab=${outcome.tabId}` : ""
    logDaemonInfo("automation", `${outcome.status} ${automation.name} task=${outcome.taskId}${tab}`)
  }
  return await record(outcome.status, {
    ...(outcome.taskId ? { taskId: outcome.taskId } : {}),
    ...(outcome.tabId ? { tabId: outcome.tabId } : {}),
    ...(outcome.error ? { error: outcome.error } : {}),
    ...(outcome.blocked ? { blocked: outcome.blocked } : {}),
    ...(deliveryId ? { deliveryId, promptHash: routinePromptHash(automation.prompt) } : {}),
    ...(deliveryId && elided ? { promptElided: true as const } : {}),
  })
}
