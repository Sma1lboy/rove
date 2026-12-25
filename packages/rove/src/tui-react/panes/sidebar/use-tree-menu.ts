import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { pickPushedChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import { nothingSinceMerge } from "@sma1lboy/rove-core/lib/pure/pr/pr-settled.ts"
import { resolvePreferredVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { pausedGitOperation } from "../../../tui/ops/conflict-prompt"
import { SCRATCH_SECTION_ID, type TreeRow } from "../../../tui/panes/sidebar/tree-core"
import {
  TREE_MENU_SECTIONS,
  type TreeMenuAction,
  type TreeMenuContext,
  type TreeMenuSection,
  treeMenuItems,
  treeMenuSection,
} from "../../../tui/panes/sidebar/tree-menu"
import { useT } from "../../i18n"
import { useGlobalMouseDown } from "../../lib/use-global-mouse-down"
import type { ContextMenuEntry, ContextSubmenu } from "../../ui/context-menu"
import type { SidebarProps, SidebarTaskCallbacks } from "./types"
import type { TreeState } from "./use-tree-state"

export interface TreeMenu {
  readonly open: boolean
  readonly entries: readonly ContextMenuEntry[]
  readonly cursor: number
  readonly sub: ContextSubmenu | null
  readonly x: number
  readonly y: number
  readonly close: () => void
  readonly back: () => void
  readonly moveCursor: (delta: 1 | -1) => void
  readonly hover: (index: number) => void
  readonly pickCurrent: () => void
  readonly pick: (action: string) => void
  readonly openForRow: (flatIndex: number, rowId: string, x: number, y: number) => void
  readonly openForProject: (projectId: string, x: number, y: number) => void
}

export interface TreeMenuDeps {
  readonly tree: TreeState
  readonly activateRow: (rowId: string) => void
  readonly setCursorIndex: (index: number) => void
  readonly onAddTask?: (repo?: string) => void
  readonly onNewTab?: (taskId: string, kind: "chat" | "shell" | "continue") => void
  readonly actions: SidebarTaskCallbacks & Pick<SidebarProps, "tasks" | "worktreeChanges">
}

function menuCap(bindingId: string | undefined): string | undefined {
  if (!bindingId) return undefined
  const cap = legendCap(bindingId)
  return cap ? formatChord(cap) : undefined
}

type Submenu = "copy" | "more"
const SUBMENUS: readonly Submenu[] = ["copy", "more"]
const SUBMENU_ID = (sub: Submenu): string => `submenu:${sub}`
const SUB_OPEN_MS = 120

type MenuEntry = ContextMenuEntry & { readonly section: TreeMenuSection }

interface OpenMenu {
  readonly row: TreeRow
  readonly entries: readonly MenuEntry[]
  readonly x: number
  readonly y: number
}

function topEntries(menu: OpenMenu, t: (key: string) => string): readonly ContextMenuEntry[] {
  return TREE_MENU_SECTIONS.flatMap((section): ContextMenuEntry[] => {
    const inSection = menu.entries.filter((entry) => entry.section === section)
    if (inSection.length === 0) return []
    if ((section === "copy" || section === "more") && inSection.length > 1)
      return [{ id: SUBMENU_ID(section), label: t(`tasks.menu.${section}`), cap: "›", section }]
    return [...inSection]
  })
}

function movableProjects(rows: readonly TreeRow[]): TreeRow[] {
  return rows.filter((row) => row.kind === "project" && row.machineId === "local" && row.id !== SCRATCH_SECTION_ID)
}

function dispatchProjectMenuAction(
  row: Extract<TreeRow, { kind: "project" }>,
  action: TreeMenuAction,
  deps: TreeMenuDeps,
): void {
  const { actions } = deps
  if (action === "newScratchChat") actions.onOpenScratch?.(resolvePreferredVendor())
  if (action === "newScratchShell") actions.onOpenScratch?.(undefined)
  if (action === "newTask") deps.onAddTask?.(row.repo)
  if (action === "fieldNotes") actions.onFieldNotesRequest?.(row.repo)
  if (action === "forgetProject") actions.onForgetProjectRequest?.(row.repo)
  const movable = movableProjects(deps.tree.rows)
  const at = movable.findIndex((candidate) => candidate.id === row.id)
  const beside = (target: TreeRow | undefined, side: "before" | "after"): void => {
    if (target?.kind === "project") actions.onMoveProjectRequest?.(row.repo, target.repo, side)
  }
  if (action === "moveToTop") beside(movable[0], "before")
  if (action === "moveProjectUp") beside(movable[at - 1], "before")
  if (action === "moveProjectDown") beside(movable[at + 1], "after")
}

function dispatchTaskMenuAction(
  row: Exclude<TreeRow, { kind: "project" }>,
  action: TreeMenuAction,
  deps: TreeMenuDeps,
): void {
  const { actions, tree, activateRow } = deps
  const taskId = row.task.id
  const taskHandlers: Partial<Record<TreeMenuAction, () => void>> = {
    open: () => activateRow(row.id),
    toggleFold: () => tree.toggleTaskFold(taskId),
    newChat: () => deps.onNewTab?.(taskId, "chat"),
    newShell: () => deps.onNewTab?.(taskId, "shell"),
    continueEngine: () => deps.onNewTab?.(taskId, "continue"),
    newTaskFromBranch: () => actions.onNewTaskFromBranchRequest?.(taskId),
    rename: () => actions.onRenameRequest?.(taskId),
    pin: () => actions.onPinRequest?.(taskId),
    reorder: () => {
      if (!actions.moveMode) actions.onLocalMergeRequest?.(taskId)
    },
    runAgain: () => actions.onRunAgainRequest?.(taskId),
    muteNotifications: () => actions.onToggleMuteRequest?.(taskId),
    moveToProject: () => actions.onMoveToProjectRequest?.(taskId),
    copyId: () => actions.onCopyRequest?.(taskId, "id"),
    copyBranch: () => actions.onCopyRequest?.(taskId, "branch"),
    copyPath: () => actions.onCopyRequest?.(taskId, "path"),
    openEditor: () => actions.onOpenEditorRequest?.(taskId),
    renameBranch: () => actions.onRenameBranchRequest?.(taskId),
    changeEngine: () => actions.onChangeEngineRequest?.(taskId),
    fixChecks: () => actions.onFixChecksRequest?.(taskId),
    rerunChecks: () => actions.onRerunChecksRequest?.(taskId),
    syncBase: () => actions.onSyncBaseRequest?.(taskId),
    resolveConflicts: () => actions.onResolveConflictsRequest?.(taskId),
    abortOperation: () => actions.onAbortOperationRequest?.(taskId),
    land: () => actions.onLandRequest?.(taskId),
    archive: () => actions.onArchiveRequest?.(taskId),
    delete: () => actions.onDeleteRequest?.(taskId),
  }
  taskHandlers[action]?.()
}

export function useTreeMenu(deps: TreeMenuDeps): TreeMenu {
  const t = useT()
  const { tree, setCursorIndex, actions } = deps
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [cursor, setCursor] = useState(-1)
  const [sub, setSub] = useState<Submenu | null>(null)
  const [subCursor, setSubCursor] = useState(-1)
  const [inSub, setInSub] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const openAt = useCallback(
    (row: TreeRow, ctx: TreeMenuContext, x: number, y: number): void => {
      const items = treeMenuItems(row, ctx)
      setMenu({
        row,
        entries: items.map((item) => ({
          id: item.action,
          label: t(item.labelKey),
          danger: item.danger,
          section: treeMenuSection(item.action),
          cap: menuCap(item.bindingId),
        })),
        x,
        y,
      })
      setCursor(-1)
      setSub(null)
      setInSub(false)
    },
    [t],
  )

  const openForRow = useCallback(
    (flatIndex: number, rowId: string, x: number, y: number): void => {
      const row = tree.rows.find((candidate) => candidate.id === rowId)
      if (!row || row.kind === "project" || row.kind === "recent") return
      setCursorIndex(flatIndex)
      const local = (row.task.origin?.machineId ?? "local") === "local"
      const operationPaused = local && pausedGitOperation(row.task.worktreePath) !== null
      const notificationsMuted = actions.isNotificationsMuted?.(row.task.id) === true
      const changes = pickPushedChanges(actions.worktreeChanges, row.task.worktreePath)
      const settled =
        !row.task.extraRepos?.length &&
        changes !== "unknown" &&
        nothingSinceMerge(row.task.prStatus, changes, row.task.repo, actions.tasks)
      const codeAway = !local ? "session" : row.task.workspace?.backend === "remote" ? "files" : undefined
      const parent = actions.tasks?.find((task) => task.id === row.task.parentTaskId)
      const movesOut = local && parent !== undefined && parent.repo !== row.task.repo
      openAt(row, { operationPaused, notificationsMuted, settled, codeAway, movesOut }, x, y)
    },
    [tree.rows, openAt, setCursorIndex, actions.isNotificationsMuted, actions.worktreeChanges, actions.tasks],
  )

  const openForProject = useCallback(
    (projectId: string, x: number, y: number): void => {
      const row = tree.rows.find((candidate) => candidate.kind === "project" && candidate.id === projectId)
      if (!row) return
      if (projectId === SCRATCH_SECTION_ID) {
        openAt(row, { scratchSection: true }, x, y)
        return
      }
      const movable = movableProjects(tree.rows)
      const at = movable.findIndex((candidate) => candidate.id === projectId)
      const projectMovable = at >= 0 && !tree.searching
      openAt(row, { projectMovable, projectFirst: at === 0, projectLast: at === movable.length - 1 }, x, y)
    },
    [tree.rows, tree.searching, openAt],
  )

  const close = useCallback((): void => {
    clearTimeout(timer.current)
    setMenu(null)
  }, [])

  useGlobalMouseDown(menu !== null, close)

  const visible = useMemo(() => (menu ? topEntries(menu, t) : []), [menu, t])
  const subEntries = useMemo(
    () => (menu && sub ? menu.entries.filter((entry) => entry.section === sub) : []),
    [menu, sub],
  )

  const openSub = useCallback((next: Submenu, byKeys: boolean): void => {
    clearTimeout(timer.current)
    setSub(next)
    setInSub(byKeys)
    setSubCursor(byKeys ? 0 : -1)
  }, [])
  const closeSub = useCallback((): void => {
    clearTimeout(timer.current)
    setSub(null)
    setInSub(false)
  }, [])

  const back = useCallback((): void => (inSub ? closeSub() : close()), [inSub, closeSub, close])

  const moveCursor = useCallback(
    (delta: 1 | -1): void => {
      const count = inSub ? subEntries.length : visible.length
      if (count === 0) return
      const step = (prev: number): number => (prev < 0 ? (delta === 1 ? 0 : count - 1) : (prev + delta + count) % count)
      if (inSub) setSubCursor(step)
      else {
        closeSub()
        setCursor(step)
      }
    },
    [inSub, subEntries, visible, closeSub],
  )

  const hover = useCallback(
    (index: number): void => {
      setCursor(index)
      setInSub(false)
      clearTimeout(timer.current)
      const next = SUBMENUS.find((candidate) => SUBMENU_ID(candidate) === visible[index]?.id)
      if (next) timer.current = setTimeout(() => openSub(next, false), SUB_OPEN_MS)
      else closeSub()
    },
    [visible, openSub, closeSub],
  )

  const fire = useCallback(
    (action: TreeMenuAction | undefined): void => {
      if (!menu || action === undefined) return
      const row = menu.row
      setMenu(null)
      if (row.kind === "project") dispatchProjectMenuAction(row, action, deps)
      else dispatchTaskMenuAction(row, action, deps)
    },
    [menu, deps],
  )

  const pick = useCallback(
    (id: string): void => {
      if (!menu) return
      const next = SUBMENUS.find((candidate) => SUBMENU_ID(candidate) === id)
      if (next) {
        openSub(next, false)
        return
      }
      fire(menu.entries.find((entry) => entry.id === id)?.id as TreeMenuAction | undefined)
    },
    [fire, menu, openSub],
  )
  const pickCurrent = useCallback((): void => {
    if (inSub) {
      const id = subEntries[subCursor]?.id
      if (id !== undefined) pick(id)
      return
    }
    const id = visible[cursor]?.id
    const next = SUBMENUS.find((candidate) => SUBMENU_ID(candidate) === id)
    if (next) openSub(next, true)
    else if (id !== undefined) pick(id)
  }, [pick, openSub, inSub, subEntries, subCursor, visible, cursor])

  const subAnchor = sub ? visible.findIndex((entry) => entry.id === SUBMENU_ID(sub)) : -1
  const subView: ContextSubmenu | null =
    sub && subAnchor >= 0
      ? {
          anchor: subAnchor,
          entries: subEntries.map((entry) => ({ ...entry, section: undefined })),
          cursor: subCursor,
          onPick: pick,
          onHover: (index) => {
            clearTimeout(timer.current)
            setSubCursor(index)
            setInSub(true)
          },
        }
      : null

  return {
    open: menu !== null,
    entries: visible,
    cursor,
    sub: subView,
    hover,
    back,
    x: menu?.x ?? 0,
    y: menu?.y ?? 0,
    close,
    moveCursor,
    pickCurrent,
    pick,
    openForRow,
    openForProject,
  }
}
