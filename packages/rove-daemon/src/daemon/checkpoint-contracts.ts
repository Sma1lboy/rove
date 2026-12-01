export interface CheckpointRecord {
  readonly n: number
  readonly ref: string
  readonly commit: string
  readonly tree: string
  readonly at: string
  readonly tabId?: string
}

export type TakeCheckpointResult =
  | {
      readonly created: true
      readonly checkpoint: CheckpointRecord
      readonly uncaptured: readonly string[]
    }
  | { readonly created: false; readonly checkpoint: CheckpointRecord }

export interface RewindResult {
  readonly target: CheckpointRecord
  readonly undo: CheckpointRecord
  readonly uncaptured: readonly string[]
}

export interface CheckpointOrchestrator {
  canCheckpoint(id: string): boolean
  checkpointScope(id: string): { ownerId: string; sharerIds: string[] }
  takeCheckpoint(id: string, opts?: { tabId?: string }): Promise<TakeCheckpointResult>
  listCheckpoints(id: string): Promise<CheckpointRecord[]>
  rewindToCheckpoint(id: string, n: number): Promise<RewindResult>
  exportBranch(id: string): Promise<{ branch: string; commit: string }>
}
