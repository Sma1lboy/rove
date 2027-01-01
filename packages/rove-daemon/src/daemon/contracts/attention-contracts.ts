import type { DeliveryMissingCause } from "./delivery-contracts.ts"
import { type GateInboxDetail, gateInboxKey } from "./gate-contracts.ts"

export type EngineActivityKind =
  | "session-start"
  | "turn-start"
  | "turn-complete"
  | "turn-failed"
  | "turn-interrupted"
  | "awaiting-input"
  | "session-end"
  | "tool-pre"
  | "tool-post"
  | "tool-failed"
  | "pre-compact"
  | "post-compact"
  | "subagent-start"
  | "subagent-stop"

export const AUTO_CONTINUE_KEY = "sessions.autoContinue"

export const CONTINUE_NOTE = "[ROVE CONTINUE]"

export interface TurnInterruption {
  readonly reason: "engine_exit" | "restart" | "limit"
  readonly startedAt: number
  readonly stoppedAt: number
  readonly resumingAt?: number
  readonly needs?: string
  readonly autoAt?: number
  readonly stays?: "asking" | "again" | "storm"
  readonly error?: string
}

export interface EngineActivityDetail {
  readonly interrupted?: TurnInterruption
  readonly failure?: "rate_limit" | "billing" | "transient" | "other"
  readonly waiting?: "permission" | "input"
  readonly screen?: true
  readonly pane?: string
  readonly tool?: { readonly name?: string; readonly id?: string }
  readonly compact?: { readonly trigger?: "manual" | "auto" }
  readonly subagent?: { readonly type?: string; readonly id?: string }
  readonly note?: string
  readonly quiet?: true
  readonly exit?: {
    readonly code?: number | null
    readonly signal?: string | null
    readonly lastLine?: string
  }
  readonly routine?: {
    readonly automationId: string
    readonly name: string
    readonly status: string
    readonly error?: string
  }
  readonly delivery?: {
    readonly id: string
    readonly cause: Exclude<DeliveryMissingCause, "rate-limited">
  }
  readonly gate?: GateInboxDetail
}

export type TaskActivityState =
  | "idle"
  | "running"
  | "turn_complete"
  | "rate_limited"
  | "permission_needed"
  | "error"
  | "dead"

export const ATTENTION_INBOX_STATES = [
  "turn_complete",
  "permission_needed",
  "error",
  "rate_limited",
  "dead",
  "restored",
  "routine_failed",
  "report_missing",
  "decision_needed",
] as const

export function isRoutineInboxState(state: unknown): boolean {
  return state === "routine_failed"
}

export type AttentionInboxState = (typeof ATTENTION_INBOX_STATES)[number]

export function isAttentionInboxState(value: unknown): value is AttentionInboxState {
  return typeof value === "string" && (ATTENTION_INBOX_STATES as readonly string[]).includes(value)
}

export function itemTab(item: { tabId: string | null; detail?: EngineActivityDetail }): string | null {
  return item.tabId && item.detail?.pane ? `${item.tabId}::${item.detail.pane}` : item.tabId
}

export function attentionInboxItemKey(item: {
  taskId: string | null
  tabId: string | null
  state?: AttentionInboxState
  detail?: EngineActivityDetail
}): string {
  if (isRoutineInboxState(item.state) && item.detail?.routine)
    return `\u0000${item.state}\u0000${item.detail.routine.automationId}`
  if (item.state === "report_missing" && item.detail?.delivery) return `\u0000delivery\u0000${item.detail.delivery.id}`
  if (item.state === "decision_needed" && item.detail?.gate) return gateInboxKey(item.detail.gate.id)
  return `${item.taskId}\0${itemTab(item) ?? ""}`
}

export interface AttentionInboxItem {
  readonly taskId: string | null
  readonly tabId: string | null
  readonly state: AttentionInboxState
  readonly detail?: EngineActivityDetail
  readonly later?: boolean
  readonly movedOn?: boolean
  readonly unread: boolean
  readonly at: number
}
