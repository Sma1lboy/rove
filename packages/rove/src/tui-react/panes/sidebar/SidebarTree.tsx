/** @jsxImportSource @opentui/react */

import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core"
import { subscribeBackgroundPolls } from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"
import { SIDEBAR_ROWS_KEY, normalizeSidebarRows } from "@sma1lboy/rove-core/state/sidebar/sidebar-rows.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createSidebarController } from "../../../tui/panes/sidebar/controller"
import { RECENT_ROW_ID } from "../../../tui/panes/sidebar/tree-core"
import { SIDEBAR_WIDTH } from "../../../tui/panes/sidebar/view-core"
import { useOptionalKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useLatest } from "../../lib/use-latest"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { ContextMenu } from "../../ui/context-menu"
import { useMachineRows } from "../../workspace/hub-singleton"
import {
  SidebarBrandHeader,
  SidebarCreateAction,
  SidebarNavRail,
  SidebarSearchInput,
  SidebarSettingsRow,
} from "./chrome"
import { CollapseButton } from "./collapse-button"
import { SidebarTreeBody } from "./tree-panel"
import type { TreeRowShared } from "./tree-row-shell"
import type { SidebarProps } from "./types"
import { SidebarUsageLines } from "./usage-lines"
import { cursorTaskIdOf, useTreeBindings } from "./use-tree-bindings"
import { useTreeMenu } from "./use-tree-menu"
import { useTreeSearch } from "./use-tree-search"
import { useTreeState } from "./use-tree-state"

const RAIL_GUTTER = 1

function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn)
  ref.current = fn
  return useCallback((...args: A) => ref.current(...args), [])
}

export type SidebarTreeProps = SidebarProps & {
  onNewTab?: (taskId: string, kind: "chat" | "shell" | "continue") => void
  recentTask?: Task | null
  cursorTaskIdRef?: MutableRefObject<() => string | null>
  onToggleCollapsed?: () => void
}

export function SidebarTree(props: SidebarTreeProps) {
  const { theme } = useTheme()
  const kv = useOptionalKV()
  const focused = props.focused ?? true
  const dims = useTerminalSize()

  const [branchTick, setBranchTick] = useState(0)
  useEffect(() => subscribeBackgroundPolls(() => setBranchTick((n) => n + 1)), [])

  const machines = useMachineRows()
  const search = useTreeSearch({ focused, onActiveChange: props.onSearchActiveChange })
  const tree = useTreeState({
    tasks: props.tasks,
    kv,
    selectedTaskId: props.selectedId,
    query: search.active ? search.query : undefined,
    recentTask: props.recentTask ?? null,
    sortMode: props.sortMode,
    engineState: props.engineState,
    branchTick,
    machines,
  })
  const flatIndexOf = useMemo(() => {
    const map = new Map<string, number>()
    tree.flatIds.forEach((id, i) => map.set(id, i))
    return map
  }, [tree.flatIds])

  const [cursorIndex, setCursorIndexState] = useState(-1)
  const cursorRef = useRef(cursorIndex)
  const setCursorIndex = useCallback((next: number): void => {
    cursorRef.current = next
    setCursorIndexState(next)
  }, [])
  const [followedActive, setFollowedActive] = useState(tree.activeRowId)
  if (props.moveMode !== true && tree.activeRowId !== followedActive) {
    setFollowedActive(tree.activeRowId)
    const at = tree.activeRowId === null ? -1 : (flatIndexOf.get(tree.activeRowId) ?? -1)
    if (at >= 0 && at !== cursorIndex) {
      cursorRef.current = at
      setCursorIndexState(at)
    }
  }
  const flatIdsRef = useLatest(tree.flatIds)
  const cursorTaskIdRef = props.cursorTaskIdRef
  useEffect(() => {
    if (!cursorTaskIdRef) return
    cursorTaskIdRef.current = () => cursorTaskIdOf(flatIdsRef.current[cursorRef.current])
  }, [cursorTaskIdRef])

  const prevActiveRef = useRef<string | null>(null)
  const cursorRowIdRef = useRef<string | null>(null)
  const wasSearching = useRef(false)
  const moveMode = props.moveMode === true
  useEffect(() => {
    const leavingSearch = wasSearching.current && !search.active
    wasSearching.current = search.active
    const ids = tree.flatIds
    if (moveMode || tree.activeRowId === prevActiveRef.current) {
      const wanted = cursorRowIdRef.current
      const at = wanted === null ? -1 : ids.indexOf(wanted)
      if (at >= 0) {
        if (at !== cursorRef.current) setCursorIndex(at)
        return
      }
    }
    const active = tree.activeRowId
    const activeMoved = active !== prevActiveRef.current
    prevActiveRef.current = active
    const at = active === null ? -1 : ids.indexOf(active)
    const unlisted = active !== null && at < 0 && !search.active
    if (activeMoved && at >= 0) {
      if (at !== cursorRef.current) setCursorIndex(at)
      return
    }
    if (unlisted && (activeMoved || cursorRef.current < 0 || cursorRowIdRef.current === active)) {
      setCursorIndex(-1)
      return
    }
    if (leavingSearch) {
      setCursorIndex(at >= 0 ? at : unlisted ? -1 : 0)
      return
    }
    if (cursorRef.current >= ids.length) setCursorIndex(Math.max(0, ids.length - 1))
    else if (cursorRef.current < 0 && ids.length > 0) setCursorIndex(at >= 0 ? at : 0)
  }, [tree.flatIds, tree.activeRowId, moveMode, search.active, setCursorIndex])
  useEffect(() => {
    cursorRowIdRef.current = tree.flatIds[cursorRef.current] ?? null
  })

  useEffect(() => {
    void search.query
    if (!search.active) return
    setCursorIndex(0)
  }, [search.active, search.query, setCursorIndex])

  const recentTaskRef = useLatest(props.recentTask ?? null)
  const activateRow = useCallback(
    (rowId: string): void => {
      const recent = rowId === RECENT_ROW_ID ? recentTaskRef.current : null
      const taskId = recent ? recent.id : rowId
      props.onSelect(taskId)
      props.onActivate?.(taskId)
    },
    [props.onSelect, props.onActivate],
  )
  const activateRowRef = useLatest(activateRow)

  const controllerRef = useRef<ReturnType<typeof createSidebarController> | null>(null)
  if (controllerRef.current === null) {
    controllerRef.current = createSidebarController({
      getCursor: () => cursorRef.current,
      setCursor: setCursorIndex,
      getFlatIds: () => flatIdsRef.current,
      onSelect: (id) => activateRowRef.current(id),
    })
  }
  const ctrl = controllerRef.current

  const moveCursorRow = useCallback(
    (delta: -1 | 1): void => {
      const taskId = flatIdsRef.current[cursorRef.current]
      if (taskId === undefined || taskId === RECENT_ROW_ID) return
      props.onMoveRequest?.(taskId, delta)
    },
    [props.onMoveRequest],
  )

  const cursorRowId = tree.flatIds[cursorIndex]
  const cursorMove = useMemo(
    (): { projectId: string | null; rowId: string | null } => ({
      projectId: null,
      rowId: cursorRowId === undefined || cursorRowId === RECENT_ROW_ID ? null : cursorRowId,
    }),
    [cursorRowId],
  )

  const menu = useTreeMenu({
    tree,
    activateRow,
    setCursorIndex,
    onAddTask: props.onAddTask,
    onNewTab: props.onNewTab,
    actions: props,
  })

  useTreeBindings({
    focused,
    search,
    menu,
    moveMode,
    onMoveModeExit: props.onMoveModeExit,
    controller: ctrl,
    flatIdsRef,
    cursorRef,
    moveCursorRow,
    onDeleteRequest: props.onDeleteRequest,
    onRenameRequest: props.onRenameRequest,
    onPinRequest: props.onPinRequest,
    onLocalMergeRequest: props.onLocalMergeRequest,
  })

  const scrollRef = useRef<ScrollBoxRenderable | null>(null)
  const rowElsRef = useRef<Map<number, BoxRenderable> | null>(null)
  if (rowElsRef.current === null) rowElsRef.current = new Map()
  const rowEls = rowElsRef.current
  const reveal = useLatest(() => {
    const scroll = scrollRef.current
    if (!scroll || cursorIndex < 0 || scroll.viewport.height <= 0) return
    const el = rowEls.get(cursorIndex)
    if (el) scroll.scrollChildIntoView(el.id)
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: a moved cursor is the trigger
  useEffect(() => reveal.current(), [cursorIndex])

  const outerRef = useRef<BoxRenderable | null>(null)
  const effectiveWidth = props.width ?? SIDEBAR_WIDTH
  const innerWidth = effectiveWidth - RAIL_GUTTER
  useEffect(() => {
    const el = outerRef.current
    if (!el) return
    el.width = effectiveWidth
    el.flexShrink = 1
    el.minHeight = 0
  }, [effectiveWidth])

  const onPress = useStableCallback((flatIndex: number, rowId: string): void => {
    menu.close()
    setCursorIndex(flatIndex)
    activateRow(rowId)
  })
  const onContextMenu = useStableCallback(menu.openForRow)
  const twoLine = normalizeSidebarRows(kv?.get(SIDEBAR_ROWS_KEY, undefined)) === "twoLine"
  const shared = useMemo(
    (): TreeRowShared => ({
      width: innerWidth,
      rowEls,
      onPress,
      onContextMenu,
      onToggleFold: tree.toggleTaskFold,
      branchTick,
      twoLine,
    }),
    [innerWidth, rowEls, onPress, onContextMenu, tree.toggleTaskFold, branchTick, twoLine],
  )
  const onToggleProject = useStableCallback(tree.toggleProject)
  const onAddTask = useStableCallback((repo: string) => props.onAddTask?.(repo))
  const onProjectContextMenu = useStableCallback(menu.openForProject)
  const setScrollRef = useCallback((r: ScrollBoxRenderable | null) => {
    scrollRef.current = r
    r?.on("resize", () => reveal.current())
  }, [])

  return (
    <box
      ref={outerRef}
      flexGrow={1}
      minHeight={0}
      flexDirection="column"
      backgroundColor={theme.backgroundPanel}
      paddingTop={1}
      paddingBottom={1}
      paddingLeft={RAIL_GUTTER}
    >
      <SidebarBrandHeader
        focused={focused}
        width={innerWidth}
        status={props.headerStatus ?? null}
        onStatusClick={props.onHeaderStatusClick}
        update={props.updateChip ?? null}
        onUpdateClick={props.onUpdateChipClick}
      />
      <SidebarCreateAction onAddTask={props.onAddTask} />
      {search.active ? (
        <SidebarSearchInput query={search.query} matchCount={tree.flatIds.length} totalCount={tree.totalCount} />
      ) : null}
      <SidebarNavRail nav={props.nav ?? "terminal"} setNav={(next) => props.onNavChange?.(next)} />
      <SidebarTreeBody
        rows={tree.rows}
        flatIndexOf={flatIndexOf}
        searching={search.active && search.query.trim().length > 0}
        shared={shared}
        cursorIndex={cursorIndex}
        activeRowId={tree.activeRowId}
        movingRowId={moveMode ? cursorMove.rowId : null}
        engineTabState={props.engineTabState}
        engineLifecycle={props.engineLifecycle}
        taskJobs={props.taskJobs}
        rowTokens={props.rowTokens}
        collapsedProjects={search.active ? undefined : tree.collapsedProjects}
        onToggleProject={search.active ? undefined : onToggleProject}
        onAddTask={props.onAddTask ? onAddTask : undefined}
        onProjectContextMenu={onProjectContextMenu}
        movingProjectId={moveMode ? cursorMove.projectId : null}
        setScrollRef={setScrollRef}
      />
      {props.usage ? (
        <box flexShrink={0} paddingTop={1}>
          <SidebarUsageLines usage={props.usage} width={innerWidth} vendor={props.usageVendor} />
        </box>
      ) : null}
      {props.onOpenSettings || props.onToggleCollapsed ? (
        <box
          flexShrink={0}
          flexDirection="row"
          gap={1}
          paddingLeft={1}
          paddingRight={1}
          paddingTop={props.usage ? 0 : 1}
        >
          {props.onOpenSettings ? <SidebarSettingsRow onOpenSettings={props.onOpenSettings} /> : null}
          <box flexGrow={1} />
          {props.onToggleCollapsed ? (
            <CollapseButton collapsed={false} inline onToggle={props.onToggleCollapsed} />
          ) : null}
        </box>
      ) : null}
      {menu.open ? (
        <ContextMenu
          entries={menu.entries}
          cursor={menu.cursor}
          x={menu.x}
          y={menu.y}
          dims={dims}
          onPick={menu.pick}
          onHover={menu.hover}
          sub={menu.sub}
        />
      ) : null}
      {dims.height < 0 ? <text>{""}</text> : null}
    </box>
  )
}
