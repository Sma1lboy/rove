import type { SkipVerdict } from "./runnability-contracts.ts"

export type DeliverySource = "routine" | "send" | "gate-answer"

export type DeliveryStatus = "awaiting" | "reported" | "missing" | "skipped" | "quiet"

export type DeliveryOutcome = "done" | "partial" | "blocked" | "failed"

export const DELIVERY_OUTCOMES: readonly DeliveryOutcome[] = ["done", "partial", "blocked", "failed"]

export type DeliveryMissingCause =
  | "turn-complete"
  | "turn-failed"
  | "engine-dead"
  | "stalled"
  | "interrupted"
  | "session-end"
  | "rate-limited"
  | "transient-failure"

export interface DeliveryReport {
  readonly outcome: DeliveryOutcome
  readonly summary: string
  readonly evidence: readonly string[]
  readonly next?: string
  readonly at: string
}

export interface Delivery {
  readonly id: string
  readonly taskId: string
  readonly tabId: string | null
  readonly source: DeliverySource
  readonly automationRunId?: string
  readonly gateId?: string
  readonly from?: { readonly taskId: string; readonly tabId: string }
  readonly promptHead: string
  readonly at: string
  readonly status: DeliveryStatus
  readonly turnStartedAt?: string
  readonly turnEndedAt?: string
  readonly missing?: { readonly cause: DeliveryMissingCause; readonly note?: string; readonly at: string }
  readonly report?: DeliveryReport
  readonly dismissedAt?: string
  readonly skipped?: SkipVerdict
  readonly repeats?: number
}

export const missingText = ({ cause, note }: NonNullable<Delivery["missing"]>): string =>
  note ? `${cause}: ${note}` : cause

export const DELIVERY_SUMMARY_MAX_CHARS = 32_000
export const DELIVERY_EVIDENCE_MAX_ITEMS = 50
export const DELIVERY_EVIDENCE_MAX_CHARS = 2_000
export const DELIVERY_NEXT_MAX_CHARS = 4_000
export const DELIVERY_PROMPT_HEAD_CHARS = 200
export const MAX_DELIVERIES_PER_TASK = 50
export const RECENT_DELIVERIES_DEFAULT_LIMIT = 200
export const DELIVERY_STALL_MS = 10 * 60_000

export function deliveryFooter(deliveryId: string, api: string): string {
  return `[ROVE] When this turn ends, report: ${api} report --delivery ${deliveryId} --outcome done|partial|blocked|failed --summary … [--evidence …]… [--next …]`
}
