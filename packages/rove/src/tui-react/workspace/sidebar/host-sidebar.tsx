/** @jsxImportSource @opentui/react */

import type { RowTokenMap, TaskEngineState, TaskJobState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { TaskSortMode } from "@sma1lboy/rove-client/sidebar/groups.ts"
import type { WorktreeChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { type MutableRefObject, useCallback } from "react"
import type { SidebarNav } from "../../../tui/panes/sidebar/nav-core"
import { useOptionalKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { SidebarTree } from "../../panes/sidebar/SidebarTree"
import {
  CollapsedRail,
  type CollapsedRailStyle,
  DEFAULT_COLLAPSED_RAIL_STYLE,
} from "../../panes/sidebar/collapsed-rail"
import type { SidebarProps, SidebarTaskCallbacks } from "../../panes/sidebar/types"
import { useSidebarGroups } from "../../panes/sidebar/use-sidebar-groups"
import { requestNewTab } from "../tabs/terminal-tabs-shared"

export interface HostSidebarProps
  extends Readonly<Required<Omit<SidebarTaskCallbacks, "onLandRequest" | "onForgetProjectRequest" | "onOpenScratch">>>,
    Readonly<Pick<SidebarTaskCallbacks, "onLandRequest" | "onForgetProjectRequest" | "onOpenScratch">> {
  readonly width: number
  readonly collapsed?: boolean
  readonly onToggleCollapsed?: () => void
  readonly collapsedStyle?: CollapsedRailStyle
  readonly nav: SidebarNav
  readonly onNavChange: (nav: SidebarNav) => void
  readonly tasks: readonly Task[]
  readonly selectedId: string | null
  readonly onSelect: (taskId: string) => void
  readonly onActivate: (taskId: string, onActivated?: () => void) => void
  readonly focused: boolean
  readonly engineState?: ReadonlyMap<string, TaskEngineState>
  readonly engineTabState?: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>
  readonly engineLifecycle?: ReadonlyMap<string, { readonly subagents: number }>
  readonly taskJobs?: ReadonlyMap<string, TaskJobState>
  readonly rowTokens?: RowTokenMap
  readonly worktreeChanges?: ReadonlyMap<string, WorktreeChanges | null> | null
  readonly onAddTask: (repo?: string) => void
  readonly onSearchActiveChange: (active: boolean) => void
  readonly headerStatus: { label: string; emphasize: boolean }
  readonly onHeaderStatusClick: () => void
  readonly updateChip?: { label: string } | null
  readonly onUpdateChipClick?: () => void
  readonly usage?: SidebarProps["usage"]
  readonly usageVendor?: SidebarProps["usageVendor"]
  readonly onOpenSettings?: () => void
  readonly onFocusRequest: () => void
  readonly recentTask?: Task | null
  readonly sortMode?: TaskSortMode
  readonly cursorTaskIdRef?: MutableRefObject<() => string | null>
}

export function HostSidebar(props: HostSidebarProps) {
  const { onFocusRequest: _rail, recentTask: _recent, ...treeProps } = props
  const { theme } = useTheme()
  const newTab = useCallback(
    (taskId: string, kind: "chat" | "shell" | "continue"): void => {
      if (kind === "continue") {
        props.onActivate(taskId, () => requestNewTab(taskId, kind))
        return
      }
      props.onActivate(taskId)
      requestNewTab(taskId, kind)
    },
    [props.onActivate],
  )
  if (props.collapsed) {
    return (
      <CollapsedSidebar
        style={props.collapsedStyle ?? DEFAULT_COLLAPSED_RAIL_STYLE}
        tasks={props.tasks}
        sortMode={props.sortMode}
        selectedId={props.selectedId}
        engineState={props.engineState}
        onSelect={props.onSelect}
        onExpand={() => props.onToggleCollapsed?.()}
      />
    )
  }
  return (
    <box
      width={props.width}
      flexShrink={0}
      flexDirection="column"
      backgroundColor={theme.backgroundPanel}
      zIndex={1}
      onMouseUp={props.onFocusRequest}
    >
      <SidebarTree {...treeProps} onNewTab={newTab} recentTask={props.recentTask ?? null} />
    </box>
  )
}

function CollapsedSidebar(props: {
  readonly style: CollapsedRailStyle
  readonly tasks: readonly Task[]
  readonly sortMode?: TaskSortMode
  readonly selectedId: string | null
  readonly engineState?: ReadonlyMap<string, TaskEngineState>
  readonly onSelect: (taskId: string) => void
  readonly onExpand: () => void
}) {
  const kv = useOptionalKV()
  const { groups } = useSidebarGroups({
    tasks: props.tasks,
    kv,
    sortMode: props.sortMode,
    engineState: props.engineState,
  })
  return (
    <CollapsedRail
      style={props.style}
      groups={groups}
      selectedId={props.selectedId}
      onSelect={props.onSelect}
      onExpand={props.onExpand}
    />
  )
}
