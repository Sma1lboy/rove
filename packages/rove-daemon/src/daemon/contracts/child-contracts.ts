import type { DaemonTask, TaskDispatcher, TaskPtyAlias, VendorId } from "./contracts.ts"

export interface TaskDeleteOptions {
  readonly force?: boolean
  readonly deleteBranch?: boolean
  readonly cascade?: boolean
}

export interface LostWork {
  readonly names: readonly string[]
  readonly reason?: string
}

export interface RemovalNews {
  readonly salvaged?: { readonly ref: string; readonly commit: string }
  readonly lost?: LostWork
}

export interface CheckpointsLeft {
  readonly taskId: string
  readonly to: string
  readonly count: number | null
}

export interface SpawnChildInput {
  readonly parentTaskId: string
  readonly worktreeOnly?: boolean
  readonly worktree: boolean
  readonly baseRef?: string
  readonly isolateIn?: string
  readonly title?: string
  readonly vendor?: VendorId
  readonly command?: string
  readonly prompt?: string
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly groupId?: string
  readonly branch?: string
  readonly worktreeName?: string
  readonly lazy?: boolean
  readonly dispatcher?: TaskDispatcher
}

export interface SpawnChildResult {
  readonly task: DaemonTask
  readonly parentDirty: boolean
  readonly sharedLinks: string[]
}

export interface MigratedChildInput {
  readonly parentTaskId: string
  readonly title: string
  readonly vendor?: VendorId
  readonly command?: string
  readonly ptyAlias?: TaskPtyAlias
}
