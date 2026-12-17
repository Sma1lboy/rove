import { type BrowserColumn, activateTab, blankBrowser, closeTab } from "../browser/browser-tabs.ts"
import { loopbackPort } from "../browser/browser-url.ts"
import {
  browserPanelKey,
  clearNativeTabTitle,
  closeNativePanelTab,
  queueAdoptedTab,
} from "../browser/desktop-browser.ts"
import { approveProxyPort } from "../browser/local-proxy-client.ts"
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
  restoreBrowser,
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
const parkedBrowsers = createStore<Readonly<Record<string, BrowserColumn>>>({})
const browserDismissed = createStore<ReadonlySet<string>>(new Set())
const browserUnread = createStore<ReadonlySet<string>>(new Set())

let activeTaskId: string | null = null
let activeHostKey: string | undefined

export function setActiveBrowserContext(taskId: string | null, hostKey?: string): void {
  activeTaskId = taskId
  activeHostKey = hostKey
}

export function useTaskPanel(taskId: string): TaskPanel {
  return useStore(panels)[taskId] ?? FRESH
}

export function useParkedBrowser(taskId: string): BrowserColumn | null {
  return useStore(parkedBrowsers)[taskId] ?? null
}

export function parkedBrowserOf(taskId: string): BrowserColumn | null {
  return parkedBrowsers.get()[taskId] ?? null
}

export function useBrowserUnread(taskId: string): boolean {
  return useStore(browserUnread).has(taskId)
}

export function isBrowserDismissed(taskId: string): boolean {
  return browserDismissed.get().has(taskId)
}

export function dismissBrowser(taskId: string): void {
  const prev = browserDismissed.get()
  if (prev.has(taskId)) return
  const next = new Set(prev)
  next.add(taskId)
  browserDismissed.set(next)
}

export function clearBrowserDismissed(taskId: string): void {
  const dismissed = browserDismissed.get()
  if (dismissed.has(taskId)) {
    const next = new Set(dismissed)
    next.delete(taskId)
    browserDismissed.set(next)
  }
  const unread = browserUnread.get()
  if (unread.has(taskId)) {
    const next = new Set(unread)
    next.delete(taskId)
    browserUnread.set(next)
  }
}

export function markBrowserUnread(taskId: string): void {
  const prev = browserUnread.get()
  if (prev.has(taskId)) return
  const next = new Set(prev)
  next.add(taskId)
  browserUnread.set(next)
}

function parkBrowser(taskId: string, col: BrowserColumn): void {
  parkedBrowsers.set({ ...parkedBrowsers.get(), [taskId]: col })
}

function unparkBrowser(taskId: string): BrowserColumn | null {
  const all = parkedBrowsers.get()
  const col = all[taskId]
  if (!col) return null
  const next = { ...all }
  delete next[taskId]
  parkedBrowsers.set(next)
  return col
}

function withRestoredBrowser(taskId: string, panel: TaskPanel): TaskPanel {
  const parked = unparkBrowser(taskId)
  return parked ? restoreBrowser(panel, parked) : panel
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

export function flushPanelsStorage(): void {
  storage()?.setItem(KEY, JSON.stringify(panels.get()))
}

export function editPanel(
  taskId: string,
  edit: (panel: TaskPanel) => TaskPanel,
  opts?: { readonly persist?: boolean },
): void {
  const now = panels.get()[taskId] ?? FRESH
  const next = edit(now)
  if (next === now) return
  const all = remember(panels.get(), taskId, next)
  panels.set(all)
  if (opts?.persist !== false) storage()?.setItem(KEY, JSON.stringify(all))
}

export function showPanel(taskId: string, kind: PanelKind): void {
  if (kind === "browser") clearBrowserDismissed(taskId)
  editPanel(taskId, (panel) => showKind(kind === "browser" ? withRestoredBrowser(taskId, panel) : panel, kind))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set(kind)
}

export function launchPanel(taskId: string, kind: PanelKind): void {
  const open = panelOpen.get()
  const current = panels.get()[taskId] ?? FRESH
  if (kind === "browser") {
    const existing = columnOf(current, "browser")
    if (open && existing?.kind === "browser") {
      parkBrowser(taskId, existing)
      dismissBrowser(taskId)
      const next = closeColumn(current, "browser")
      editPanel(taskId, () => next)
      if (next.columns.length === 0) panelExpanded.set(false)
      return
    }
    clearBrowserDismissed(taskId)
    const parked = unparkBrowser(taskId)
    const next = launch(current, open, "browser")
    const finalPanel = parked ? restoreBrowser(next.panel, parked) : next.panel
    editPanel(taskId, () => finalPanel)
    panelOpen.set(true)
    return
  }
  const next = launch(current, open, kind)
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
  clearBrowserDismissed(taskId)
  editPanel(taskId, (panel) => showFile(withRestoredBrowser(taskId, panel), path))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set("browser")
}

export function openBrowser(taskId: string, url: string, opts?: { readonly newTab?: boolean }): void {
  clearBrowserDismissed(taskId)
  editPanel(taskId, (panel) => showBrowser(withRestoredBrowser(taskId, panel), url, opts))
  panelOpen.set(true)
  if (isNarrow()) narrowView.set("browser")
}

export function openActiveBrowser(url: string): boolean {
  if (!activeTaskId) return false
  try {
    const parsed = new URL(url)
    if (typeof location !== "undefined" && location.origin !== "null" && parsed.origin === location.origin) {
      return false
    }
  } catch {
    return false
  }
  const port = loopbackPort(url)
  if (port !== null) approveProxyPort(port, activeHostKey)
  openBrowser(activeTaskId, url)
  return true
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
    const parked = unparkBrowser(taskId)
    if (parked) {
      for (const tab of parked.tabs) closeNativePanelTab(taskId, tab.id)
    }
    dismissBrowser(taskId)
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
    if (!after) dismissBrowser(taskId)
  }
  settleClosed(taskId, "browser")
}

export function closeBrowserTab(taskId: string, id: string): void {
  editBrowserColumn(taskId, (col) => closeTab(col, id))
}

export function closeDesktopBrowserTab(payload: { readonly id: string; readonly panelKey?: string }): void {
  const key = payload.panelKey
  if (!key) return
  clearNativeTabTitle(key)
  const sep = key.indexOf(":")
  if (sep <= 0) return
  const taskId = key.slice(0, sep)
  const tabId = key.slice(sep + 1)
  if (!tabId) return
  const parked = parkedBrowserOf(taskId)
  if (parked?.tabs.some((tab) => tab.id === tabId)) {
    const next = closeTab(parked, tabId)
    if (next) parkBrowser(taskId, next)
    else unparkBrowser(taskId)
  }
  const current = panels.get()[taskId]
  const col = current ? columnOf(current, "browser") : undefined
  if (col?.kind === "browser" && col.tabs.some((tab) => tab.id === tabId)) {
    editPanel(taskId, (panel) => editBrowser(panel, (c) => closeTab(c, tabId)))
    settleClosed(taskId, "browser")
  }
}

function updateSilentBrowser(taskId: string, update: (panel: TaskPanel) => TaskPanel, desktopTabId?: string): void {
  const current = panels.get()[taskId] ?? FRESH
  const live = columnOf(current, "browser")
  const seed: TaskPanel =
    live?.kind === "browser"
      ? { columns: [live], weights: {} }
      : { columns: [parkedBrowserOf(taskId) ?? blankBrowser()], weights: {} }
  const next = update(seed)
  const nextCol = columnOf(next, "browser")
  if (nextCol?.kind !== "browser") return
  if (desktopTabId) queueAdoptedTab(browserPanelKey(taskId, nextCol.active), desktopTabId)
  if (live?.kind === "browser") {
    editPanel(taskId, (panel) => restoreBrowser(panel, nextCol))
  } else {
    parkBrowser(taskId, nextCol)
  }
  markBrowserUnread(taskId)
}

export function focusDesktopBrowserTab(opts: {
  readonly taskId: string
  readonly desktopTabId: string
  readonly panelKey?: string
  readonly url: string
  readonly hereTaskId?: string | null
  readonly forceOpen?: boolean
}): void {
  const matchesActive = opts.hereTaskId === undefined || opts.hereTaskId === opts.taskId
  const prefix = `${opts.taskId}:`
  const apply = (panel: TaskPanel): TaskPanel => {
    if (opts.panelKey?.startsWith(prefix)) {
      const tabId = opts.panelKey.slice(prefix.length)
      const col = columnOf(panel, "browser")
      if (col?.kind === "browser" && col.tabs.some((t) => t.id === tabId)) {
        return editBrowser(panel, (c) => activateTab(c, tabId))
      }
    }
    return opts.url ? showBrowser(panel, opts.url) : showKind(panel, "browser")
  }

  if (!matchesActive) {
    updateSilentBrowser(opts.taskId, apply, opts.desktopTabId)
    return
  }

  if (isBrowserDismissed(opts.taskId) && !opts.forceOpen) {
    updateSilentBrowser(opts.taskId, apply, opts.desktopTabId)
    return
  }

  clearBrowserDismissed(opts.taskId)
  editPanel(opts.taskId, (panel) => {
    const next = apply(withRestoredBrowser(opts.taskId, panel))
    const col = columnOf(next, "browser")
    if (col?.kind === "browser" && (!opts.panelKey || !opts.panelKey.startsWith(prefix))) {
      queueAdoptedTab(browserPanelKey(opts.taskId, col.active), opts.desktopTabId)
    }
    return next
  })
  if (!isNarrow()) panelOpen.set(true)
  else narrowView.set("browser")
}

export function applyPanelPush(push: PanelPush, hereTaskId: string | null): void {
  const plan = planPanelPush(push, { taskId: hereTaskId, narrow: isNarrow() })
  if (plan.tab === "browser" && !plan.reload && isBrowserDismissed(push.taskId)) {
    updateSilentBrowser(push.taskId, (panel) => applyPlan(panel, plan, push.at))
    return
  }
  editPanel(push.taskId, (panel) =>
    applyPlan(plan.tab === "browser" && !plan.reload ? withRestoredBrowser(push.taskId, panel) : panel, plan, push.at),
  )
  if (plan.show) panelOpen.set(true)
}
