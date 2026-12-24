declare const TaskIdBrand: unique symbol
export type TaskId = string & { readonly [TaskIdBrand]: never }

export const toTaskId = (id: string): TaskId => id as TaskId

export type { VendorId } from "./vendor.ts"
import type { AutoFixState } from "@sma1lboy/rove-daemon/auto-fix-ci.ts"
import type {
  TaskDispatcher,
  TaskExtraRepo,
  TaskLinkedWorkItem,
  TaskPRStatus,
  TaskPtyAlias,
  TaskSessionPr,
  TaskStatus,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type {
  TaskDeletionState,
  TaskProgress,
  TaskQuotaResumeState,
  TaskScheduledStart,
  TaskWorkerReport,
} from "@sma1lboy/rove-daemon/daemon/contracts/task-state-contracts.ts"
import type { ObservedLanguage } from "@sma1lboy/rove-daemon/prompts/observed-language.ts"
import type { TaskTodo } from "@sma1lboy/rove-daemon/task-notes.ts"
import type { TaskWorkspace, WireWorkspace } from "@sma1lboy/rove-daemon/workspace.ts"
import type { VendorId } from "./vendor.ts"

export type {
  TaskDeletionState,
  TaskDispatcher,
  TaskLinkedWorkItem,
  TaskPRStatus,
  TaskProgress,
  TaskPtyAlias,
  TaskQuotaResumeState,
  TaskScheduledStart,
  TaskSessionPr,
  TaskStatus,
  TaskWorkerReport,
  TaskExtraRepo,
  TaskWorkspace,
}

export const DEFAULT_TASK_VENDOR: VendorId = "claude"

export const TASK_STATUSES = [
  "backlog",
  "in_progress",
  "in_review",
  "done",
  "canceled",
  "error",
] as const satisfies readonly TaskStatus[]

true satisfies Exclude<TaskStatus, (typeof TASK_STATUSES)[number]> extends never ? true : false

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && (TASK_STATUSES as readonly string[]).includes(value)
}

export type PRCheckState = TaskPRStatus["checkState"]
export type PRLifecycleState = TaskPRStatus["lifecycle"]

export type TaskDeletionPhase = TaskDeletionState["phase"]

export interface TaskRoutineLink {
  readonly automationId: string
}

export interface Task {
  readonly id: TaskId
  readonly title: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath: string
  readonly kind?: "task" | "dir"
  readonly fromProjectRow?: boolean
  readonly noProject?: boolean
  readonly connector?: string
  readonly routine?: TaskRoutineLink
  readonly status: TaskStatus
  readonly pinned?: boolean
  readonly kept?: boolean
  readonly notes?: string
  readonly todos?: readonly TaskTodo[]
  readonly archived?: boolean
  readonly vendor?: VendorId
  readonly command?: string
  readonly prStatus?: TaskPRStatus
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly groupId?: string
  readonly groupTitle?: string
  readonly observedLanguage?: ObservedLanguage
  readonly deletion?: TaskDeletionState
  readonly quotaResume?: TaskQuotaResumeState
  readonly scheduledStart?: TaskScheduledStart
  readonly autoFixCi?: AutoFixState
  readonly linkedWorkItem?: TaskLinkedWorkItem
  readonly dispatcher?: TaskDispatcher
  readonly parentTaskId?: TaskId
  readonly sharesWorkspaceOf?: TaskId
  readonly cwdSubpath?: string
  readonly ptyAlias?: TaskPtyAlias
  readonly deleteBranchPending?: boolean
  readonly keepsCheckpoints?: boolean
  readonly requireReport?: boolean
  readonly engineTitle?: string
  readonly worktreeOnly?: boolean
  readonly worktreeRemoved?: boolean
  readonly prompt?: string
  readonly hasPrompt?: true
  readonly baseRef?: string
  readonly worktreeName?: string
  readonly worktreeRoot?: "projects"
  readonly gitRepo?: string
  readonly extraRepos?: readonly TaskExtraRepo[]
  readonly workspace?: WireWorkspace
  readonly report?: TaskWorkerReport
  readonly progress?: TaskProgress
  readonly sessionPrs?: readonly TaskSessionPr[]
  readonly origin?: TaskOrigin
  readonly repoId?: string
  readonly createdAt: string
  readonly updatedAt: string
}

interface TaskOrigin {
  readonly machineId: string
  readonly hostLabel: string
  readonly stale?: boolean
}

export interface TaskTombstone {
  readonly id: string
  readonly at: string
}

export interface TaskIndex {
  readonly version: 3
  readonly tasks: readonly Task[]
  readonly removed?: readonly TaskTombstone[]
}
