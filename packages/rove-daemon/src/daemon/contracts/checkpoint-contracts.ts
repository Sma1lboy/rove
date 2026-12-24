import type { WorkspaceRemount } from "../../workspace.ts"

export interface LargeFiles {
  readonly count: number
  readonly names: readonly string[]
}

export interface CheckpointRecord {
  readonly n: number
  readonly ref: string
  readonly commit: string
  readonly tree: string
  readonly head?: string
  readonly at: string
  readonly tabId?: string
  readonly who?: string
  readonly kind?: CheckpointKind
  readonly by?: readonly string[]
  readonly notes?: string
  readonly of?: number
  readonly to?: number
  readonly wrote?: string
  readonly ask?: string
  readonly large?: LargeFiles
}

export const follows = (before: CheckpointRecord | undefined, next: CheckpointRecord): boolean =>
  before !== undefined && next.n === before.n + 1

export const END_SLACK_MS = 5_000

export type CheckpointKind = "start" | "end" | "undo" | "rewind"

export interface TakeCheckpointOpts {
  readonly tabId?: string
  readonly who?: string
  readonly kind?: CheckpointKind
  readonly by?: readonly string[]
  readonly now?: Date
}

export type TakeCheckpointResult =
  | {
      readonly created: true
      readonly checkpoint: CheckpointRecord
      readonly uncaptured: readonly string[]
    }
  | { readonly created: false; readonly checkpoint: CheckpointRecord }

export type RewindOwner = "mine" | "mixed" | "hand" | "other" | "upstream" | "ignored" | "missing"

export interface RewindFile {
  readonly path: string
  readonly change: "added" | "modified" | "deleted"
  readonly owner: RewindOwner
  readonly reverts: boolean
  readonly staged?: boolean
  readonly added?: number
  readonly removed?: number
}

export interface RewindPlan {
  readonly target: CheckpointRecord
  readonly token: string
  readonly files: readonly RewindFile[]
  readonly commits: number
  readonly pushed: number
  readonly old?: boolean
  readonly repos?: readonly string[]
  readonly large?: LargeFiles
  readonly cut?: number
  readonly aside?: readonly string[]
}

export interface RewindRequest {
  readonly to: number
  readonly undo?: boolean
  readonly who?: string
  readonly running?: readonly string[]
  readonly shared?: boolean
  readonly includeHand?: boolean
  readonly expect?: string
  readonly ask?: string
}

export interface RewindResult {
  readonly target: CheckpointRecord
  readonly undo: CheckpointRecord
  readonly uncaptured: readonly string[]
  readonly files?: readonly RewindFile[]
  readonly already?: boolean
  readonly aside?: readonly string[]
}

export interface FolderLookup {
  readonly recent?: boolean
}

export interface CheckpointOrchestrator {
  canCheckpoint(id: string, lookup?: FolderLookup): boolean
  checkpointScope(id: string, lookup?: FolderLookup): { ownerId: string; sharerIds: string[] }
  takeCheckpoint(id: string, opts?: TakeCheckpointOpts): Promise<TakeCheckpointResult>
  listCheckpoints(id: string): Promise<CheckpointRecord[]>
  planRewind(id: string, req: RewindRequest): Promise<RewindPlan>
  rewindToCheckpoint(id: string, req: RewindRequest): Promise<RewindResult>
  settleRewinds?(): Promise<void>
  exportBranch(id: string): Promise<{ branch: string; commit: string }>
  remountWorkspace(id: string): Promise<WorkspaceRemount | null>
}
