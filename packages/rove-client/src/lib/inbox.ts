import type { GateInboxDetail } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"

export { gateWaitRetries } from "@sma1lboy/rove-daemon/daemon/contracts/gate-contracts.ts"

export const INBOX_SECTIONS = ["decisions", "exceptions", "review", "later"] as const
export type InboxSection = (typeof INBOX_SECTIONS)[number]

interface Episode {
  readonly state: string
  readonly taskId: string | null
  readonly at: number
  readonly later?: boolean
}

export function inboxSection(item: Episode): InboxSection {
  if (item.state === "decision_needed") return "decisions"
  if (item.later) return "later"
  if (item.state === "permission_needed") return "decisions"
  return item.state === "turn_complete" ? "review" : "exceptions"
}

export function inboxCount<T extends Episode>(
  items: readonly T[],
  sections: readonly InboxSection[],
  setOf: (item: T) => string | undefined,
): number {
  const counted = items.filter((item) => !item.later && sections.includes(inboxSection(item)))
  return new Set(counted.map((item) => setOf(item) ?? item)).size
}

export const INBOX_PENDING: readonly InboxSection[] = ["decisions", "exceptions"]
export const INBOX_FINISHED: readonly InboxSection[] = ["review"]

export function orderInbox<T extends Episode>(
  items: readonly T[],
  taskOrder: readonly string[],
  key: (item: T) => string,
): T[] {
  const rank = new Map(taskOrder.map((id, i) => [id, i]))
  const index = (item: T) => rank.get(item.taskId ?? "") ?? Number.MAX_SAFE_INTEGER
  const band = (item: T) => INBOX_SECTIONS.indexOf(inboxSection(item))
  return [...items].sort(
    (a, b) => band(a) - band(b) || a.at - b.at || index(a) - index(b) || key(a).localeCompare(key(b)),
  )
}

const STATE_WORD: Readonly<Record<string, string>> = {
  permission_needed: "needsInput",
  turn_complete: "done",
  rate_limited: "rateLimited",
  dead: "dead",
  restored: "restored",
  routine_failed: "routineFailed",
  report_missing: "reportMissing",
  decision_needed: "decisionNeeded",
}

export function itemStateKey(state: string, detail?: { readonly interrupted?: unknown }): string {
  return `workspace.inbox.state.${detail?.interrupted ? "interrupted" : (STATE_WORD[state] ?? "error")}`
}

export interface Handoff {
  readonly summary: string
  readonly added: number
  readonly deleted: number
  readonly files: number
}

export function handoffOf(
  report: { readonly summary?: string } | null | undefined,
  pr: { readonly additions?: number; readonly deletions?: number } | null | undefined,
  changes: { readonly added: number; readonly deleted: number } | null | undefined,
): Handoff | null {
  const summary =
    report?.summary
      ?.split("\n")
      .find((line) => line.trim())
      ?.trim() ?? ""
  const sized = pr?.additions !== undefined || pr?.deletions !== undefined
  const added = pr?.additions ?? 0
  const deleted = pr?.deletions ?? 0
  const files = sized || !changes ? 0 : changes.added + changes.deleted
  return summary || added || deleted || files ? { summary, added, deleted, files } : null
}

export function gateDeliveryText(
  gate: Pick<GateInboxDetail, "sending" | "wait" | "unsure">,
  translate: (key: string, params?: Record<string, string>) => string,
): string {
  const { wait } = gate
  const key = gate.sending
    ? "sending"
    : gate.unsure
      ? "unsure"
      : wait?.reason === "menu" && wait.detail
        ? "menuAt"
        : wait?.reason === "failed" && wait.detail
          ? "failedWhy"
          : (wait?.reason ?? "owed")
  return translate(`inbox.delivery.${key}`, { detail: wait?.detail ?? "" })
}
