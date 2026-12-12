import {
  type Automation,
  type AutomationRunStatus,
  automationRunNeedsAttention,
} from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { DotLook } from "@sma1lboy/rove-core/lib/status-dots.ts"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botTab, isBot } from "./bots.ts"
import { fill } from "./pages-kit.ts"

export interface RoutinesReply {
  readonly defaultTaskVendor?: string
  readonly directoryVendor?: string
  readonly engineFallback?: string
  readonly automations: readonly Automation[]
  readonly keepsDaemonAlive: boolean
  readonly lastRunStatus?: Readonly<Record<string, AutomationRunStatus>>
  readonly lastFailure?: Readonly<Record<string, { readonly at: string; readonly reason: string }>>
}

export function routineNeedsYou(reply: Pick<RoutinesReply, "lastRunStatus"> | null, id: string): boolean {
  const status = reply?.lastRunStatus?.[id]
  return status !== undefined && automationRunNeedsAttention(status)
}

export function routineLook(status: AutomationRunStatus | undefined, enabled: boolean): DotLook {
  if (status === "dispatch_failed" || status === "script_failed") return "error"
  if (status !== undefined && automationRunNeedsAttention(status)) return "waiting"
  if (!enabled || status === undefined || status.startsWith("skipped_")) return "idle"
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
    return new Date(time).toLocaleDateString()
  }
}

export function deliveryBot(
  routine: Pick<Automation, "script" | "target" | "persistentSession" | "sessionTaskId">,
  tasks: readonly TaskRow[],
) {
  if (routine.script) return
  const id = routine.target?.taskId ?? (routine.persistentSession ? routine.sessionTaskId : undefined)
  return tasks.find((task) => task.id === id && isBot(task) && !task.deleting && !task.archived && !task.noWorktree)
}

export function deliveryTab(tabs: readonly TabRow[], bound?: string): string | undefined {
  const id = bound ?? botTab(tabs)
  return tabs.find((tab) => tab.id === id && tab.kind === "engine")?.id
}
