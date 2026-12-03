/** @jsxImportSource @opentui/react */

import type { TaskSortMode } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { MUTED_TASKS_KEY, mutedTaskIds, toggleMutedTask } from "@sma1lboy/rove-core/lib/notify-state.ts"
import { RAIL_FOLD_STYLE_KEY } from "@sma1lboy/rove-core/state/sidebar-collapsed.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { MutableRefObject } from "react"
import type { FocusContextValue } from "../context/focus"
import { useKV } from "../context/kv"
import {
  COLLAPSED_RAIL_STYLES,
  COLLAPSED_RAIL_WIDTH,
  type CollapsedRailStyle,
  DEFAULT_COLLAPSED_RAIL_STYLE,
} from "../panes/sidebar/collapsed-rail"
import type { HostPagesState } from "./host-pages"
import { HostSidebar, type HostSidebarProps } from "./host-sidebar"
import type { WorkspaceTaskActions } from "./host-task-actions"
import type { UseDaemonStateResult } from "./use-daemon-state"
import { useSidebarCollapsed, useSidebarWidth } from "./use-sidebar-layout"

export interface HostSidebarMountProps {
  readonly terminalWidth: number
  readonly showContent: boolean
  readonly recentTask: Task | null | undefined
  readonly tasks: readonly Task[]
  readonly selectedId: string | null
  readonly selectTask: (id: string) => void
  readonly activateTask: (id: string) => void | Promise<void>
  readonly daemon: Pick<
    UseDaemonStateResult,
    "engineState" | "engineTabState" | "engineLifecycle" | "taskJobs" | "rowTokens" | "worktreeChanges"
  >
  readonly actions: WorkspaceTaskActions
  readonly pages: Pick<HostPagesState, "nav" | "setNav" | "goToNav" | "openUpdate" | "openSettings">
  readonly focus: FocusContextValue
  readonly inbox: { readonly counts: { readonly total: number }; readonly show: () => void }
  readonly update: { readonly hasUpdate: boolean; readonly latest: string } | null | undefined
  readonly onFixChecks: (taskId: string) => void
  readonly onResolveConflicts: (taskId: string) => void
  readonly runAgain: (task: Task) => void
  readonly openScratch: (vendor: VendorId | undefined) => void
  readonly activePane: string | null
  readonly usage: HostSidebarProps["usage"]
  readonly sortMode: TaskSortMode
  readonly moveMode: boolean
  readonly exitMoveMode: () => void
  readonly onLocalMergeRequest: (taskId: string) => void
  readonly onSearchActiveChange: (active: boolean) => void
  readonly cursorTaskIdRef: MutableRefObject<() => string | null>
  readonly openTaskWorktree: (taskId: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

export function useSidebarColumns(): number {
  const kv = useKV()
  const [collapsed] = useSidebarCollapsed()
  const { width } = useSidebarWidth()
  return collapsed
    ? COLLAPSED_RAIL_WIDTH[railFoldStyle(kv.get(RAIL_FOLD_STYLE_KEY, DEFAULT_COLLAPSED_RAIL_STYLE))]
    : width
}

function railFoldStyle(raw: unknown): CollapsedRailStyle {
  return COLLAPSED_RAIL_STYLES.includes(raw as CollapsedRailStyle)
    ? (raw as CollapsedRailStyle)
    : DEFAULT_COLLAPSED_RAIL_STYLE
}

export function HostSidebarMount(props: HostSidebarMountProps) {
  const { actions, pages, focus, inbox, t } = props
  const kv = useKV()
  const sidebarWidth = useSidebarWidth()
  const [collapsed, setCollapsed] = useSidebarCollapsed()
  return (
    <HostSidebar
      width={props.showContent ? sidebarWidth.width : props.terminalWidth}
      collapsed={collapsed}
      collapsedStyle={railFoldStyle(kv.get(RAIL_FOLD_STYLE_KEY, DEFAULT_COLLAPSED_RAIL_STYLE))}
      onToggleCollapsed={() => {
        const next = !collapsed
        setCollapsed(next)
        if (next) focus.setFocused("workspace")
      }}
      nav={pages.nav}
      onNavChange={pages.goToNav}
      tasks={props.tasks}
      selectedId={props.selectedId}
      onSelect={(id) => {
        props.selectTask(id)
        pages.setNav("terminal")
      }}
      onActivate={(id) => {
        pages.setNav("terminal")
        void props.activateTask(id)
      }}
      engineState={props.daemon.engineState}
      engineTabState={props.daemon.engineTabState}
      engineLifecycle={props.daemon.engineLifecycle}
      taskJobs={props.daemon.taskJobs}
      rowTokens={props.daemon.rowTokens}
      worktreeChanges={props.daemon.worktreeChanges}
      focused={props.activePane === "sidebar"}
      onAddTask={(repo) => void actions.createTask(repo)}
      onNewTaskFromBranchRequest={(id) => void actions.createTaskFromBranch(id)}
      onOpenScratch={props.openScratch}
      onDeleteRequest={(id) => void actions.deleteTask(id)}
      onForgetProjectRequest={(repo) => void actions.forgetProject(repo)}
      onLandRequest={(id) => void actions.landTask(id)}
      onArchiveRequest={(id) => void actions.archiveTask(id)}
      onSyncBaseRequest={(id) => void actions.syncBase(id)}
      onAbortOperationRequest={(id) => void actions.abortOperation(id)}
      onRenameRequest={(id) => void actions.renameTask(id)}
      onPinRequest={(id) => void actions.togglePin(id)}
      isNotificationsMuted={(id) => mutedTaskIds(kv.get(MUTED_TASKS_KEY)).has(id)}
      onToggleMuteRequest={(id) => void kv.update(MUTED_TASKS_KEY, (current) => toggleMutedTask(current, id))}
      onSetStatusRequest={(id) => void actions.setStatus(id)}
      onMoveToProjectRequest={(id) => void actions.moveToProject(id)}
      onCopyRequest={(id, field, tabId) => actions.copyTaskField(id, field, tabId)}
      onOpenEditorRequest={props.openTaskWorktree}
      onRenameBranchRequest={(id) => void actions.renameBranch(id)}
      onChangeEngineRequest={(id) => void actions.pickVendor(id)}
      onFieldNotesRequest={actions.showFieldNotes}
      onFixChecksRequest={props.onFixChecks}
      onResolveConflictsRequest={props.onResolveConflicts}
      onRerunChecksRequest={(id) => void actions.rerunChecks(id)}
      onRunAgainRequest={(id) => void actions.confirmRunAgain(id).then((task) => task && props.runAgain(task))}
      moveMode={props.moveMode}
      onMoveRequest={(id, delta) => void actions.moveTask(id, delta)}
      onMoveProjectRequest={(repo, target, side) => void actions.moveProject(repo, target, side)}
      onMoveModeExit={props.exitMoveMode}
      onLocalMergeRequest={props.onLocalMergeRequest}
      onSearchActiveChange={props.onSearchActiveChange}
      sortMode={props.sortMode}
      headerStatus={{
        label: t("workspace.inbox.chip", { count: inbox.counts.total }),
        emphasize: inbox.counts.total > 0,
      }}
      onHeaderStatusClick={inbox.show}
      updateChip={props.update?.hasUpdate ? { label: t("update.chip", { version: props.update.latest }) } : null}
      onUpdateChipClick={pages.openUpdate}
      usage={props.usage}
      onOpenSettings={pages.openSettings}
      onFocusRequest={() => focus.setFocused("sidebar")}
      recentTask={props.recentTask}
      cursorTaskIdRef={props.cursorTaskIdRef}
    />
  )
}
