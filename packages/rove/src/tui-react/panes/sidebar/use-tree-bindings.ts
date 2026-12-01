import type { createSidebarController } from "../../../tui/panes/sidebar/controller"
import { RECENT_ROW_ID, parseRowId } from "../../../tui/panes/sidebar/tree-core"
import { bindByIds } from "../../context/keybindings"
import { useBindings } from "../../lib/keymap"
import type { SidebarTaskCallbacks } from "./types"
import type { TreeMenu } from "./use-tree-menu"
import type { TreeSearch } from "./use-tree-search"

export interface TreeBindingsOpts
  extends Readonly<
    Pick<SidebarTaskCallbacks, "onDeleteRequest" | "onRenameRequest" | "onPinRequest" | "onLocalMergeRequest">
  > {
  readonly focused: boolean
  readonly search: TreeSearch
  readonly menu: Pick<TreeMenu, "open" | "moveCursor" | "pickCurrent" | "back">
  readonly moveMode: boolean
  readonly onMoveModeExit?: () => void
  readonly controller: ReturnType<typeof createSidebarController>
  readonly flatIdsRef: React.MutableRefObject<readonly string[]>
  readonly cursorRef: React.MutableRefObject<number>
  readonly moveCursorRow: (delta: -1 | 1) => void
}

export function cursorTaskIdOf(rowId: string | undefined): string | null {
  if (rowId === undefined || rowId === RECENT_ROW_ID) return null
  return parseRowId(rowId).taskId
}

export function useTreeBindings(opts: TreeBindingsOpts): void {
  const {
    focused,
    search,
    menu,
    moveMode,
    onMoveModeExit,
    controller,
    flatIdsRef,
    cursorRef,
    moveCursorRow,
    onDeleteRequest,
    onRenameRequest,
    onPinRequest,
    onLocalMergeRequest,
  } = opts

  function withCursorTask(fn?: (taskId: string) => void): void {
    const taskId = cursorTaskIdOf(flatIdsRef.current[cursorRef.current])
    if (taskId !== null && fn) fn(taskId)
  }

  useBindings(() => ({
    enabled: focused && !search.active && !menu.open,
    bindings: bindByIds({
      "sidebar.nav": (_evt, slot) => {
        const down = (slot ?? 0) % 2 === 0
        if (moveMode) {
          moveCursorRow(down ? 1 : -1)
          return
        }
        if (down) controller.moveDown()
        else controller.moveUp()
      },
      "sidebar.select": () => {
        if (moveMode) {
          onMoveModeExit?.()
          return
        }
        controller.selectCurrent()
      },
      "sidebar.goto": (_evt, slot) => {
        if (moveMode) return
        if ((slot ?? 0) % 2 === 1) controller.pressShiftG()
        else controller.pressG()
      },
      "sidebar.tree.open": () => {
        if (moveMode) return
        controller.selectCurrent()
      },
      "sidebar.search.enter": () => {
        if (moveMode) return
        search.enter()
      },
      "sidebar.delete": () => {
        if (moveMode) return
        withCursorTask(onDeleteRequest)
      },
      "sidebar.rename": () => {
        if (moveMode) return
        withCursorTask(onRenameRequest)
      },
      "sidebar.localMerge": () => withCursorTask(onLocalMergeRequest),
      "sidebar.pin": () => {
        if (moveMode) return
        withCursorTask(onPinRequest)
      },
    }),
  }))

  useBindings(() => ({
    enabled: focused && moveMode,
    bindings: [{ key: "escape", cmd: () => onMoveModeExit?.() }],
  }))

  useBindings(() => ({
    enabled: focused && search.active,
    bindings: bindByIds({
      "sidebar.search.nav": (_evt, slot) => {
        const down = (slot ?? 0) % 2 === 0
        if (down) controller.moveDown()
        else controller.moveUp()
      },
      "sidebar.search.submit": () => {
        controller.selectCurrent()
        search.exit()
      },
      "sidebar.search.cancel": () => search.exit(),
    }),
  }))

  useBindings(() => ({
    enabled: focused && menu.open,
    bindings: [
      ...bindByIds({
        "sidebar.nav": (_evt, slot) => menu.moveCursor((slot ?? 0) % 2 === 0 ? 1 : -1),
        "sidebar.select": () => menu.pickCurrent(),
      }),
      { key: "escape", cmd: () => menu.back() },
    ],
  }))
}
