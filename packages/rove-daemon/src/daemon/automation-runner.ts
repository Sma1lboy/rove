import type { DaemonRpcClient } from "../client/rpc.ts"
import { type DispatchOutcome, type DispatchRunnability, dispatchAutomation } from "./automation-dispatch.ts"
import { automationEnvPolicy } from "./automation-env.ts"
import {
  formatPrecheckSkip,
  lastPrecheck,
  precheckPassed,
  precheckSkip,
  previousPrecheckEnv,
  runAutomationPrecheck,
} from "./automation-precheck.ts"
import { routineRepoMissing } from "./automation-repo-check.ts"
import type { AutomationsStore } from "./automations-store.ts"
import {
  type Automation,
  type AutomationPrecheck,
  type AutomationPrecheckResult,
  type AutomationRunResponse,
  type AutomationRunStatus,
  type AutomationTrigger,
  type AutomationTriggerEvent,
  type DaemonOrchestrator,
  automationRunNeedsAttention,
  eventPrecheckEnv,
} from "./contracts.ts"
import { logDaemonError, logDaemonInfo } from "./crash-log.ts"
import { countCronBetween, latestCronAtOrBefore } from "./cron.ts"
import type { DeliveriesStore } from "./deliveries-store.ts"
import type { DispatchLedger } from "./dispatch-ledger.ts"
import { chooseEngine, routineQueue } from "./engine-fallback.ts"
import type { GateLedger } from "./gate-handoff.ts"
import { ensureRoutineCwd } from "./routine-dir.ts"
import {
  type RoutinePrecheckFire,
  routinePromptHash,
  sessionHoldsPrompt,
  withRoutineRunHeader,
} from "./routine-prompt.ts"
import { recordRoutineDelivery, recordRoutineResult } from "./routine-result.ts"
import { SHOULD_RUN_SKIP_EXIT_CODE, type SkipVerdict, parseSkipVerdict } from "./runnability-contracts.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"
import { startTicker } from "./ticker.ts"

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
  Partial<Pick<DaemonRuntimeAdapter, "roveApiInvocation" | "getPersistedString">>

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
  readonly kind: import("../mods/manifest.ts").ModEventName
  readonly taskId?: string
  readonly detail?: Record<string, unknown>
}

function runEventFor(status: AutomationRunStatus): ModRunReport["kind"] {
  if (status === "dispatched" || status === "revived" || status === "ran") return "automation.dispatched"
  if (status === "dispatch_failed" || status === "script_failed") return "automation.failed"
  return "automation.skipped"
}

function resolveLink(link: RunnerDeps["link"]): DaemonRpcClient {
  return typeof link === "function" ? link() : link
}

function emitRunEvent(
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
  emitRunEvent(deps, automation, status, { scheduledFor, trigger: "scheduled" }, { error })
}

function droppedOccurrences(automation: Automation, scheduledFor: number): { count: number; firstMs: number } | null {
  if (!automation.schedule || !automation.nextRunAt) return null
  const armedAt = Date.parse(automation.nextRunAt)
  if (!Number.isFinite(armedAt) || armedAt >= scheduledFor) return null
  const count = countCronBetween(automation.schedule, armedAt, scheduledFor)
  return count > 0 ? { count, firstMs: armedAt } : null
}

const clip = (text: string): string => (text.length <= 500 ? text : `${text.slice(0, 250)} … ${text.slice(-250)}`)

async function runScript(
  script: AutomationPrecheck,
  automation: Automation,
  record: (
    status: AutomationRunStatus,
    extra: {
      error?: string
      response?: AutomationRunResponse
      precheckResult?: AutomationPrecheckResult
      blocked?: SkipVerdict
    },
  ) => Promise<AutomationRunStatus>,
  now: () => number,
  env?: Readonly<Record<string, string>>,
): Promise<AutomationRunStatus> {
  const result = await runAutomationPrecheck(
    script,
    await ensureRoutineCwd(automation),
    undefined,
    env,
    automationEnvPolicy(automation),
  )
  const stdout = result.stdout.trim()
  const response = stdout ? { response: { text: stdout, at: new Date(now()).toISOString() } } : {}
  if (precheckPassed(result)) return await record("ran", response)
  if (result.exitCode === SHOULD_RUN_SKIP_EXIT_CODE && !result.timedOut) {
    const blocked = skipVerdictIn(stdout)
    return await record("skipped_blocked", {
      ...response,
      ...(blocked ? { blocked } : {}),
      error: blocked ? `skipped: ${blocked.reason}${blocked.detail ? ` (${blocked.detail})` : ""}` : "script skipped",
    })
  }
  const reason = formatPrecheckSkip(result).replace(/^precheck/, "script")
  const stderr = result.stderr.trim()
  logDaemonInfo("automation", `${automation.name}: ${reason}`)
  return await record("script_failed", {
    ...response,
    error: stderr ? `${reason}: ${clip(stderr)}` : reason,
  })
}

function skipVerdictIn(stdout: string): SkipVerdict | undefined {
  try {
    const out = JSON.parse(stdout) as { skipped?: unknown }
    return parseSkipVerdict(out?.skipped) ?? parseSkipVerdict(out)
  } catch {
    return undefined
  }
}

export async function runAutomationOnce(
  deps: RunnerDeps,
  automation: Automation,
  args: { scheduledFor: number; trigger: AutomationTrigger; event?: AutomationTriggerEvent },
): Promise<AutomationRunStatus> {
  let env: Readonly<Record<string, string>> | undefined = args.event
    ? eventPrecheckEnv(args.event, args.trigger === "webhook" ? "webhook" : "event")
    : undefined
  let precheck: RoutinePrecheckFire | undefined
  const now = deps.now ?? Date.now
  if (args.trigger !== "manual" && automation.failureStreak && now() < Date.parse(automation.failureStreak.retryAt))
    return "skipped_blocked"
  let route: ReturnType<typeof chooseEngine>
  const reserved = deps.store.reserveRun(automation.id)
  const record = async (
    status: AutomationRunStatus,
    extra: {
      taskId?: string
      tabId?: string
      error?: string
      deliveryId?: string
      promptHash?: string
      promptElided?: true
      precheckResult?: Awaited<ReturnType<typeof runAutomationPrecheck>>
      blocked?: SkipVerdict
      response?: AutomationRunResponse
    } = {},
  ): Promise<AutomationRunStatus> => {
    if (status !== "dispatched" && status !== "revived" && status !== "dispatch_failed") route = undefined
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
    if (route?.reason)
      deps.inbox?.notifyEngineSwitch?.(
        automation.name,
        [route.selected.vendor, route.selected.model].filter(Boolean).join(":"),
        route.reason,
      )
    emitRunEvent(deps, automation, status, args, extra)
    if (automationRunNeedsAttention(status) || status === "ran") {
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

  const cancelled = (): boolean =>
    deps.stopped?.() === true ||
    deps.store.get(automation.id) !== automation ||
    (args.trigger !== "manual" && !automation.enabled)
  if (cancelled())
    return await record("skipped_cancelled", {
      error: "routine disabled, changed, deleted or runner stopped before delivery",
    })

  if (await routineRepoMissing(automation.repo))
    return await record("skipped_unavailable", { error: `repo does not exist: ${automation.repo}` })

  if (args.trigger !== "manual" && automation.precheck) {
    const prev = lastPrecheck(deps.store.runsFor(automation.id))
    const checked = await precheckSkip(automation, automation.precheck, await ensureRoutineCwd(automation), env, prev)
    precheck = { fireOn: automation.precheck.fireOn, now: checked.precheckResult, prev }
    if (checked.reason) return await record("skipped_precheck", { error: checked.reason })
    env = { ...env, ...previousPrecheckEnv(prev) }
  }

  if (cancelled())
    return await record("skipped_cancelled", {
      error: "routine disabled, changed, deleted or runner stopped before delivery",
    })

  if (automation.script) return await runScript(automation.script, automation, record, now, env)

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
      route = chooseEngine(automation, queue, now(), (vendor) => deps.runnability?.freshQuota(vendor)?.until)
      if (!route) return await record("skipped_blocked", { blocked: { run: false, reason: "quota" } })
    }
    outcome = await dispatchAutomation(
      {
        canDeliver: () => !cancelled(),
        orch: deps.orch,
        runtime: deps.runtime,
        link: () => resolveLink(deps.link),
        ...(deps.gates ? { gates: deps.gates } : {}),
        ...(deps.runnability && args.trigger !== "manual" ? { runnability: deps.runnability } : {}),
        ...(deps.now ? { now: deps.now } : {}),
      },
      route?.selected ?? automation,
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

export async function sweepAutomations(deps: RunnerDeps, tickMs: number = DEFAULT_AUTOMATION_TICK_MS): Promise<void> {
  const now = deps.now ?? Date.now
  for (const automation of dueAutomations(deps.store.list(), now())) {
    if (deps.stopped?.()) return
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
