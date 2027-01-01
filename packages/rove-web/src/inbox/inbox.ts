import { type InboxSection, gateWaitRetries, inboxSection, orderInbox } from "@sma1lboy/rove-client/lib/inbox.ts"
import type { MarkName } from "@sma1lboy/rove-ui/glyph.tsx"
import type { AttentionRow, GateRow, TabRow, TasksPayload } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { span } from "../lib/when.ts"
import type { Tone } from "../rail/rail-glyphs.ts"

export interface InboxBadge {
  readonly glyph: string
  readonly mark: MarkName
  readonly tone: Tone
  readonly stateKey: string
}

export function inboxBadge(state: string, interrupted = false, owed?: GateRow): InboxBadge {
  if (owed?.sending) return { glyph: "…", mark: "clock", tone: "attention", stateKey: "chatbar.sending" }
  if (owed?.wait && gateWaitRetries(owed.wait))
    return { glyph: "◷", mark: "clock", tone: "attention", stateKey: `inbox.state.answer_${owed.wait.reason}` }
  if (owed?.wait?.reason === "closed" || owed?.wait?.reason === "archived")
    return { glyph: "!", mark: "alert", tone: "warning", stateKey: `inbox.state.answer_${owed.wait.reason}` }
  if (owed) return { glyph: "!", mark: "alert", tone: "warning", stateKey: "inbox.state.answerWaiting" }
  if (interrupted) return { glyph: "!", mark: "alert", tone: "attention", stateKey: "inbox.state.interrupted" }
  switch (state) {
    case "permission_needed":
      return { glyph: "?", mark: "question", tone: "warning", stateKey: "inbox.state.needsInput" }
    case "turn_complete":
      return { glyph: "✓", mark: "check", tone: "success", stateKey: "inbox.state.done" }
    case "rate_limited":
      return { glyph: "◷", mark: "clock", tone: "warning", stateKey: "inbox.state.rateLimited" }
    case "dead":
      return { glyph: "†", mark: "dead", tone: "attention", stateKey: "inbox.state.dead" }
    case "restored":
      return { glyph: "!", mark: "alert", tone: "attention", stateKey: "inbox.state.restored" }
    case "decision_needed":
      return { glyph: "?", mark: "question", tone: "warning", stateKey: "inbox.state.decision" }
    case "routine_failed":
      return { glyph: "↻", mark: "retry", tone: "attention", stateKey: "inbox.state.routineFailed" }
    case "report_missing":
      return { glyph: "!", mark: "alert", tone: "warning", stateKey: "inbox.state.reportMissing" }
    default:
      return { glyph: "!", mark: "alert", tone: "attention", stateKey: "inbox.state.error" }
  }
}

export function compactAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return span(s, "second")
  const m = Math.round(s / 60)
  if (m < 60) return span(m, "minute")
  const h = Math.round(m / 60)
  if (h < 48) return span(h, "hour")
  return span(Math.round(h / 24), "day")
}

export const isRoutineState = (state: string): boolean => state === "routine_failed"

const keyOf = (row: Pick<AttentionRow, "taskId" | "tabId">) => `${row.taskId ?? ""}:${row.tabId ?? ""}`

export function availableAttention(
  payload: Pick<TasksPayload, "attention" | "tasks"> | null,
  tabs: Readonly<Record<string, readonly Pick<TabRow, "id">[]>>,
): AttentionRow[] {
  if (!payload) return []
  const live = new Set(payload.tasks.filter((task) => !task.deleting).map((task) => task.id))
  return payload.attention.filter((row) => {
    if (row.gateId || row.state === "decision_needed" || isRoutineState(row.state)) return true
    if (!row.taskId || !live.has(row.taskId)) return false
    return (
      row.state === "report_missing" || !row.tabId || tabs[row.taskId]?.some((tab) => tab.id === row.tabId) !== false
    )
  })
}

type Waiting = Pick<TasksPayload, "attention" | "tasks"> & { readonly gates?: TasksPayload["gates"] }

function countIn(
  sections: readonly InboxSection[],
  payload: Waiting | null,
  tabs: Parameters<typeof availableAttention>[1],
): number {
  const groups = new Map(payload?.gates?.map((gate) => [gate.id, gate.status === "answered" ? undefined : gate.group]))
  const rows = availableAttention(payload, tabs).filter((row) => !row.later && sections.includes(inboxSection(row)))
  return new Set(rows.map((row) => groups.get(row.gateId ?? "") ?? row)).size
}

export const pendingCount = (payload: Waiting | null, tabs: Parameters<typeof availableAttention>[1]): number =>
  countIn(["decisions", "exceptions"], payload, tabs)

export const finishedCount = (payload: Waiting | null, tabs: Parameters<typeof availableAttention>[1]): number =>
  countIn(["review"], payload, tabs)

export const inboxName = (pending: number, finished: number): string =>
  `${pending > 0 ? t("rail.inbox", { count: pending }) : t("rail.tabs.inbox")}, ${t(finished === 1 ? "inbox.finishedOne" : "inbox.finished", { count: finished })}`

export function sortAttention(rows: readonly AttentionRow[], taskOrder: readonly string[]): AttentionRow[] {
  return orderInbox(rows, taskOrder, (row) => row.episodeKey ?? keyOf(row))
}

export function nextAttention(
  rows: readonly AttentionRow[],
  taskOrder: readonly string[],
  current: { taskId: string | null; tabId: string | null },
): AttentionRow | null {
  const live = new Set(taskOrder)
  const ordered = sortAttention(rows, taskOrder).filter(
    (row) => !row.later && (isRoutineState(row.state) || row.taskId === null || live.has(row.taskId)),
  )
  if (ordered.length === 0) return null
  const i = current.taskId === null ? -1 : ordered.findIndex((row) => keyOf(row) === keyOf(current))
  if (i < 0 || ordered.length === 1) return ordered[0] ?? null
  return ordered[(i + 1) % ordered.length] ?? null
}

export const PEEK_LINES = 12

export type PeekTail = string[] | null | "unreadable"

export function nextPeekTail(cur: PeekTail, read: string[] | "failed"): PeekTail {
  if (read !== "failed") return read
  return Array.isArray(cur) ? cur : "unreadable"
}

export interface TerminalReply {
  readonly terminal?: { readonly tail?: readonly string[] }
}

export function tailOf(reply: TerminalReply): string[] {
  const rows = (reply.terminal?.tail ?? []).map((line) => line.trimEnd())
  let end = rows.length
  while (end > 0 && rows[end - 1] === "") end--
  let start = 0
  while (start < end && rows[start] === "") start++
  return rows.slice(Math.max(start, end - PEEK_LINES), end)
}
