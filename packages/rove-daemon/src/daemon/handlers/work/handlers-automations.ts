import { isAbsolute } from "node:path"
import { syncStandingEngine } from "../../automations/automation-dispatch.ts"
import { parseEnvAllow } from "../../automations/automation-env.ts"
import { dispatchAutomationEvent, webhookMatchesTriggers } from "../../automations/automation-events.ts"
import { noteGithubWebhookDelivery } from "../../automations/automation-github-poller.ts"
import { assertRoutineBaseRef, assertRoutineRepo } from "../../automations/automation-repo-check.ts"
import { type RunnerDeps, runAutomationOnce } from "../../automations/automation-runner.ts"
import {
  assertAutomationTargetOptions,
  assertAutomationTargetTask,
  mergeAutomationTargetOptions,
  readAutomationTarget,
} from "../../automations/automation-target.ts"
import { newWebhookSecret, readWebhookEvent, webhookSignatureValid } from "../../automations/automation-webhook.ts"
import { isValidCron } from "../../automations/cron.ts"
import { ensureRoutineCwd } from "../../automations/routine-dir.ts"
import {
  type AutomationEventKind,
  type AutomationPatch,
  type AutomationPrecheck,
  type AutomationRunStatus,
  type AutomationTriggerMode,
  PRECHECK_FIRE_ON,
  type PrecheckFireOn,
  ROUTINE_RESPONSE_MAX_CHARS,
  automationTriggerMode,
  hasAutomationEventTrigger,
  isAutomationEventKind,
  parseEventTriggers,
  triggersWantWebhook,
} from "../../contracts/contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { engineQueue } from "../../quota/engine-fallback.ts"
import {
  type RoutineFailure,
  lastRoutineFailure,
  reportDelivery,
  withDeliveryReport,
} from "../../stores/delivery-ops.ts"
import {
  optionalBoolean,
  optionalNumber,
  optionalString,
  optionalVendor,
  requireString,
} from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { deliveryDepsOf } from "../session/handlers-deliveries.ts"

export function runnerDepsOf(ctx: DaemonHandlerContext): RunnerDeps {
  return {
    store: ctx.automations,
    deliveries: ctx.deliveries,
    orch: ctx.orch,
    runtime: ctx.runtime,
    link: ctx.selfLink,
    ...(ctx.mods ? { mods: () => ctx.mods ?? null } : {}),
    inbox: ctx.inbox,
    ...(ctx.daemon.stopSignal ? { stopping: ctx.daemon.stopSignal } : {}),
  }
}

export type WebhookVerdict = "fired" | "pong" | "ignored" | "not_found" | "bad_signature" | "disabled"

function fallbackField(payload: Record<string, unknown>) {
  if (typeof payload.engineFallback !== "string") return {}
  engineQueue(payload.engineFallback)
  return { engineFallback: payload.engineFallback }
}

function optionalSchedule(payload: Record<string, unknown>, key: string): string | null | undefined {
  if (!(key in payload)) return undefined
  const raw = payload[key]
  if (raw === null || raw === "") return null
  const schedule = requireString(payload, key)
  if (!isValidCron(schedule)) throw new Error(`invalid cron expression: ${schedule}`)
  return schedule
}

function readModeFilter(payload: Record<string, unknown>): AutomationTriggerMode | undefined {
  const mode = optionalString(payload, "mode")
  if (!mode) return undefined
  if (mode !== "schedule" && mode !== "event" && mode !== "hybrid") {
    throw new Error("mode must be schedule, event or hybrid")
  }
  return mode
}

function readPrecheck(
  payload: Record<string, unknown>,
  key: "precheck" | "script" = "precheck",
): AutomationPrecheck | null | undefined {
  if (!(key in payload)) return undefined
  const raw = payload[key]
  if (raw === null) return null
  if (!raw || typeof raw !== "object") throw new Error(`${key} must be an object or null`)
  const command = requireString(raw as Record<string, unknown>, "command")
  const timeoutSeconds = optionalNumber(raw as Record<string, unknown>, "timeoutSeconds") ?? 120
  if (timeoutSeconds <= 0) throw new Error(`${key}.timeoutSeconds must be greater than zero`)
  const fireOn = (raw as Record<string, unknown>).fireOn
  if (fireOn === undefined || fireOn === "pass") return { command, timeoutSeconds }
  if (key !== "precheck" || !PRECHECK_FIRE_ON.includes(fireOn as PrecheckFireOn))
    throw new Error(`${key}.fireOn must be one of ${PRECHECK_FIRE_ON.join(", ")}`)
  return { command, timeoutSeconds, fireOn: fireOn as Exclude<PrecheckFireOn, "pass"> }
}

function assertScriptOptions(value: {
  script?: AutomationPrecheck
  prompt?: string
  target?: unknown
  vendor?: unknown
  model?: unknown
  modelEffort?: unknown
  baseRef?: unknown
  persistentSession?: boolean
}): void {
  if (!value.script) {
    if (!value.prompt) throw new Error("a routine needs a prompt, or a script to run instead of an engine")
    return
  }
  if (value.target || value.vendor || value.model || value.modelEffort || value.baseRef || value.persistentSession) {
    throw new Error("a script routine cannot set target, vendor, model, effort, baseRef or persistentSession")
  }
}

function readGraceMinutes(payload: Record<string, unknown>): number | undefined {
  const value = optionalNumber(payload, "missedRunGraceMinutes")
  if (value !== undefined && value < 0) {
    throw new Error("missedRunGraceMinutes must be zero or more minutes")
  }
  return value
}

const NO_PROJECT_BASE_REF = "a routine with no project has no base branch; drop baseRef or give it a repo"

const FAILURE_LOOKBACK_RUNS = 50

export const AUTOMATION_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "automation.list",
    async handle(payload, ctx) {
      const mode = readModeFilter(payload)
      const tag = optionalString(payload, "tag")
      const all = ctx.automations.list().filter((a) => a.tag === tag)
      const automations = mode ? all.filter((a) => automationTriggerMode(a) === mode) : all
      const lastRunStatus: Record<string, AutomationRunStatus> = {}
      const lastFailure: Record<string, RoutineFailure> = {}
      for (const automation of automations) {
        const recent = ctx.automations.runsFor(automation.id, FAILURE_LOOKBACK_RUNS)
        if (recent[0]) lastRunStatus[automation.id] = recent[0].status
        const failure = lastRoutineFailure(recent, ctx.deliveries)
        if (failure) lastFailure[automation.id] = failure
      }
      const engineFallback = ctx.runtime?.getPersistedString?.("engineFallback")
      return {
        ...(engineFallback ? { engineFallback } : {}),
        defaultTaskVendor: ctx.runtime?.defaultTaskVendor,
        directoryVendor: ctx.runtime?.preferredDirectoryVendor?.(),
        automations,
        lastRunStatus,
        lastFailure,
        keepsDaemonAlive: ctx.automations.hasEnabled(),
      }
    },
  },
  {
    name: "automation.create",
    async handle(payload, ctx) {
      const precheck = readPrecheck(payload)
      const repo = optionalString(payload, "repo")
      const baseRef = optionalString(payload, "baseRef")
      const target = "target" in payload ? readAutomationTarget(payload.target) : undefined
      if (!repo && baseRef) throw new Error(NO_PROJECT_BASE_REF)
      const workDir = optionalString(payload, "workDir")
      if (workDir && (repo || !isAbsolute(workDir)))
        throw new Error("workDir must be an absolute path on a routine with no repo")
      if (repo && !target) await assertRoutineRepo(repo)
      if (repo && baseRef) await assertRoutineBaseRef(repo, baseRef)
      const model = optionalString(payload, "model")
      const modelEffort = optionalString(payload, "effort")
      const targetOptions = {
        target: target ?? undefined,
        vendor: optionalVendor(payload, "vendor"),
        model,
        modelEffort,
        baseRef,
        persistentSession: optionalBoolean(payload, "persistentSession"),
        newConversation: optionalBoolean(payload, "newConversation"),
      }
      assertAutomationTargetOptions(targetOptions)
      const script = readPrecheck(payload, "script") ?? undefined
      const prompt = optionalString(payload, "prompt") ?? ""
      assertScriptOptions({ ...targetOptions, script, prompt })
      const schedule = optionalSchedule(payload, "schedule") ?? undefined
      const eventTriggers =
        "eventTriggers" in payload ? (parseEventTriggers(payload.eventTriggers) ?? undefined) : undefined
      const envAllow = "envAllow" in payload ? (parseEnvAllow(payload.envAllow) ?? undefined) : undefined
      const wantWebhook = optionalBoolean(payload, "webhook") === true || triggersWantWebhook(eventTriggers)
      if (
        !schedule &&
        !hasAutomationEventTrigger({ eventTriggers, webhook: wantWebhook ? { secret: "x" } : undefined })
      ) {
        throw new Error("a routine needs a schedule, an event trigger, or a webhook")
      }
      await assertAutomationTargetTask({ repo, target: target ?? undefined }, ctx.orch)
      const automation = await ctx.automations.create({
        ...fallbackField(payload),
        name: requireString(payload, "name"),
        ...(repo ? { repo } : {}),
        ...(workDir ? { workDir } : {}),
        ...(target ? { target } : {}),
        prompt: script ? "" : prompt,
        ...(script ? { script } : {}),
        ...(optionalBoolean(payload, "notify") === true ? { notify: true } : {}),
        ...(optionalString(payload, "tag") ? { tag: optionalString(payload, "tag") } : {}),
        ...(wantWebhook ? { webhook: { secret: newWebhookSecret() } } : {}),
        ...(schedule ? { schedule } : {}),
        ...(eventTriggers?.length ? { eventTriggers } : {}),
        missedRunGraceMinutes: readGraceMinutes(payload) ?? 60,
        ...(optionalVendor(payload, "vendor") ? { vendor: optionalVendor(payload, "vendor") } : {}),
        ...(model ? { model } : {}),
        ...(modelEffort ? { modelEffort } : {}),
        ...(precheck ? { precheck } : {}),
        ...(baseRef ? { baseRef } : {}),
        ...(optionalBoolean(payload, "persistentSession") === true ? { persistentSession: true } : {}),
        ...(optionalBoolean(payload, "newConversation") === true ? { newConversation: true } : {}),
        ...(optionalBoolean(payload, "scrubEnv") === true ? { scrubEnv: true } : {}),
        ...(envAllow?.length ? { envAllow } : {}),
        ...(optionalBoolean(payload, "enabled") !== undefined ? { enabled: optionalBoolean(payload, "enabled") } : {}),
      })
      if (!repo) {
        await ensureRoutineCwd(automation).catch(async (error) => {
          await ctx.automations.delete(automation.id)
          throw error
        })
      }
      ctx.daemon.reevaluateIdle()
      return { automation }
    },
  },
  {
    name: "automation.update",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      const nextBaseRef = "baseRef" in payload ? optionalString(payload, "baseRef") : undefined
      const currentRepo = ctx.automations.get(id)?.repo
      if (nextBaseRef && ctx.automations.get(id) && !currentRepo) throw new Error(NO_PROJECT_BASE_REF)
      if (nextBaseRef && currentRepo) await assertRoutineBaseRef(currentRepo, nextBaseRef)
      const nextSchedule = optionalSchedule(payload, "schedule")
      const nextEvents = "eventTriggers" in payload ? parseEventTriggers(payload.eventTriggers) : undefined
      const nextEnvAllow = "envAllow" in payload ? parseEnvAllow(payload.envAllow) : undefined
      let patch: AutomationPatch = {
        ...(payload.engineFallback === null ? { engineFallback: null } : fallbackField(payload)),
        ...(optionalString(payload, "name") !== undefined ? { name: optionalString(payload, "name") } : {}),
        ...(optionalString(payload, "prompt") !== undefined ? { prompt: optionalString(payload, "prompt") } : {}),
        ...(payload.vendor === null
          ? { vendor: null }
          : optionalVendor(payload, "vendor") !== undefined
            ? { vendor: optionalVendor(payload, "vendor") }
            : {}),
        ...("model" in payload ? { model: optionalString(payload, "model") ?? null } : {}),
        ...("effort" in payload ? { modelEffort: optionalString(payload, "effort") ?? null } : {}),
        ...("target" in payload ? { target: readAutomationTarget(payload.target) } : {}),
        ...(nextSchedule !== undefined ? { schedule: nextSchedule } : {}),
        ...(nextEvents !== undefined ? { eventTriggers: nextEvents && nextEvents.length > 0 ? nextEvents : null } : {}),
        ...(readPrecheck(payload) !== undefined ? { precheck: readPrecheck(payload) } : {}),
        ...(readPrecheck(payload, "script") !== undefined ? { script: readPrecheck(payload, "script") } : {}),
        ...(optionalBoolean(payload, "notify") !== undefined ? { notify: optionalBoolean(payload, "notify") } : {}),
        ...(optionalString(payload, "tag") ? { tag: optionalString(payload, "tag") } : {}),
        ...("baseRef" in payload ? { baseRef: optionalString(payload, "baseRef") ?? null } : {}),
        ...(optionalBoolean(payload, "enabled") !== undefined ? { enabled: optionalBoolean(payload, "enabled") } : {}),
        ...(readGraceMinutes(payload) !== undefined ? { missedRunGraceMinutes: readGraceMinutes(payload) } : {}),
        ...(optionalBoolean(payload, "persistentSession") !== undefined
          ? { persistentSession: optionalBoolean(payload, "persistentSession") }
          : {}),
        ...(optionalBoolean(payload, "newConversation") !== undefined
          ? { newConversation: optionalBoolean(payload, "newConversation") }
          : {}),
        ...(optionalBoolean(payload, "scrubEnv") !== undefined
          ? { scrubEnv: optionalBoolean(payload, "scrubEnv") }
          : {}),
        ...(nextEnvAllow !== undefined
          ? { envAllow: nextEnvAllow && nextEnvAllow.length > 0 ? nextEnvAllow : null }
          : {}),
      }
      const current = ctx.automations.get(id)
      if (!current) throw new Error(`automation not found: ${id}`)
      const webhook = optionalBoolean(payload, "webhook")
      if (webhook !== undefined) {
        patch = { ...patch, webhook: webhook ? (current.webhook ?? { secret: newWebhookSecret() }) : null }
      } else if (nextEvents && triggersWantWebhook(nextEvents) && !current.webhook) {
        patch = { ...patch, webhook: { secret: newWebhookSecret() } }
      }
      const targetOptions = mergeAutomationTargetOptions(current, patch)
      assertAutomationTargetOptions(targetOptions)
      assertScriptOptions({
        ...targetOptions,
        script: patch.script === null ? undefined : (patch.script ?? current.script),
        prompt: patch.prompt ?? current.prompt,
      })
      if (patch.target) await assertAutomationTargetTask({ repo: current.repo, target: patch.target }, ctx.orch)
      const automation = await ctx.automations.update(id, patch)
      if (!automation) throw new Error(`automation not found: ${id}`)
      ctx.daemon.reevaluateIdle()
      if (automation.restartEngine && automation.sessionTaskId) {
        const task = ctx.orch.getTask(automation.sessionTaskId)
        if (task && !task.deletion) {
          await syncStandingEngine(
            ctx.orch,
            automation,
            task,
            automation.repo
              ? ctx.runtime.defaultTaskVendor
              : (ctx.runtime.preferredDirectoryVendor?.() ?? ctx.runtime.defaultTaskVendor),
          )
        }
      }
      const released = current.sessionTaskId && !automation.sessionTaskId ? current.sessionTaskId : undefined
      return { automation, ...(released ? { releasedSessionTaskId: released } : {}) }
    },
  },
  {
    name: "automation.delete",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      const deleted = await ctx.automations.delete(id)
      if (deleted) {
        await ctx.inbox.deleteRoutineEpisode(id).catch(() => {})
        ctx.daemon.reevaluateIdle()
      }
      return { deleted }
    },
  },
  {
    name: "automation.runs",
    async handle(payload, ctx) {
      const automationId = requireString(payload, "id")
      if (!ctx.automations.get(automationId)) throw new Error(`automation not found: ${automationId}`)
      return { runs: ctx.automations.runsFor(automationId).map((run) => withDeliveryReport(run, ctx.deliveries)) }
    },
  },
  {
    name: "automation.respond",
    async handle(payload, ctx) {
      const runId = requireString(payload, "runId")
      const text = requireString(payload, "text")
      if (text.length > ROUTINE_RESPONSE_MAX_CHARS) {
        throw new Error(`response is ${text.length} characters; the cap is ${ROUTINE_RESPONSE_MAX_CHARS}`)
      }
      const stored = ctx.automations.getRun(runId)
      if (!stored) return { run: null }
      if (stored.deliveryId && ctx.deliveries.get(stored.deliveryId)) {
        await reportDelivery(deliveryDepsOf(ctx), stored.deliveryId, { outcome: "done", summary: text })
        return { run: withDeliveryReport(stored, ctx.deliveries) }
      }
      const run = await ctx.automations.setRunResponse(runId, text)
      return { run: run ?? null }
    },
  },
  {
    name: "automation.runNow",
    blocking: true,
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      const automation = ctx.automations.get(id)
      if (!automation) throw new Error(`automation not found: ${id}`)
      const status = await runAutomationOnce(runnerDepsOf(ctx), automation, {
        scheduledFor: Date.now(),
        trigger: "manual",
      })
      return { status }
    },
  },
  {
    name: "automation.webhook",
    async handle(payload, ctx) {
      const automation = ctx.automations.get(requireString(payload, "id"))
      if (!automation?.webhook) return { verdict: "not_found" satisfies WebhookVerdict }
      const body = typeof payload.body === "string" ? payload.body : ""
      if (!webhookSignatureValid(automation.webhook.secret, body, optionalString(payload, "signature"))) {
        return { verdict: "bad_signature" satisfies WebhookVerdict }
      }
      const name = optionalString(payload, "event")
      if (name) noteGithubWebhookDelivery(automation.id)
      if (name === "ping") return { verdict: "pong" satisfies WebhookVerdict }
      if (!automation.enabled) return { verdict: "disabled" satisfies WebhookVerdict }
      const event = readWebhookEvent(name, body)
      if (automation.eventTriggers?.length && !webhookMatchesTriggers(automation.eventTriggers, event, body)) {
        return { verdict: "ignored" satisfies WebhookVerdict, event: event.summary }
      }
      void runAutomationOnce(runnerDepsOf(ctx), automation, {
        scheduledFor: Date.now(),
        trigger: "webhook",
        event,
      }).catch((err: unknown) => logDaemonError("automation-webhook", err))
      return { verdict: "fired" satisfies WebhookVerdict, event: event.summary }
    },
  },
  {
    name: "automation.emitEvent",
    blocking: true,
    async handle(payload, ctx) {
      const eventName = requireString(payload, "event")
      const rawKind = optionalString(payload, "kind")
      if (rawKind && !isAutomationEventKind(rawKind)) {
        throw new Error(`invalid event kind: ${rawKind}`)
      }
      const kind: AutomationEventKind =
        (rawKind as AutomationEventKind | undefined) ??
        (isAutomationEventKind(eventName) && eventName !== "webhook" ? eventName : "local")
      const action = optionalString(payload, "action")
      const branch = optionalString(payload, "branch")
      const repo = optionalString(payload, "repo")
      const url = optionalString(payload, "url")
      const detail = optionalString(payload, "detail")
      const targetId = optionalString(payload, "id")
      const summary = [action ? `${eventName}.${action}` : eventName, branch ? `on ${branch}` : undefined, detail, url]
        .filter(Boolean)
        .join(" ")
      const fired = await dispatchAutomationEvent(
        runnerDepsOf(ctx),
        {
          kind,
          name: eventName,
          ...(action ? { action } : {}),
          ...(branch ? { branch } : {}),
          ...(repo ? { repo } : {}),
          ...(url ? { url } : {}),
          ...(detail ? { detail } : {}),
          summary,
        },
        targetId ? { automationId: targetId } : undefined,
      )
      return { matched: fired.length, fired }
    },
  },
]
