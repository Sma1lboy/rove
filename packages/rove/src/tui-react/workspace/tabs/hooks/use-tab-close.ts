import { tabExitAction } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { isReopening } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import {
  type TabsState,
  type TerminalTab,
  closeTab,
  recycleTabs,
  tabPtyKey,
  tabPtyKeyFor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { getDefaultPtyRegistry } from "../../../../tui/panes/terminal/registry"
import { noteClosedPtyKey } from "../../../../tui/workspace/closed-tab-suppress"
import { releaseSplitLeaves } from "../TerminalSplit"
import { releaseClosedTabPtys } from "../terminal-tabs-close"

const REOPEN_POLL_MS = 200

export interface TabCloseDeps {
  readonly stateRef: { readonly current: TabsState }
  readonly propsRef: { readonly current: { readonly taskId: string } }
  readonly updateRef: { readonly current: (next: TabsState) => void }
  readonly active: TerminalTab
  readonly pinSession: (state: TabsState, vendor: VendorId | undefined) => TabsState
  readonly bumpResetToken: () => void
  readonly resumeTriedRef: { readonly current: Set<string> }
  readonly notifyCannotCloseLast: (tabId: string) => void
  readonly onLastTabClosed?: () => void
  readonly onActiveClosed?: (closed: TerminalTab, index: number, last: boolean) => void
}

export interface TabClose {
  readonly closeActive: () => void
  readonly closeById: (id: string) => void
  readonly closeExited: (id: string) => void
  readonly handleActiveExit: (info?: { deadOnAttach?: boolean }) => void
  readonly retryActive: () => void
}

export function useTabClose(deps: TabCloseDeps): TabClose {
  const taskId = (): string => deps.propsRef.current.taskId

  function closeExited(id: string): void {
    const current = deps.stateRef.current
    const closing = current.tabs.find((tab) => tab.id === id)
    const { state: next, closedId } = closeTab(current, id)
    if (closedId) {
      const key = closing ? tabPtyKeyFor(taskId(), closing) : tabPtyKey(taskId(), closedId)
      releaseSplitLeaves(key, closing?.splitTree ?? null)
      getDefaultPtyRegistry().release(key)
      noteClosedPtyKey(key)
    }
    deps.updateRef.current(next)
  }

  function closeById(id: string): void {
    const current = deps.stateRef.current
    const closing = current.tabs.find((tab) => tab.id === id)
    const { state: next, closedId } = closeTab(current, id, { allowEmpty: true })
    if (!closedId) return
    deps.updateRef.current(next)
    releaseClosedTabPtys(taskId(), closing, closedId)
  }

  function closeActive(): void {
    const current = deps.stateRef.current
    const closing = current.tabs.find((tab) => tab.id === current.activeId)
    const { state: next, closedId } = closeTab(current, current.activeId, { allowEmpty: true })
    if (!closedId) {
      deps.notifyCannotCloseLast(current.activeId)
      return
    }
    deps.updateRef.current(next)
    releaseClosedTabPtys(taskId(), closing, closedId)
    const last = next.tabs.length === 0
    if (closing) deps.onActiveClosed?.(closing, current.tabs.indexOf(closing), last)
    if (last) deps.onLastTabClosed?.()
  }

  function retryActive(): void {
    const active = deps.active
    deps.resumeTriedRef.current.delete(active.id)
    getDefaultPtyRegistry().release(tabPtyKeyFor(taskId(), active))
    deps.bumpResetToken()
  }

  function handleActiveExit(info?: { deadOnAttach?: boolean }): void {
    const active = deps.active
    const row = () => deps.stateRef.current.tabs.find((tab) => tab.id === active.id)
    const reopening = () => {
      const tab = row()
      return tab !== undefined && isReopening(tab)
    }
    if (!row()) return
    if (reopening()) {
      getDefaultPtyRegistry().release(tabPtyKeyFor(taskId(), active))
      const waiting = setInterval(() => {
        if (reopening()) return
        clearInterval(waiting)
        if (row()) deps.bumpResetToken()
      }, REOPEN_POLL_MS)
      return
    }
    const action = tabExitAction(active, info?.deadOnAttach === true, deps.resumeTriedRef.current.has(active.id))
    if (action === "resume") {
      deps.resumeTriedRef.current.add(active.id)
      getDefaultPtyRegistry().release(tabPtyKeyFor(taskId(), active))
      deps.bumpResetToken()
      return
    }
    if (deps.stateRef.current.tabs.length > 1) {
      closeExited(active.id)
      return
    }
    if (active.kind === "command") {
      closeById(active.id)
      return
    }
    getDefaultPtyRegistry().release(tabPtyKeyFor(taskId(), active))
    deps.resumeTriedRef.current.clear()
    deps.updateRef.current(deps.pinSession(recycleTabs(deps.stateRef.current, active), undefined))
  }

  return { closeActive, closeById, closeExited, handleActiveExit, retryActive }
}
