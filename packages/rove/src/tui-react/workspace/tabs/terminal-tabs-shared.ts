import { engineLaunchArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"

import { type TabsSnapshotKv, terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import {
  type CommandTab,
  type EngineTab,
  type TabsState,
  type TerminalTab,
  reopenTabs,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  commitTaskTabs,
  forgetTaskTabsView,
  openTaskTab,
  tabsByTask,
  tabsLoaded,
  tabsRevision,
  taskTabsView,
} from "./tabs-sync"

export { tabsByTask, tabsRevision }

export const shellScratchTasks = new Set<string>()

export function setTaskTabs(taskId: string, state: TabsState, base?: TabsState): TabsState {
  return commitTaskTabs(taskId, state, base)
}

export function reviveEmptiedTabs(
  kv: TabsSnapshotKv | null,
  taskId: string,
  shell: string,
  engine?: Required<Pick<EngineTab, "vendor" | "engineCommand">>,
): boolean {
  const known = knownTabsState(kv, taskId)
  if (known ? known.tabs.length > 0 : !engine) return false
  const empty = known ?? { tabs: [], activeId: "", nextOrdinal: 1 }
  setTaskTabs(taskId, reopenTabs(empty, shell, engine))
  return true
}

export function activeTabIdFor(taskId: string): string | null {
  return tabsByTask.get(taskId)?.activeId ?? null
}

export function knownTabsState(kv: TabsSnapshotKv | null, taskId: string): TabsState | null {
  const live = tabsByTask.get(taskId) ?? taskTabsView(taskId)
  if (live || tabsLoaded()) return live
  const saved = kv?.store[terminalTabsKey(taskId)] as TabsState | null | undefined
  return saved && Array.isArray(saved.tabs) ? saved : null
}

export function knownTaskTab(kv: TabsSnapshotKv, taskId: string, tabId: string): TerminalTab | undefined {
  return knownTabsState(kv, taskId)?.tabs.find((tab) => tab.id === tabId)
}

export function taskTabExists(kv: TabsSnapshotKv | null, taskId: string, tabId: string): boolean | undefined {
  const known = knownTaskTabs(kv, taskId)
  if (known === null) return undefined
  return known.tabs.some((tab) => tab.id === tabId)
}

export function knownTaskTabs(
  kv: TabsSnapshotKv | null,
  taskId: string,
): { tabs: readonly TerminalTab[]; activeId: string } | null {
  const state = knownTabsState(kv, taskId)
  return state ? { tabs: state.tabs, activeId: state.activeId } : null
}

export const tabActivationListeners = new Set<() => void>()

function requestBox<T>(): {
  request(taskId: string, payload: T): void
  take(taskId: string): T | null
  takeUnclaimed(): { taskId: string; payload: T } | null
} {
  let pending: { taskId: string; payload: T } | null = null
  return {
    request(taskId, payload) {
      pending = { taskId, payload }
      for (const listener of tabActivationListeners) listener()
    },
    take(taskId) {
      if (pending?.taskId !== taskId) return null
      const { payload } = pending
      pending = null
      return payload
    },
    takeUnclaimed() {
      const claimed = pending
      pending = null
      return claimed
    },
  }
}

const activationBox = requestBox<{ tabId: string; pane?: string }>()
const openBox = requestBox<{
  argv: readonly string[]
  title: string
  tabId?: string
  placement?: "split" | "tab"
  direction?: "right" | "down"
}>()
const newTabBox = requestBox<"chat" | "shell" | "continue">()
const paneCloseBox = requestBox<{ title: string; tabId?: string }>()
const tabCloseBox = requestBox<string>()
const adoptBox = requestBox<readonly string[]>()
const moveBox = requestBox<{ tabId: string; delta: -1 | 1 }>()
const renameBox = requestBox<{ tabId: string; title: string }>()
const addBox = requestBox<EngineTab | CommandTab>()

export function requestTabActivation(taskId: string, tabId: string, pane?: string): void {
  activationBox.request(taskId, { tabId, pane })
}
export const takeTabActivation = activationBox.take

export function requestTabOpen(
  taskId: string,
  argv: readonly string[],
  title: string,
  placement?: "split" | "tab",
  direction?: "right" | "down",
  tabId?: string,
): void {
  openBox.request(taskId, { argv, title, placement, direction, tabId })
}
export const takeTabOpen = openBox.take

export const requestNewTab = newTabBox.request
export const takeNewTab = newTabBox.take

export function requestPaneClose(taskId: string, title: string, tabId?: string): void {
  paneCloseBox.request(taskId, { title, tabId })
}
export const takePaneClose = paneCloseBox.take

export const requestTabClose = tabCloseBox.request
export const takeTabClose = tabCloseBox.take

export function takeUnclaimedTabClose(): { taskId: string; tabId: string } | null {
  const claimed = tabCloseBox.takeUnclaimed()
  return claimed && { taskId: claimed.taskId, tabId: claimed.payload }
}

export const requestTabAdopt = adoptBox.request
export const takeTabAdopt = adoptBox.take

export function takeUnclaimedTabAdopt(): { taskId: string; tabIds: readonly string[] } | null {
  const claimed = adoptBox.takeUnclaimed()
  return claimed && { taskId: claimed.taskId, tabIds: claimed.payload }
}

export function requestTabMove(taskId: string, tabId: string, delta: -1 | 1): void {
  moveBox.request(taskId, { tabId, delta })
}
export const takeTabMove = moveBox.take

export function takeUnclaimedTabMove(): { taskId: string; tabId: string; delta: -1 | 1 } | null {
  const claimed = moveBox.takeUnclaimed()
  return claimed && { taskId: claimed.taskId, ...claimed.payload }
}

export function requestTabRename(taskId: string, tabId: string, title: string): void {
  renameBox.request(taskId, { tabId, title })
}
export const takeTabRename = renameBox.take

export function takeUnclaimedTabRename(): { taskId: string; tabId: string; title: string } | null {
  const claimed = renameBox.takeUnclaimed()
  return claimed && { taskId: claimed.taskId, ...claimed.payload }
}

export const requestTabAdd = addBox.request
export const takeTabAdd = addBox.take

export function takeUnclaimedTabAdd(): { taskId: string; tab: EngineTab | CommandTab } | null {
  const claimed = addBox.takeUnclaimed()
  return claimed && { taskId: claimed.taskId, tab: claimed.payload }
}

type UiEventReporter = (kind: string, taskId?: string, detail?: Record<string, unknown>) => void
let uiEventReporter: UiEventReporter | null = null

export function setUiEventReporter(fn: UiEventReporter | null): void {
  uiEventReporter = fn
}

function tabDetail(tab: TerminalTab): Record<string, unknown> {
  return {
    tabId: tab.id,
    kind: tab.kind,
    ...(tab.title ? { title: tab.title } : {}),
    ...(tab.kind === "engine" && tab.vendor ? { vendor: tab.vendor } : {}),
    ...(tab.kind === "command" && tab.purpose ? { purpose: tab.purpose } : {}),
  }
}

export function reportTabsDelta(taskId: string, prev: readonly TerminalTab[], next: readonly TerminalTab[]): void {
  if (!uiEventReporter || prev === next) return
  const report = uiEventReporter
  const prevIds = new Set(prev.map((tab) => tab.id))
  const nextIds = new Set(next.map((tab) => tab.id))
  for (const tab of next) if (!prevIds.has(tab.id)) report("tab.opened", taskId, tabDetail(tab))
  for (const tab of prev) {
    if (nextIds.has(tab.id)) continue
    report("tab.closed", taskId, tabDetail(tab))
    if (tab.kind === "command" && tab.purpose === "editor") {
      const path = [...tab.command].reverse().find((arg) => arg.startsWith("/"))
      report("file.closed", taskId, { ...(path ? { path } : {}), ...(tab.title ? { title: tab.title } : {}) })
    }
  }
}

export function forgetTaskTabs(_kv: TabsSnapshotKv, taskId: string): void {
  forgetTaskTabsView(taskId)
}

export async function appendBackgroundEngineTab(
  taskId: string,
  spec: {
    vendor: VendorId
    sessionId?: string | null
    ptyTask?: EngineTab["ptyTask"]
  },
): Promise<EngineTab | null> {
  const sessionId =
    spec.sessionId !== undefined
      ? spec.sessionId
      : withPinnedSessionId(engineLaunchArgv({ vendor: spec.vendor }), spec.vendor).sessionId
  const row = {
    kind: "engine" as const,
    title: null,
    vendor: spec.vendor,
    sessionId,
    spawned: true,
    ...(spec.ptyTask ? { ptyTask: spec.ptyTask } : {}),
  }
  const id = await openTaskTab(taskId, row)
  if (!id) return null
  const tab = taskTabsView(taskId)?.tabs.find((t) => t.id === id)
  if (tab) reportTabsDelta(taskId, [], [tab])
  return (tab as EngineTab | undefined) ?? null
}
