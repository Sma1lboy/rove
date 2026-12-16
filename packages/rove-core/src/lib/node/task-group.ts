import type { TaskActivityState } from "../../engine/hooks/hook-events"
import { rollupPr } from "../../orchestrator/task-tree"
import type { TaskExtraRepo, TaskPRStatus, TaskStatus, TaskWorkerReport } from "../../types/task"

export const TASK_GROUPS = ["waiting-on-you", "landing", "ready-for-review", "working", "idle", "unknown"] as const

export type TaskGroup = (typeof TASK_GROUPS)[number]

export function taskGroupRank(group: TaskGroup): number {
  return TASK_GROUPS.indexOf(group)
}

export const ERROR_SETTLE_MS = 20_000

export const DEAD_SETTLE_MS = 60_000

export interface TaskActivitySignal {
  readonly state: TaskActivityState
  readonly at: number
}

interface TaskGroupTask {
  readonly status: TaskStatus
  readonly report?: TaskWorkerReport
  readonly prStatus?: TaskPRStatus
  readonly extraRepos?: readonly TaskExtraRepo[]
  readonly deletion?: { readonly phase: "queued" | "running" | "error" }
  readonly quotaResume?: { readonly resumeAt: string }
}

export interface TaskGroupInput {
  readonly task: TaskGroupTask
  readonly activity?: TaskActivitySignal | null
  readonly tabAlive?: boolean | null
  readonly now: number
}

function actedOn(task: TaskGroupTask): boolean {
  if (task.status === "done" || task.status === "canceled") return true
  const lifecycle = rollupPr(task)?.lifecycle
  return lifecycle === "merged" || lifecycle === "closed"
}

function autoResumes(task: TaskGroupTask, now: number): boolean {
  const at = task.quotaResume?.resumeAt
  if (!at) return false
  const ms = Date.parse(at)
  return !Number.isNaN(ms) && ms > now
}

export function deriveTaskGroup(input: TaskGroupInput): TaskGroup {
  const { task, now } = input
  const activity = input.activity ?? null
  const state = activity?.state
  const age = activity ? Math.max(0, now - activity.at) : 0

  if (task.deletion?.phase === "error") return "waiting-on-you"
  if (state === "permission_needed") return "waiting-on-you"
  if (state === "rate_limited" && !autoResumes(task, now)) return "waiting-on-you"
  if (state === "error" && age >= ERROR_SETTLE_MS) return "waiting-on-you"
  if (activity && !task.report && age >= DEAD_SETTLE_MS && (state === "dead" || input.tabAlive === false))
    return "waiting-on-you"

  if (state === "running" && input.tabAlive !== false) return "working"
  if (state === "rate_limited") return "working"

  const pr = rollupPr(task)
  if (
    (pr?.lifecycle === "open" || pr?.lifecycle === "ready_to_merge") &&
    (pr.reviewDecision ?? "").toUpperCase() === "APPROVED"
  )
    return "landing"

  if ((task.report !== undefined || state === "turn_complete") && !actedOn(task)) return "ready-for-review"

  return activity ? "idle" : "unknown"
}

export function taskGroupOf(input: TaskGroupInput): { readonly group: TaskGroup; readonly rank: number } {
  const group = deriveTaskGroup(input)
  return { group, rank: taskGroupRank(group) }
}
