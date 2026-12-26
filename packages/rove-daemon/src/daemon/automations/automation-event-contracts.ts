export const AUTOMATION_EVENT_KINDS = ["ci_failed", "pr_review_requested", "issue_opened", "webhook", "local"] as const

export const OWNER_BACK = "owner-back"

const DATED = /^\d+ \d+ \d+ \d+ \*$/

export function cronAt(at: number): string {
  const d = new Date(Math.ceil(at / 60_000) * 60_000)
  return `${d.getMinutes()} ${d.getHours()} ${d.getDate()} ${d.getMonth() + 1} *`
}

export const isReminder = (row: {
  readonly target?: unknown
  readonly schedule?: string
  readonly eventTriggers?: readonly { readonly filter?: { readonly event?: string } }[]
}): boolean =>
  !!row.target && DATED.test(row.schedule ?? "") && !!row.eventTriggers?.some((t) => t.filter?.event === OWNER_BACK)

export const BOT_ROUTINE_TAG = "bot"

export const isBotWake = (row: Parameters<typeof isReminder>[0] & { readonly tag?: string }): boolean =>
  row.tag === BOT_ROUTINE_TAG || isReminder(row)

export type AutomationEventKind = (typeof AUTOMATION_EVENT_KINDS)[number]

export type AutomationTriggerMode = "schedule" | "event" | "hybrid"

export interface AutomationEventFilter {
  readonly branch?: string
  readonly event?: string
  readonly action?: string
}

export interface AutomationEventTrigger {
  readonly kind: AutomationEventKind
  readonly filter?: AutomationEventFilter
}

export interface AutomationTriggerEvent {
  readonly kind?: AutomationEventKind
  readonly name: string
  readonly action?: string
  readonly branch?: string
  readonly repo?: string
  readonly url?: string
  readonly detail?: string
  readonly summary: string
  readonly external?: { readonly from: string; readonly text: string }
}

export function isAutomationEventKind(value: unknown): value is AutomationEventKind {
  return typeof value === "string" && (AUTOMATION_EVENT_KINDS as readonly string[]).includes(value)
}

export function automationTriggerMode(automation: {
  readonly schedule?: string
  readonly eventTriggers?: readonly AutomationEventTrigger[]
  readonly webhook?: { readonly secret: string }
}): AutomationTriggerMode {
  const hasSchedule = Boolean(automation.schedule)
  const hasEvent = hasAutomationEventTrigger(automation)
  if (hasSchedule && hasEvent) return "hybrid"
  if (hasEvent) return "event"
  return "schedule"
}

export function hasAutomationEventTrigger(automation: {
  readonly eventTriggers?: readonly AutomationEventTrigger[]
  readonly webhook?: { readonly secret: string }
}): boolean {
  return Boolean((automation.eventTriggers && automation.eventTriggers.length > 0) || automation.webhook)
}

export function triggersWantWebhook(triggers: readonly AutomationEventTrigger[] | undefined): boolean {
  return Boolean(triggers?.some((t) => t.kind === "webhook" || t.kind === "issue_opened"))
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function normalizeFilter(value: unknown): AutomationEventFilter | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const branch = nonEmpty(raw.branch)
  const event = nonEmpty(raw.event)
  const action = nonEmpty(raw.action)
  if (!branch && !event && !action) return undefined
  return {
    ...(branch ? { branch } : {}),
    ...(event ? { event } : {}),
    ...(action ? { action } : {}),
  }
}

export function normalizeEventTriggers(value: unknown): AutomationEventTrigger[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: AutomationEventTrigger[] = []
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    const raw = item as Record<string, unknown>
    if (!isAutomationEventKind(raw.kind)) continue
    const filter = normalizeFilter(raw.filter)
    out.push(filter ? { kind: raw.kind, filter } : { kind: raw.kind })
  }
  return out.length > 0 ? out : undefined
}

export function parseEventTriggers(value: unknown): AutomationEventTrigger[] | null {
  if (value === null) return null
  if (!Array.isArray(value)) throw new Error("eventTriggers must be an array or null")
  const out: AutomationEventTrigger[] = []
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("each event trigger must be an object with { kind, filter? }")
    }
    const raw = item as Record<string, unknown>
    if (!isAutomationEventKind(raw.kind)) {
      throw new Error(`event trigger kind must be one of ${AUTOMATION_EVENT_KINDS.join(", ")}`)
    }
    if (
      raw.filter !== undefined &&
      (typeof raw.filter !== "object" || raw.filter === null || Array.isArray(raw.filter))
    ) {
      throw new Error("event trigger filter must be an object")
    }
    const filter = normalizeFilter(raw.filter)
    out.push(filter ? { kind: raw.kind, filter } : { kind: raw.kind })
  }
  return out
}

export function globMatch(pattern: string, value: string): boolean {
  if (pattern === "*") return true
  const parts = pattern.split("*")
  if (parts.length === 1) return pattern === value
  let pos = 0
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? ""
    if (i === 0) {
      if (!value.startsWith(part)) return false
      pos = part.length
    } else if (i === parts.length - 1) {
      if (!value.endsWith(part)) return false
      if (value.length - part.length < pos) return false
    } else {
      const idx = value.indexOf(part, pos)
      if (idx === -1) return false
      pos = idx + part.length
    }
  }
  return true
}

export function matchEventFilter(
  filter: AutomationEventFilter | undefined,
  event: Pick<AutomationTriggerEvent, "name" | "action" | "branch">,
): boolean {
  if (!filter) return true
  if (filter.branch && (!event.branch || !globMatch(filter.branch, event.branch))) return false
  if (filter.event && !globMatch(filter.event, event.name)) return false
  if (filter.action && (!event.action || !globMatch(filter.action, event.action))) return false
  return true
}

export function matchEventTrigger(trigger: AutomationEventTrigger, event: AutomationTriggerEvent): boolean {
  if (event.kind !== trigger.kind) return false
  return matchEventFilter(trigger.filter, event)
}

export function eventPrecheckEnv(event: AutomationTriggerEvent, trigger: "webhook" | "event"): Record<string, string> {
  return {
    ROVE_EVENT_KIND: event.kind ?? trigger,
    ROVE_EVENT_NAME: event.name,
    ROVE_EVENT_ACTION: event.action ?? "",
    ROVE_EVENT_BRANCH: event.branch ?? "",
    ROVE_EVENT_URL: event.url ?? "",
    ROVE_EVENT_SUMMARY: event.summary,
    ...(trigger === "webhook"
      ? {
          ROVE_WEBHOOK_EVENT: event.name,
          ROVE_WEBHOOK_ACTION: event.action ?? "",
        }
      : {}),
  }
}

export function formatEventTrigger(trigger: AutomationEventTrigger): string {
  const f = trigger.filter
  if (!f) return trigger.kind
  const parts: string[] = []
  if (f.event) parts.push(f.action ? `${f.event}.${f.action}` : f.event)
  else if (f.action) parts.push(f.action)
  if (f.branch) parts.push(f.branch)
  return parts.length > 0 ? `${trigger.kind} (${parts.join(", ")})` : trigger.kind
}

export function formatEventTriggers(automation: {
  readonly eventTriggers?: readonly AutomationEventTrigger[]
  readonly webhook?: { readonly secret: string }
}): string {
  const list = automation.eventTriggers?.map(formatEventTrigger) ?? []
  if (list.length > 0) return list.join(", ")
  return automation.webhook ? "webhook" : ""
}
