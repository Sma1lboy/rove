import { absorbTab, adoptTabs } from "@sma1lboy/rove-core/tabs/tabs-adopt.ts"
import {
  type TabsState,
  moveTab,
  selectTab,
  setTabTitle,
  splitLeafPtyKey,
  tabPtyKeyFor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useEffect } from "react"
import { getDefaultPtyRegistry } from "../../../../tui/panes/terminal/registry"
import { closeModPanes, openModPane } from "../../../../tui/workspace/pane-split"
import {
  tabActivationListeners,
  takeNewTab,
  takePaneClose,
  takeTabActivation,
  takeTabAdd,
  takeTabAdopt,
  takeTabClose,
  takeTabMove,
  takeTabOpen,
  takeTabRename,
} from "../terminal-tabs-shared"
import type { PaneFocus } from "./use-active-leaf"

export interface TabRequestIO {
  readonly stateRef: { readonly current: TabsState }
  readonly propsRef: { readonly current: { readonly taskId: string } }
  readonly updateRef: { readonly current: (next: TabsState) => void }
  readonly tabCloseRef: { readonly current: { closeById: (id: string) => void } }
  readonly activeLeafSizeRef: { readonly current: () => { cols: number; rows: number } | null }
  readonly openNewConversationRef: { readonly current: () => void }
  readonly openNewShellRef: { readonly current: () => void }
  readonly continueInEngineRef: { readonly current: () => void }
  readonly focusPane: (target: PaneFocus) => void
}

export function useTabRequests(io: TabRequestIO): void {
  const {
    stateRef,
    propsRef,
    updateRef,
    tabCloseRef,
    activeLeafSizeRef,
    openNewConversationRef,
    openNewShellRef,
    continueInEngineRef,
    focusPane,
  } = io
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once by design — every read goes through a latest-render ref.
  useEffect(() => {
    const consume = (): void => {
      const taskId = propsRef.current.taskId
      const activation = takeTabActivation(taskId)
      if (activation) {
        const { tabId, pane } = activation
        const s = stateRef.current
        if (s.activeId !== tabId && s.tabs.some((tab) => tab.id === tabId)) updateRef.current(selectTab(s, tabId))
        if (pane) focusPane({ tabId, leaf: pane })
      }
      const open = takeTabOpen(taskId)
      if (open) {
        const size = activeLeafSizeRef.current()
        updateRef.current(
          openModPane(stateRef.current, open.argv, open.title, open.placement, open.direction, size, open.tabId),
        )
      }
      const paneClose = takePaneClose(taskId)
      if (paneClose) {
        const prev = stateRef.current
        const { next, closedLeaves, closedTabIds } = closeModPanes(prev, paneClose.title, paneClose.tabId)
        if (next !== prev) updateRef.current(next)
        for (const { tabId: id, leafId } of closedLeaves) {
          const tab = prev.tabs.find((x) => x.id === id)
          if (tab) getDefaultPtyRegistry().release(splitLeafPtyKey(tabPtyKeyFor(taskId, tab), leafId))
        }
        for (const id of closedTabIds) tabCloseRef.current.closeById(id)
      }
      const newTab = takeNewTab(taskId)
      if (newTab === "chat") openNewConversationRef.current()
      else if (newTab === "shell") openNewShellRef.current()
      else if (newTab === "continue") continueInEngineRef.current()
      const adopt = takeTabAdopt(taskId)
      if (adopt) {
        const prev = stateRef.current
        const next = adoptTabs(prev, adopt)
        if (next !== prev) updateRef.current(next)
      }
      const move = takeTabMove(taskId)
      if (move) {
        const prev = stateRef.current
        const next = moveTab(prev, move.tabId, move.delta)
        if (next !== prev) updateRef.current(next)
      }
      const rename = takeTabRename(taskId)
      if (rename) {
        const prev = stateRef.current
        const next = setTabTitle(prev, rename.tabId, rename.title)
        if (next !== prev) updateRef.current(next)
      }
      const added = takeTabAdd(taskId)
      if (added) {
        const prev = stateRef.current
        const next = absorbTab(prev, added)
        if (next !== prev) updateRef.current(next)
      }
      const closeId = takeTabClose(taskId)
      if (closeId) tabCloseRef.current.closeById(closeId)
    }
    consume()
    tabActivationListeners.add(consume)
    return () => {
      tabActivationListeners.delete(consume)
    }
  }, [])
}
