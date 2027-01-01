import type { ProjectIntent } from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import type {
  TaskDispatcher,
  TaskId,
  TaskRoutineLink,
  TaskWorkspace,
  VendorId,
} from "@sma1lboy/rove-core/types/task.ts"
import type { ExtraRepoInput } from "./multi-repo.ts"

export interface CreateTaskInput {
  readonly id?: string
  readonly repo: string
  readonly title?: string
  readonly branch?: string
  readonly baseRef?: string
  readonly extraRepos?: readonly ExtraRepoInput[]
  readonly worktreeName?: string
  readonly worktreeRoot?: "projects"
  readonly vendor?: VendorId
  readonly command?: string
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly workspace?: TaskWorkspace
  readonly forkFrom?: TaskId
  readonly forkAt?: number
  readonly groupId?: string
  readonly dispatcher?: TaskDispatcher
  readonly worktreeOnly?: boolean
  readonly parentTaskId?: TaskId
  readonly cwdSubpath?: string
  readonly routine?: TaskRoutineLink
  readonly projectIntent?: ProjectIntent
}
