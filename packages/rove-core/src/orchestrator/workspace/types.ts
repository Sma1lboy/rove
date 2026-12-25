import type {
  CheckpointRecord,
  RewindPlan,
  RewindRequest,
  RewindResult,
  TakeCheckpointOpts,
  TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { WorkspaceBackendId, WorkspaceCapabilities, WorkspaceRemount } from "@sma1lboy/rove-daemon/workspace.ts"
import type { RemoveOpts } from "../worktree/manager-remove.ts"

export type { WorkspaceBackendId, WorkspaceCapabilities, WorkspaceRemount }

export interface MaterializeSpec {
  readonly repo: string
  readonly slug: string
  readonly branch: string
  readonly baseRef?: string
  readonly onProgress?: (percent: number) => void
  readonly path?: string
  readonly forkFrom?: string
  readonly pooled?: boolean
  readonly root?: "projects"
}

export interface WorkspaceHandle {
  readonly backend: WorkspaceBackendId
  readonly path: string
  readonly ref?: string
}

export interface DisposeTarget {
  readonly path: string
  readonly repo?: string
  readonly branch?: string
}

export interface WorkspaceCheckpointer {
  take(path: string, opts?: TakeCheckpointOpts): Promise<TakeCheckpointResult>
  list(path: string): Promise<CheckpointRecord[]>
  rewind(path: string, req: RewindRequest): Promise<RewindResult>
  plan?(path: string, req: RewindRequest): Promise<RewindPlan>
}

export interface WorkspaceBackend {
  readonly id: WorkspaceBackendId
  readonly capabilities: WorkspaceCapabilities
  preflight?(): Promise<void>
  materialize(spec: MaterializeSpec): Promise<WorkspaceHandle>
  dispose(target: DisposeTarget, opts: Omit<RemoveOpts, "repo" | "branch">): Promise<void>
  remount?(path: string): Promise<WorkspaceRemount | null>
  dirtyPaths?(path: string): Promise<readonly string[]>
  readonly checkpoints?: WorkspaceCheckpointer
  exportBranch?(target: DisposeTarget & { repo: string; branch: string }): Promise<{ branch: string; commit: string }>
}
