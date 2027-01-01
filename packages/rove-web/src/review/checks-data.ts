import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { ago, span, spans } from "../lib/when.ts"
import { codeAway } from "./code-home.ts"

export type CheckState = "fail" | "pending" | "pass" | "skipped"

export interface CheckRow {
  readonly name: string
  readonly state: CheckState
  readonly durationMs: number | null
  readonly startedAt?: number | null
  readonly completedAt?: number | null
  readonly url: string
  readonly runId: string | null
}

export type ChecksReply =
  | { readonly outcome: "none" }
  | { readonly outcome: "unavailable"; readonly detail: string }
  | {
      readonly outcome: "ok"
      readonly total: number
      readonly checks: readonly CheckRow[]
      readonly mergeable: string
      readonly mergeState: string
      readonly review: string
      readonly draft: boolean
    }

export type LogReply =
  | { readonly outcome: "ok"; readonly tail: string }
  | { readonly outcome: "none" }
  | { readonly outcome: "unavailable"; readonly detail: string }

export function hasChecks(task: TaskRow): boolean {
  const pr = task.pr
  return (
    !!pr && pr.number !== undefined && !codeAway(task) && (pr.lifecycle === "open" || pr.lifecycle === "ready_to_merge")
  )
}

export function checkCounts(checks: readonly CheckRow[]): Record<CheckState, number> {
  const counts = { fail: 0, pending: 0, pass: 0, skipped: 0 }
  for (const check of checks) counts[check.state]++
  return counts
}

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return span(s, "second")
  const m = Math.floor(s / 60)
  if (m < 60) return spans([m, "minute"], [s % 60, "second"])
  return spans([Math.floor(m / 60), "hour"], [m % 60, "minute"])
}

export function checkTiming(check: CheckRow, now: number): string | null {
  const { startedAt, completedAt, durationMs } = check
  if (check.state === "pending") {
    return startedAt ? t("files.checks.runningFor", { elapsed: duration(now - startedAt) }) : null
  }
  const parts = [durationMs === null ? null : duration(durationMs), completedAt ? ago(completedAt, now) : null]
  return parts.filter(Boolean).join(" · ") || null
}

export type MergeTone = "success" | "warning" | "attention"
export interface MergePart {
  readonly key: string
  readonly tone: MergeTone
}

export function mergeParts(view: {
  mergeable: string
  mergeState: string
  review: string
  draft: boolean
}): MergePart[] {
  const parts: MergePart[] = []
  const state = view.mergeState.toUpperCase()
  if (view.draft) parts.push({ key: "files.merge.draft", tone: "warning" })
  if (view.mergeable.toUpperCase() === "CONFLICTING" || state === "DIRTY") {
    parts.push({ key: "files.merge.conflicts", tone: "attention" })
  } else if (state === "BEHIND") parts.push({ key: "files.merge.behind", tone: "warning" })
  else if (state === "UNSTABLE") parts.push({ key: "files.merge.unstable", tone: "warning" })
  else if (state === "BLOCKED") parts.push({ key: "files.merge.blocked", tone: "warning" })
  else if (state === "CLEAN" && !view.draft) parts.push({ key: "files.merge.clean", tone: "success" })
  const review = view.review.toUpperCase()
  if (review === "APPROVED") parts.push({ key: "files.merge.approved", tone: "success" })
  else if (review === "CHANGES_REQUESTED") parts.push({ key: "files.merge.changes", tone: "attention" })
  else if (review === "REVIEW_REQUIRED") parts.push({ key: "files.merge.reviewRequired", tone: "warning" })
  return parts
}

const URGENCY: readonly MergeTone[] = ["attention", "warning", "success"]
export function mostUrgent<T extends { readonly tone: MergeTone }>(states: readonly T[]): T | undefined {
  return [...states].sort((a, b) => URGENCY.indexOf(a.tone) - URGENCY.indexOf(b.tone))[0]
}
