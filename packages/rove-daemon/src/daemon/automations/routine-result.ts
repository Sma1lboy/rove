import type { AutomationRun } from "../contracts/contracts.ts"
import type { Delivery } from "../contracts/delivery-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { RunnerInbox } from "./automation-runner.ts"
import type { AutomationsStore } from "./automations-store.ts"

import { messageResetAt } from "../quota/quota-message.ts"
type Results = Pick<AutomationsStore, "getRun" | "recordResult" | "holdQuota">

export async function recordRoutineDelivery(
  store: Results,
  inbox: Partial<RunnerInbox> | undefined,
  delivery: Delivery,
  now: number,
) {
  if (delivery.source !== "routine" || !delivery.automationRunId) return
  const run = store.getRun(delivery.automationRunId)
  if (!run) return
  if (delivery.missing?.cause === "rate-limited") {
    if (run.engine) await store.holdQuota(run, messageResetAt(delivery.missing.note ?? "", now) ?? now + 3600000)
    return
  }
  if (delivery.missing) {
    const { cause, note } = delivery.missing
    await recordRoutineResult(store, inbox, run, note ? `${cause}: ${note}` : cause, now, "report_missing")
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
  const write = failure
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
