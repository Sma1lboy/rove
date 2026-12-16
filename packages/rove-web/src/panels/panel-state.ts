import { type BrowserColumn, activateTab, closeTab } from "../browser/browser-tabs.ts"
import { browserPanelKey, closeNativePanelTab, queueAdoptedTab } from "../browser/desktop-browser.ts"
import { isNarrow } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { chatSidebar, sideColumns } from "../transcript/chat-mode.ts"
import { type Preview, newSession, page } from "../ui.ts"
import { type PanelPush, applyPlan, planPanelPush } from "./panel-contract.ts"
import { narrowView, panelExpanded, panelOpen } from "./panel-layout.ts"
import {
  type PanelKind,
  type TaskPanel,
  closeColumn,
  columnOf,
  editBrowser,
  launch,
  showBrowser,
  showDiff,
  showFile,
  showKind,
} from "./panel-model.ts"
import { loadPanels, remember } from "./panel-storage.ts"

const KEY = "rove.web.panels"
const LEGACY_VIEW_KEY = "rove.web.panelTab"
const LEGACY_URL_KEY = "rove.web.panelUrl"

const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage)

function readPanels(): Record<string, TaskPanel> {
  const store = storage()
  if (!store) return {}
  const legacy = { tab: store.getItem(LEGACY_VIEW_KEY), url: store.getItem(LEGACY_URL_KEY) }
  const panels = loadPanels(store.getItem(KEY), legacy)
  if (legacy.tab !== null || legacy.url !== null) {
    store.setItem(KEY, JSON.stringify(panels))
    store.removeItem(LEGACY_VIEW_KEY)
    store.removeItem(LEGACY_URL_KEY)
  }
  return panels
}

const panels = createStore(readPanels())
const FRESH: TaskPanel = { columns: [], weights: {} }

export function useTaskPanel(taskId: string): TaskPanel {
  return useStore(panels)[taskId] ?? FRESH
}

export function usePanelShown(taskId: string | null): boolean {
  const panel = useTaskPanel(taskId ?? "")
  useStore(chatSidebar)
  const open = useStore(panelOpen)
  const elsewhere = useStore(newSession) !== null
  const onPage = useStore(page) !== null
  return open && !elsewhere && !onPage && (taskId === null || sideColumns(panel.columns, isNarrow()).length > 0)
}

export function panelShown(taskId: string | null): boolean {
  if (!panelOpen.get() || newSession.get() !== null || page.get() !== null) return false
  return taskId === null || sideColumns((panels.get()[taskId] ?? FRESH).columns, isNarrow()).length > 0
}

export const onPanelsChange = (fn: () => void): (() => void) => panels.subscribe(fn)

export function editPanel(taskId: string, edit: (panel: TaskPanel) => TaskPanel): void {
  const now = panels.get()[taskId] ?? FRESH
  const next = edit(now)
  if (next === now) return
  const all = remember(panels.get(), taskId, next)
  panels.set(all)
  storage()?.setItem(KEY, JSON.stringify(all))
}

export function showPanel(taskId: string, kind: PanelKind): void {
  editPanel(taskId, (panel) => showKind(panel, kind))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set(kind)
}

export function launchPanel(taskId: string, kind: PanelKind): void {
  const open = panelOpen.get()
  const next = launch(panels.get()[taskId] ?? FRESH, open, kind)
  editPanel(taskId, () => next.panel)
  if (next.open) panelOpen.set(true)
  else panelExpanded.set(false)
}

export function openDiff(view: Preview): void {
  editPanel(view.taskId, (panel) => showDiff(panel, view.path, view.scope))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set("diff")
}

export function openFile(taskId: string, path: string): void {
  editPanel(taskId, (panel) => showFile(panel, path))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set("browser")
}

export function openBrowser(taskId: string, url: string): void {
  editPanel(taskId, (panel) => showBrowser(panel, url))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set("browser")
}

function settleClosed(taskId: string, kind: PanelKind): void {
  const left = panels.get()[taskId] ?? FRESH
  if (!isNarrow() && left.columns.length === 0) panelExpanded.set(false)
  if (isNarrow() && narrowView.get() === kind && !columnOf(left, kind)) showPanel(taskId, "files")
}

export function closePanelColumn(taskId: string, kind: PanelKind): void {
  if (kind === "browser") {
    const col = columnOf(panels.get()[taskId] ?? FRESH, "browser")
    if (col?.kind === "browser") {
      for (const tab of col.tabs) closeNativePanelTab(taskId, tab.id)
    }
  }
  editPanel(taskId, (panel) => closeColumn(panel, kind))
  settleClosed(taskId, kind)
}

export function editBrowserColumn(taskId: string, edit: (col: BrowserColumn) => BrowserColumn | null): void {
  const before = columnOf(panels.get()[taskId] ?? FRESH, "browser")
  editPanel(taskId, (panel) => editBrowser(panel, edit))
  if (before?.kind === "browser") {
    const after = columnOf(panels.get()[taskId] ?? FRESH, "browser")
    const kept = new Set(after?.kind === "browser" ? after.tabs.map((t) => t.id) : [])
    for (const tab of before.tabs) {
      if (!kept.has(tab.id)) closeNativePanelTab(taskId, tab.id)
    }
  }
  settleClosed(taskId, "browser")
}

export function closeBrowserTab(taskId: string, id: string): void {
  editBrowserColumn(taskId, (col) => closeTab(col, id))
}

export function focusDesktopBrowserTab(opts: {
  readonly taskId: string
  readonly desktopTabId: string
  readonly panelKey?: string
  readonly url: string
}): void {
  const prefix = `${opts.taskId}:`
  if (opts.panelKey?.startsWith(prefix)) {
    const tabId = opts.panelKey.slice(prefix.length)
    editBrowserColumn(opts.taskId, (col) => activateTab(col, tabId))
    panelOpen.set(true)
    if (isNarrow()) narrowView.set("browser")
    return
  }
  editPanel(opts.taskId, (panel) => {
    const next = showBrowser(panel, opts.url)
    const col = columnOf(next, "browser")
    if (col?.kind === "browser") {
      queueAdoptedTab(browserPanelKey(opts.taskId, col.active), opts.desktopTabId)
    }
    return next
  })
  panelOpen.set(true)
  if (isNarrow()) narrowView.set("browser")
}

export function applyPanelPush(push: PanelPush, hereTaskId: string | null): void {
  const plan = planPanelPush(push, { taskId: hereTaskId, narrow: isNarrow() })
  editPanel(push.taskId, (panel) => applyPlan(panel, plan, push.at))
  if (plan.show) panelOpen.set(true)
}
