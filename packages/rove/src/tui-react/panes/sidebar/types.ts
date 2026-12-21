import type { UsageSnapshotMap } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import type { RowTokenMap, TaskEngineState, TaskJobState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { TaskSortMode } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { WorktreeChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { TaskCopyField } from "../../../tui/lib/task-actions"
import type { SidebarNav } from "../../../tui/panes/sidebar/nav-core"

export type SidebarTaskCallbacks = {
  onDeleteRequest?: (taskId: string) => void
  onLandRequest?: (taskId: string) => void
  onOpenScratch?: (vendor: VendorId | undefined) => void
  onArchiveRequest?: (taskId: string) => void
  onLocalMergeRequest?: (taskId: string) => void
  moveMode?: boolean
  onMoveRequest?: (taskId: string, delta: -1 | 1) => void
  onMoveModeExit?: () => void
  onForgetProjectRequest?: (repo: string) => void
  onMoveProjectRequest?: (repo: string, target: string, side: "before" | "after") => void
  onRenameRequest?: (taskId: string) => void
  onPinRequest?: (taskId: string) => void
  isNotificationsMuted?: (taskId: string) => boolean
  onToggleMuteRequest?: (taskId: string) => void
  onSetStatusRequest?: (taskId: string) => void
  onMoveToProjectRequest?: (taskId: string) => void
  onCopyRequest?: (taskId: string, field: TaskCopyField, tabId?: string) => void
  onNewTaskFromBranchRequest?: (taskId: string) => void
  onRunAgainRequest?: (taskId: string) => void
  onOpenEditorRequest?: (taskId: string) => void
  onRenameBranchRequest?: (taskId: string) => void
  onChangeEngineRequest?: (taskId: string) => void
  onFixChecksRequest?: (taskId: string) => void
  onRerunChecksRequest?: (taskId: string) => void
  onSyncBaseRequest?: (taskId: string) => void
  onResolveConflictsRequest?: (taskId: string) => void
  onAbortOperationRequest?: (taskId: string) => void
  onFieldNotesRequest?: (repo: string) => void
}

export type SidebarProps = SidebarTaskCallbacks & {
  nav?: SidebarNav
  onNavChange?: (nav: SidebarNav) => void
  tasks: readonly Task[]
  selectedId: string | null
  onSelect: (id: string) => void
  onActivate?: (taskId: string) => void
  focused?: boolean
  sortMode?: TaskSortMode
  projectFilter?: string | null
  onSearchActiveChange?: (active: boolean) => void
  width?: number
  headerStatus?: { label: string; emphasize: boolean } | null
  onHeaderStatusClick?: () => void
  updateChip?: { label: string } | null
  onUpdateChipClick?: () => void
  onAddTask?: (repo?: string) => void
  usage?: ReadableState<UsageSnapshotMap | null>
  usageVendor?: string
  onOpenSettings?: () => void
  engineState?: ReadonlyMap<string, TaskEngineState>
  engineTabState?: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>
  engineLifecycle?: ReadonlyMap<string, { readonly subagents: number }>
  taskJobs?: ReadonlyMap<string, TaskJobState>
  rowTokens?: RowTokenMap
  worktreeChanges?: ReadonlyMap<string, WorktreeChanges | null> | null
}
