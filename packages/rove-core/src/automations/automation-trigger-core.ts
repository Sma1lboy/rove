import {
  type Automation,
  type AutomationTriggerMode,
  automationTriggerMode,
  formatEventTriggers,
} from "./automation-run-core.ts"
import { type Translate, describeCronWith } from "./cron-core.ts"

export function routineTriggerSubtitle(
  routine: Pick<Automation, "schedule" | "eventTriggers" | "webhook">,
  cronT?: Translate,
): string {
  const cronText = routine.schedule
    ? cronT
      ? (describeCronWith(routine.schedule, cronT) ?? routine.schedule)
      : routine.schedule
    : ""
  const eventsText = formatEventTriggers(routine)
  if (cronText && eventsText) return `${cronText} + ${eventsText}`
  if (eventsText) return `on ${eventsText}`
  return cronText
}

export function routineMode(
  routine: Pick<Automation, "schedule" | "eventTriggers" | "webhook">,
): AutomationTriggerMode {
  return automationTriggerMode(routine)
}

export function matchesRoutineFilter(
  routine: Pick<Automation, "schedule" | "eventTriggers" | "webhook">,
  filter: "all" | "schedule" | "event",
): boolean {
  if (filter === "all") return true
  const mode = automationTriggerMode(routine)
  if (filter === "schedule") return mode === "schedule" || mode === "hybrid"
  return mode === "event" || mode === "hybrid"
}

export function routineWebhookPath(id: string): string {
  return `/hooks/routines/${id}`
}
