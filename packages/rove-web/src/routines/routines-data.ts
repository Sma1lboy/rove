import {
  type Automation,
  type AutomationRunStatus,
  automationRunNeedsAttention,
  routinePausedByFailures,
} from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { DotLook } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { day } from "../lib/when.ts"
import { fill } from "../mods/pages-kit.ts"
import { isNoProject } from "../rail/rail.ts"

export interface RoutinesReply {
  readonly defaultTaskVendor?: string
  readonly directoryVendor?: string
  readonly engineFallback?: string
  readonly automations: readonly Automation[]
  readonly keepsDaemonAlive: boolean
  readonly lastRunStatus?: Readonly<Record<string, AutomationRunStatus>>
  readonly lastFailure?: Readonly<Record<string, RoutineFailure>>
}

export interface RoutineFailure {
  readonly at: string
  readonly reason: string
  readonly cause?: string
  readonly taskId?: string
  readonly tabId?: string
}

export function workspaceOf(task: TaskRow | undefined): string | null | undefined {
  return task && isNoProject(task) ? null : task?.repo
}

type Judged = Pick<Automation, "id" | "enabled" | "failureStreak">
type Results = Pick<RoutinesReply, "lastRunStatus" | "lastFailure"> | null

export function routineNeedsYou(reply: Results, routine: Judged): boolean {
  if (!routine.enabled) return routinePausedByFailures(routine)
  const status = reply?.lastRunStatus?.[routine.id]
  return reply?.lastFailure?.[routine.id] !== undefined || (status !== undefined && automationRunNeedsAttention(status))
}

export function routineRowLook(reply: Results, routine: Judged): DotLook {
  const needs = routineNeedsYou(reply, routine)
  return routineLook(reply?.lastRunStatus?.[routine.id], routine.enabled || needs, needs)
}

export function routineLook(status: AutomationRunStatus | undefined, enabled: boolean, failed = false): DotLook {
  if (!enabled) return "idle"
  if (status === "dispatch_failed" || status === "script_failed") return "error"
  if (status !== undefined && automationRunNeedsAttention(status)) return "waiting"
  if (failed) return "error"
  if (status === undefined || status.startsWith("skipped_")) return "idle"
  return "done"
}

type WhenCopy = Record<"now" | "justNow" | "inMinutes" | "minutesAgo" | "inHours" | "hoursAgo", string>

export function whenText(copy: WhenCopy, now: number): (iso: string | undefined) => string {
  return (iso) => {
    const time = iso ? Date.parse(iso) : Number.NaN
    if (!Number.isFinite(time)) return "—"
    const delta = time - now
    const ahead = delta >= 0
    const minutes = Math.floor(Math.abs(delta) / 60_000)
    const hours = Math.floor(minutes / 60)
    if (minutes < 1) return ahead ? copy.now : copy.justNow
    if (minutes < 60) return fill(ahead ? copy.inMinutes : copy.minutesAgo, { n: minutes })
    if (hours < 24) return fill(ahead ? copy.inHours : copy.hoursAgo, { n: hours })
    return day(time, now)
  }
}
