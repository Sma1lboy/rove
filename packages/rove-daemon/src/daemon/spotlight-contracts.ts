export interface SpotlightRecord {
  readonly taskId: string
  readonly workspaceTaskId: string
  readonly repo: string
  readonly worktreePath: string
  readonly branch: string
  readonly baseHead: string
  readonly baselineRef: string
  readonly startedAt: string
  readonly lastSyncedAt: string
  readonly syncCount: number
  readonly uncaptured: readonly string[]
  readonly lastError?: string
}

export interface SpotlightTarget {
  readonly taskId: string
  readonly workspaceTaskId: string
  readonly repo: string
  readonly worktreePath: string
  readonly branch: string
}

export interface SpotlightEnableResult {
  readonly active: true
  readonly alreadyActive: boolean
  readonly spotlight: SpotlightRecord
}

export interface SpotlightDisableResult {
  readonly active: false
  readonly stopped: boolean
  readonly restored: boolean
  readonly recovered?: boolean
  readonly spotlight: SpotlightRecord | null
}

export interface SpotlightStatusResult {
  readonly active: boolean
  readonly spotlight: SpotlightRecord | null
  readonly spotlights: readonly SpotlightRecord[]
}

export interface SpotlightController {
  enable(target: SpotlightTarget): Promise<SpotlightEnableResult>
  disable(filter?: { readonly repo?: string; readonly taskId?: string }): Promise<SpotlightDisableResult>
  status(filter?: { readonly repo?: string; readonly taskId?: string }): SpotlightStatusResult
  stopForTask(taskId: string): Promise<boolean>
  stopForWorktree(worktreePath: string): Promise<boolean>
  hasActive(): boolean
  closeAll(): Promise<void>
}
