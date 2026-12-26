import type { AutomationRun } from "../contracts/contracts.ts"
import { type Delivery, missingText } from "../contracts/delivery-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { RunnerInbox } from "./automation-runner.ts"
import type { AutomationsStore } from "./automations-store.ts"

import { messageResetAt } from "../quota/quota-message.ts"
import { isBotWake, isReminder } from "./automation-event-contracts.ts"
type Results = Pick<AutomationsStore, "get" | "getRun" | "recordResult" | "holdQuota" | "retryReminder">

export async function recordRoutineDelivery(
  store: Results,
  inbox: Partial<RunnerInbox> | undefined,
  delivery: Delivery,
  now: number,
) {
  if (delivery.source !== "routine" || !delivery.automationRunId) return
  const run = store.getRun(delivery.automationRunId)
  if (!run) return
  const { missing } = delivery
  const routine = store.get(run.automationId)
  if (missing && missing.cause !== "interrupted" && !delivery.turnStartedAt && routine && isReminder(routine)) {
    const until = missing.note ? messageResetAt(missing.note, now) : null
    await store.retryReminder(run, missingText(missing).slice(0, 500), until)
    return
  }
  if (delivery.missing?.cause === "rate-limited") {
    if (run.engine) await store.holdQuota(run, messageResetAt(delivery.missing.note ?? "", now) ?? now + 3600000)
    return
  }
  if (delivery.missing) {
    await recordRoutineResult(store, inbox, run, missingText(delivery.missing), now, "report_missing")
  } else if (delivery.report?.outcome === "failed") {
    await recordRoutineResult(store, inbox, run, delivery.report.summary, now, "failed")
  } else if (delivery.status === "quiet" || delivery.report?.outcome === "done") {
    await recordRoutineResult(store, inbox, run, undefined, now)
  }
}

export async function recordRoutineResult(
  store: Results,
  inbox: Partial<RunnerInbox> | undefined,
  run: AutomationRun,
  reason: string | undefined,
  now: number,
  status: string = run.status,
) {
  const result = await store.recordResult(run, reason?.slice(0, 500))
  if (!result || !inbox) return
  const { automation, paused } = result
  const { id, name, failureStreak: failure } = automation
  if (paused && failure) inbox.notifyRoutinePause?.(name, failure.count, failure.reason)
  const write =
    failure && !isBotWake(automation)
      ? inbox.recordRoutineFailure?.(
          {
            automationId: id,
            name: failure.repeats > 1 ? `${name} ×${failure.repeats}` : name,
            status,
            error: failure.reason,
          },
          run.taskId ?? null,
          now,
        )
      : inbox.deleteRoutineEpisode?.(id, "routine_failed")
  await write?.catch((err) => logDaemonError("automation-inbox", err))
}
