import { type DotLook, dotLook } from "@sma1lboy/rove-core/lib/status-dots.ts"
import type { RowStatus, TabRow, TaskRow, TaskRowPr } from "rove-bridge/protocol"

export type Tone = "accent" | "muted" | "attention" | "warning" | "success" | "info" | "ink"

export type { DotLook }

export const LOOK_TONE: Readonly<Record<DotLook, Tone>> = {
  working: "info",
  waiting: "warning",
  error: "attention",
  done: "success",
  idle: "muted",
}

export const NERD = {
  prOpen: "\u{f407}",
  prMerged: "\u{f419}",
  prClosed: "\u{f4dc}",
} as const

export interface StatusMark {
  readonly look: DotLook
  readonly tone: Tone
}

export function statusMark(status: RowStatus | undefined): StatusMark {
  const look = dotLook(status)
  return { look, tone: LOOK_TONE[look] }
}

export function agentless(task: TaskRow, tabs: readonly TabRow[] | undefined): boolean {
  if (Object.values(task.tabStatus ?? {}).some((tab) => tab.engine)) return false
  if (!task.engine?.id) return true
  return !!tabs?.length && !tabs.some((tab) => tab.kind === "engine")
}

export function needsPerson(task: TaskRow): boolean {
  return task.rowStatus?.kind === "needs-input" || task.rowStatus?.kind === "attention"
}

const URGENCY: Readonly<Record<RowStatus["kind"], number>> = {
  busy: 0,
  attention: 1,
  "needs-input": 2,
  running: 3,
  unseen: 4,
  idle: 5,
}

export function mostUrgentStatus(tasks: readonly TaskRow[]): RowStatus | undefined {
  let best: RowStatus | undefined
  for (const { rowStatus: status } of tasks) {
    if (!status) continue
    if (!best || URGENCY[status.kind] < URGENCY[best.kind]) best = status
    else if (status.kind === best.kind && status.since > best.since) best = status
  }
  return best
}

export interface PrMark {
  readonly glyph: string
  readonly tone: "text-success" | "text-warning" | "text-error" | "text-merged" | "text-muted"
  readonly state: "open" | "merged" | "closed"
  readonly checks?: "conflict" | "failing" | "passing" | "pending"
}

export function prMarkOf(pr: TaskRowPr | null | undefined, chip: TaskRow["prChip"] | undefined): PrMark | null {
  if (!pr) return null
  if (pr.lifecycle === "merged") return { glyph: NERD.prMerged, tone: "text-merged", state: "merged" }
  if (pr.lifecycle === "closed") return { glyph: NERD.prClosed, tone: "text-muted", state: "closed" }
  if (pr.lifecycle !== "open" && pr.lifecycle !== "ready_to_merge" && pr.lifecycle !== "unknown") return null
  const checks =
    chip === "conflict"
      ? "conflict"
      : chip === "failing"
        ? "failing"
        : chip === "passing"
          ? "passing"
          : pr.checkState === "pending"
            ? "pending"
            : undefined
  const tone = checks === "conflict" ? "text-warning" : checks === "failing" ? "text-error" : "text-success"
  return { glyph: NERD.prOpen, tone, state: "open", ...(checks ? { checks } : {}) }
}

export function prMark(task: Pick<TaskRow, "pr" | "prChip">): PrMark | null {
  return prMarkOf(task.pr, task.prChip)
}

export function sessionPrMark(pr: TaskRowPr): PrMark | null {
  const chip =
    (pr.mergeable ?? "").toUpperCase() === "CONFLICTING"
      ? "conflict"
      : pr.checkState === "failing"
        ? "failing"
        : pr.checkState === "passing"
          ? "passing"
          : null
  return prMarkOf(pr, chip)
}

export function leadPrMark(marks: readonly PrMark[]): PrMark | undefined {
  const rank = (mark: PrMark) =>
    mark.state === "open"
      ? mark.checks === "conflict" || mark.checks === "failing"
        ? 0
        : 1
      : mark.state === "merged"
        ? 2
        : 3
  return [...marks].sort((a, b) => rank(a) - rank(b))[0]
}
