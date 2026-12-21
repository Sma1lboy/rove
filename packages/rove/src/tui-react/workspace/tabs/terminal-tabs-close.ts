import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import {
  type EngineTab,
  type TerminalTab,
  closeTab,
  reopenClosedTab,
  tabPtyKey,
  tabPtyKeyFor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { peekSharedPtyClient } from "../../../tui/panes/terminal/pty-hosted-client"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import { noteClosedPtyKey } from "../../../tui/workspace/closed-tab-suppress"
import { releaseSplitLeaves } from "./TerminalSplit"
import {
  knownTabsState,
  reportTabsDelta,
  requestTabClose,
  setTaskTabs,
  takeUnclaimedTabClose,
} from "./terminal-tabs-shared"

export function releaseClosedTabPtys(taskId: string, closing: TerminalTab | undefined, closedId: string): void {
  const key = closing ? tabPtyKeyFor(taskId, closing) : tabPtyKey(taskId, closedId)
  releaseSplitLeaves(key, closing?.splitTree ?? null)
  if (closing?.kind === "engine" && closing.ptyTask && closing.ptyTask.tabId === undefined) return
  noteClosedPtyKey(key)
  const registry = getDefaultPtyRegistry()
  const local = registry.get(key)
  registry.release(key)
  if (!local) killHostedSession(key)
}

function killHostedSession(key: string): void {
  const client = peekSharedPtyClient()
  if (!client) {
    logClientError("pty", new Error(`pty.kill skipped for ${key}: no shared pty client in this process`))
    return
  }
  void client
    .then((c) => c.request("pty.kill", { key }))
    .catch((err) => {
      logClientError(
        "pty",
        new Error(`pty.kill failed for ${key}: ${err instanceof Error ? err.message : String(err)}`),
      )
    })
}

export function closeTaskTab(kv: TabsSnapshotKv, taskId: string, tabId: string): boolean {
  const state = knownTabsState(kv, taskId)
  if (!state || !state.tabs.some((tab) => tab.id === tabId)) return false
  requestTabClose(taskId, tabId)
  const unclaimed = takeUnclaimedTabClose()
  if (!unclaimed) return true

  const closing = state.tabs.find((tab) => tab.id === tabId)
  const { state: next, closedId } = closeTab(state, tabId, { allowEmpty: true })
  if (!closedId) return false
  setTaskTabs(taskId, next)
  reportTabsDelta(taskId, state.tabs, next.tabs)
  releaseClosedTabPtys(taskId, closing, closedId)
  return true
}

export function reopenClosedTaskTab(
  kv: TabsSnapshotKv | null,
  taskId: string,
  closed: EngineTab,
  index: number,
): boolean {
  const state = knownTabsState(kv, taskId)
  if (!state) return false
  const next = reopenClosedTab(state, closed, index)
  if (next === state) return false
  setTaskTabs(taskId, next, state)
  reportTabsDelta(taskId, state.tabs, next.tabs)
  return true
}

export function closeOtherTaskTabs(kv: TabsSnapshotKv, taskId: string, keepId: string): number {
  const state = knownTabsState(kv, taskId)
  if (!state || !state.tabs.some((tab) => tab.id === keepId)) return 0
  let closed = 0
  for (const tab of state.tabs) {
    if (tab.id !== keepId && closeTaskTab(kv, taskId, tab.id)) closed++
  }
  return closed
}

export function closeAllTaskTabs(kv: TabsSnapshotKv, taskId: string): number {
  const state = knownTabsState(kv, taskId)
  if (!state) return 0
  let closed = 0
  for (const tab of state.tabs) {
    if (closeTaskTab(kv, taskId, tab.id)) closed++
  }
  return closed
}
