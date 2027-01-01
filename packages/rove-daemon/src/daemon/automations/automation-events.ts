import { samePath } from "../../path-identity.ts"
import type {
  Automation,
  AutomationRunStatus,
  DaemonOrchestrator,
  DaemonTask,
  TaskPRStatus,
} from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { pollableSessionPrs } from "../pr/session-pr-poll.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import {
  type AutomationEventTrigger,
  type AutomationTriggerEvent,
  globMatch,
  matchEventFilter,
  matchEventTrigger,
} from "./automation-event-contracts.ts"
import { type RunnerDeps, runAutomationOnce } from "./automation-runner.ts"
import type { WebhookEvent } from "./automation-webhook.ts"

const PR_POLLED_KINDS = new Set(["ci_failed", "pr_review_requested"])
const FAILING_CONCLUSIONS = new Set(["failure", "timed_out", "action_required", "startup_failure"])

export function hasPrEventRoutine(automations: readonly Automation[]): boolean {
  return automations.some((a) => a.enabled && a.eventTriggers?.some((t) => PR_POLLED_KINDS.has(t.kind)))
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

export function webhookMatchesTriggers(
  triggers: readonly AutomationEventTrigger[],
  event: WebhookEvent,
  rawBody: string,
): boolean {
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    payload = undefined
  }
  const conclusion = (
    text(field(field(payload, "check_run"), "conclusion")) ??
    text(field(field(payload, "check_suite"), "conclusion")) ??
    text(field(field(payload, "workflow_run"), "conclusion")) ??
    ""
  ).toLowerCase()
  const statusState = (text(field(payload, "state")) ?? "").toLowerCase()
  const reviewState = (text(field(field(payload, "review"), "state")) ?? "").toLowerCase()

  return triggers.some((trigger) => {
    switch (trigger.kind) {
      case "webhook":
        return matchEventFilter(trigger.filter, event)
      case "issue_opened": {
        if (event.name !== "issues") return false
        const wantedAction = trigger.filter?.action ?? "opened"
        if (!event.action || !globMatch(wantedAction, event.action)) return false
        return trigger.filter?.branch ? Boolean(event.branch && globMatch(trigger.filter.branch, event.branch)) : true
      }
      case "pr_review_requested": {
        const isRequested = event.name === "pull_request" && event.action === "review_requested"
        const isChanges =
          event.name === "pull_request_review" && event.action === "submitted" && reviewState === "changes_requested"
        if (!isRequested && !isChanges) return false
        return matchEventFilter(
          trigger.filter ? { ...trigger.filter, event: undefined, action: undefined } : undefined,
          event,
        )
      }
      case "ci_failed": {
        const isCheck =
          (event.name === "check_run" || event.name === "check_suite" || event.name === "workflow_run") &&
          event.action === "completed" &&
          FAILING_CONCLUSIONS.has(conclusion)
        const isStatus = event.name === "status" && (statusState === "failure" || statusState === "error")
        if (!isCheck && !isStatus) return false
        return matchEventFilter(
          trigger.filter ? { ...trigger.filter, event: undefined, action: undefined } : undefined,
          event,
        )
      }
      case "local":
        return false
    }
  })
}

export function automationMatchesEvent(
  automation: Automation,
  event: AutomationTriggerEvent,
  targetId?: string,
): boolean {
  if (!automation.enabled) return false
  if (targetId && automation.id !== targetId) return false
  if (!automation.eventTriggers?.length) return false
  if (automation.repo && event.repo && !samePath(automation.repo, event.repo)) return false
  return automation.eventTriggers.some((trigger) => matchEventTrigger(trigger, event))
}

export interface EmittedRunResult {
  readonly automationId: string
  readonly name: string
  readonly status: AutomationRunStatus
}

export async function dispatchAutomationEvent(
  deps: RunnerDeps,
  event: AutomationTriggerEvent,
  opts?: { readonly automationId?: string },
): Promise<EmittedRunResult[]> {
  const now = deps.now ?? Date.now
  const matches = deps.store.list().filter((a) => automationMatchesEvent(a, event, opts?.automationId))
  const results: EmittedRunResult[] = []
  for (const automation of matches) {
    const status = await runAutomationOnce(deps, automation, {
      scheduledFor: now(),
      trigger: "event",
      event,
    })
    results.push({ automationId: automation.id, name: automation.name, status })
  }
  return results
}

export interface ObservedPrState {
  readonly checkState: TaskPRStatus["checkState"]
  readonly headSha?: string
  readonly failedSha?: string
  readonly reviewDecision?: string
  readonly lifecycle: TaskPRStatus["lifecycle"]
}

interface TrackedPr {
  readonly key: string
  readonly repo: string
  readonly branch?: string
  readonly pr?: TaskPRStatus
}

export function trackedPrsOf(tasks: readonly DaemonTask[]): TrackedPr[] {
  const byPr = new Map<string, TrackedPr>()
  const add = (key: string, pr: TaskPRStatus | undefined, where: { repo: string; branch?: string }) => {
    if (!byPr.get(key)?.pr) byPr.set(key, { key, ...(pr ? { pr } : {}), ...where })
  }
  const own = (fallbackKey: string, pr: TaskPRStatus | undefined, where: { repo: string; branch: string }) => {
    if (pr) add(pr.url?.toLowerCase() ?? fallbackKey, pr, where)
  }
  const live = tasks.filter((task) => !task.deletion)
  for (const task of live) {
    own(`${task.id}::primary`, task.prStatus, { repo: task.repo, branch: task.branch })
    for (const extra of task.extraRepos ?? [])
      own(`${task.id}::extra::${extra.name}`, extra.prStatus, { repo: extra.repo, branch: extra.branch })
  }
  for (const task of live)
    for (const { url, status } of pollableSessionPrs(task)) add(url.toLowerCase(), status, { repo: task.repo })
  return [...byPr.values()]
}

export function extractPrTriggerEvents(
  observed: Map<string, ObservedPrState>,
  tasks: readonly DaemonTask[],
  seedOnly = false,
): AutomationTriggerEvent[] {
  const tracked = trackedPrsOf(tasks)
  const liveKeys = new Set(tracked.map((item) => item.key))
  for (const key of observed.keys()) {
    if (!liveKeys.has(key)) observed.delete(key)
  }

  const events: AutomationTriggerEvent[] = []
  for (const { key, repo, branch, pr } of tracked) {
    if (!pr) continue
    const prev = observed.get(key)
    const failing = pr.checkState === "failing"
    const failedSha = (failing && pr.headSha) || prev?.failedSha
    observed.set(key, {
      checkState: pr.checkState,
      ...(pr.headSha ? { headSha: pr.headSha } : {}),
      ...(failedSha ? { failedSha } : {}),
      ...(pr.reviewDecision ? { reviewDecision: pr.reviewDecision } : {}),
      lifecycle: pr.lifecycle,
    })
    if (seedOnly) continue

    const open = pr.lifecycle === "open" || pr.lifecycle === "ready_to_merge" || pr.lifecycle === "unknown"
    if (!open) continue

    const prRef = typeof pr.number === "number" ? `PR #${pr.number}` : "PR"
    const shaShort = pr.headSha ? ` (${pr.headSha.slice(0, 7)})` : ""
    const branchPart = branch ? ` on ${branch}` : ""
    const urlPart = pr.url ? ` ${pr.url}` : ""

    const ciTransitioned = failing && (pr.headSha ? prev?.failedSha !== pr.headSha : prev?.checkState !== "failing")
    if (ciTransitioned) {
      events.push({
        kind: "ci_failed",
        name: "ci_failed",
        action: "failing",
        repo,
        ...(branch ? { branch } : {}),
        ...(pr.url ? { url: pr.url } : {}),
        summary: `ci_failed ${prRef}${branchPart}${shaShort}${urlPart}`.trim(),
      })
    }

    const decision = (pr.reviewDecision ?? "").toUpperCase()
    const reviewWanted = decision === "REVIEW_REQUIRED" || decision === "CHANGES_REQUESTED"
    const reviewTransitioned =
      reviewWanted &&
      ((prev?.reviewDecision ?? "").toUpperCase() !== decision ||
        (decision === "CHANGES_REQUESTED" && Boolean(pr.headSha) && prev?.headSha !== pr.headSha))
    if (reviewTransitioned) {
      const action = decision.toLowerCase()
      events.push({
        kind: "pr_review_requested",
        name: "pr_review_requested",
        action,
        repo,
        ...(branch ? { branch } : {}),
        ...(pr.url ? { url: pr.url } : {}),
        summary: `pr_review_requested ${prRef} (${action})${branchPart}${urlPart}`.trim(),
      })
    }
  }
  return events
}

export function startAutomationEventWatcher(
  orch: Pick<DaemonOrchestrator, "listTasks">,
  bus: Pick<DaemonEventBus, "onPublish">,
  deps: RunnerDeps,
): () => void {
  const observed = new Map<string, ObservedPrState>()
  extractPrTriggerEvents(observed, orch.listTasks(), true)
  let stopped = false
  const unsubscribe = bus.onPublish((published) => {
    if (stopped || published.channel !== "task.snapshot") return
    const tasks = (published.payload as { readonly tasks?: readonly DaemonTask[] })?.tasks
    if (!Array.isArray(tasks)) return
    const events = extractPrTriggerEvents(observed, tasks, false)
    if (events.length === 0) return
    for (const event of events) {
      logDaemonInfo("automation-event", event.summary)
      void dispatchAutomationEvent({ ...deps, stopped: () => stopped }, event).catch((err) =>
        logDaemonError("automation-event", err),
      )
    }
  })
  return () => {
    stopped = true
    unsubscribe()
  }
}
