import type { AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { span } from "../lib/when.ts"

export const OUTCOMES = ["ok", "blocked", "failed", "skipped"] as const
export type Outcome = (typeof OUTCOMES)[number]

export function outcomeOf(run: Pick<AutomationRun, "status" | "deliveryStatus">): Outcome {
  if (run.deliveryStatus === "missing") return "failed"
  switch (run.status) {
    case "dispatched":
    case "revived":
    case "ran":
      return "ok"
    case "skipped_blocked":
      return "blocked"
    case "dispatch_failed":
    case "skipped_unavailable":
    case "script_failed":
      return "failed"
    default:
      return "skipped"
  }
}

export const SOURCES = { scheduled: "schedule", manual: "manual", webhook: "webhook", event: "event" } as const

export function runDurationMs(
  run: Pick<AutomationRun, "status" | "at" | "precheckResult" | "response">,
): number | null {
  if (run.status === "skipped_precheck") return run.precheckResult?.durationMs ?? null
  if (run.status === "ran" || run.status === "script_failed") return null
  const start = Date.parse(run.at)
  const end = Date.parse(run.response?.at ?? "")
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return span(seconds, "second")
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return span(minutes, "minute")
  const hours = Math.floor(minutes / 60)
  return [span(hours, "hour"), minutes % 60 > 0 && span(minutes % 60, "minute")].filter(Boolean).join(" ")
}

export function filterRuns(runs: readonly AutomationRun[], outcome: Outcome | null): AutomationRun[] {
  return runs
    .filter((run) => outcome === null || outcomeOf(run) === outcome)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.runNumber - a.runNumber)
}

export interface RunGroup {
  readonly runs: readonly AutomationRun[]
}

export function groupRuns(runs: readonly AutomationRun[]): RunGroup[] {
  const groups: { runs: AutomationRun[] }[] = []
  for (const run of runs) {
    const last = groups.at(-1)?.runs[0]
    const same =
      last &&
      !last.taskId &&
      !run.taskId &&
      (last.response?.text ?? "") === (run.response?.text ?? "") &&
      last.engine === run.engine &&
      last.engineModel === run.engineModel &&
      last.engineSwitch === run.engineSwitch &&
      last.status === run.status &&
      last.trigger === run.trigger &&
      (last.error ?? "") === (run.error ?? "") &&
      (last.blocked?.reason ?? "") === (run.blocked?.reason ?? "")
    if (same) groups.at(-1)?.runs.push(run)
    else groups.push({ runs: [run] })
  }
  return groups
}
