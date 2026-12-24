import { type BrowserColumn, activateTab, blankBrowser, closeTab } from "../browser/browser-tabs.ts"
import { loopbackPort } from "../browser/browser-url.ts"
import {
  browserPanelKey,
  clearNativeTabTitle,
  closeNativePanelTab,
  queueAdoptedTab,
} from "../browser/desktop-browser.ts"
import { approveProxyPort } from "../browser/local-proxy-client.ts"
import { rememberFile } from "../files/recent-files.ts"
import { isNarrow } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { chatSidebar, sideColumns } from "../transcript/chat-mode.ts"
import { type Preview, newSession, page } from "../ui.ts"
import { type PanelPush, applyPlan, planPanelPush } from "./panel-contract.ts"
import { forgetTrail, narrowTo, narrowView, panelExpanded, panelOpen } from "./panel-layout.ts"
import {
  type DiffColumn,
  type PanelKind,
  type TaskPanel,
  closeColumn,
  columnOf,
  editBrowser,
  launch,
  restoreBrowser,
  restoreDiff,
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
const parkedDiffs = createStore<Readonly<Record<string, DiffColumn>>>({})
const panelDismissed = createStore<ReadonlySet<string>>(new Set())
const panelUnread = createStore<ReadonlySet<string>>(new Set())

const kindKey = (taskId: string, kind: PanelKind): string => `${taskId}\0${kind}`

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

export function parkedDiffOf(taskId: string): DiffColumn | null {
  return parkedDiffs.get()[taskId] ?? null
}

export function isPanelDismissed(taskId: string, kind: PanelKind): boolean {
  return panelDismissed.get().has(kindKey(taskId, kind))
}

export function isPanelUnread(taskId: string, kind: PanelKind): boolean {
  return panelUnread.get().has(kindKey(taskId, kind))
}

export function usePanelUnreadSet(): ReadonlySet<string> {
  return useStore(panelUnread)
}

export function panelUnreadKey(taskId: string, kind: PanelKind): string {
  return kindKey(taskId, kind)
}

export function dismissPanel(taskId: string, kind: PanelKind): void {
  const key = kindKey(taskId, kind)
  const prev = panelDismissed.get()
  if (prev.has(key)) return
  const next = new Set(prev)
  next.add(key)
  panelDismissed.set(next)
}

export function clearPanelDismissed(taskId: string, kind: PanelKind): void {
  const key = kindKey(taskId, kind)
  const dismissed = panelDismissed.get()
  if (dismissed.has(key)) {
    const next = new Set(dismissed)
    next.delete(key)
    panelDismissed.set(next)
  }
  const unread = panelUnread.get()
  if (unread.has(key)) {
    const next = new Set(unread)
    next.delete(key)
    panelUnread.set(next)
  }
}

export function markPanelUnread(taskId: string, kind: PanelKind): void {
  const key = kindKey(taskId, kind)
  const prev = panelUnread.get()
  if (prev.has(key)) return
  const next = new Set(prev)
  next.add(key)
  panelUnread.set(next)
}

export function useBrowserUnread(taskId: string): boolean {
  return useStore(panelUnread).has(kindKey(taskId, "browser"))
}

export function isBrowserDismissed(taskId: string): boolean {
  return isPanelDismissed(taskId, "browser")
}

export function dismissBrowser(taskId: string): void {
  dismissPanel(taskId, "browser")
}

export function clearBrowserDismissed(taskId: string): void {
  clearPanelDismissed(taskId, "browser")
}

export function markBrowserUnread(taskId: string): void {
  markPanelUnread(taskId, "browser")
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

function parkDiff(taskId: string, col: DiffColumn): void {
  parkedDiffs.set({ ...parkedDiffs.get(), [taskId]: col })
}

function unparkDiff(taskId: string): DiffColumn | null {
  const all = parkedDiffs.get()
  const col = all[taskId]
  if (!col) return null
  const next = { ...all }
  delete next[taskId]
  parkedDiffs.set(next)
  return col
}

function withRestoredBrowser(taskId: string, panel: TaskPanel): TaskPanel {
  const parked = unparkBrowser(taskId)
  return parked ? restoreBrowser(panel, parked) : panel
}

function withRestoredDiff(taskId: string, panel: TaskPanel): TaskPanel {
  const parked = unparkDiff(taskId)
  return parked ? restoreDiff(panel, parked) : panel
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
  try {
    storage()?.setItem(KEY, JSON.stringify(panels.get()))
  } catch (err) {
    console.warn("[panels] layout not saved", err)
  }
}

export function editPanel(
  taskId: string,
  edit: (panel: TaskPanel) => TaskPanel,
  opts?: { readonly persist?: boolean },
): void {
  const now = panels.get()[taskId] ?? FRESH
  const next = edit(now)
  if (next === now) return
  panels.set(remember(panels.get(), taskId, next))
  if (opts?.persist !== false) flushPanelsStorage()
}

export function showPanel(taskId: string, kind: PanelKind): void {
  clearPanelDismissed(taskId, kind)
  editPanel(taskId, (panel) => {
    const base =
      kind === "browser"
        ? withRestoredBrowser(taskId, panel)
        : kind === "diff"
          ? withRestoredDiff(taskId, panel)
          : panel
    return showKind(base, kind)
  })
  panelOpen.set(true)
  if (isNarrow()) narrowTo(taskId, kind)
}

export function launchPanel(taskId: string, kind: PanelKind): void {
  const open = panelOpen.get()
  const current = panels.get()[taskId] ?? FRESH
  if (kind === "browser") {
    const existing = columnOf(current, "browser")
    if (open && existing?.kind === "browser") {
      parkBrowser(taskId, existing)
      dismissPanel(taskId, "browser")
      const next = closeColumn(current, "browser")
      editPanel(taskId, () => next)
      if (next.columns.length === 0) panelExpanded.set(false)
      return
    }
    clearPanelDismissed(taskId, "browser")
    const parked = unparkBrowser(taskId)
    const next = launch(current, open, "browser")
    const finalPanel = parked ? restoreBrowser(next.panel, parked) : next.panel
    editPanel(taskId, () => finalPanel)
    panelOpen.set(true)
    return
  }
  if (kind === "diff") {
    const existing = columnOf(current, "diff")
    if (open && existing?.kind === "diff") {
      parkDiff(taskId, existing)
      dismissPanel(taskId, "diff")
      const next = closeColumn(current, "diff")
      editPanel(taskId, () => next)
      if (next.columns.length === 0) panelExpanded.set(false)
      return
    }
    clearPanelDismissed(taskId, "diff")
    const parked = unparkDiff(taskId)
    const next = launch(current, open, "diff")
    const finalPanel = parked ? restoreDiff(next.panel, parked) : next.panel
    editPanel(taskId, () => finalPanel)
    panelOpen.set(true)
    return
  }
  if (open && columnOf(current, kind)) dismissPanel(taskId, kind)
  else clearPanelDismissed(taskId, kind)
  const next = launch(current, open, kind)
  editPanel(taskId, () => next.panel)
  if (next.open) panelOpen.set(true)
  else panelExpanded.set(false)
}

export function openDiff(view: Preview, auto?: true): void {
  clearPanelDismissed(view.taskId, "diff")
  unparkDiff(view.taskId)
  editPanel(view.taskId, (panel) =>
    auto
      ? restoreDiff(panel, { kind: "diff", path: view.path, scope: view.scope, auto })
      : showDiff(panel, view.path, view.scope),
  )
  panelOpen.set(true)
  if (isNarrow()) narrowTo(view.taskId, "diff")
}

export function openFile(taskId: string, path: string, place?: Parameters<typeof showFile>[3]): void {
  rememberFile(taskId, path)
  clearPanelDismissed(taskId, "files")
  clearPanelDismissed(taskId, "browser")
  editPanel(taskId, (panel) => showFile(withRestoredBrowser(taskId, panel), path, undefined, place))
  panelOpen.set(true)
  if (isNarrow()) narrowTo(taskId, "browser")
}

export function openBrowser(taskId: string, url: string, opts?: Parameters<typeof showBrowser>[2]): void {
  clearBrowserDismissed(taskId)
  editPanel(taskId, (panel) => showBrowser(withRestoredBrowser(taskId, panel), url, opts))
  panelOpen.set(true)
  if (isNarrow()) narrowTo(taskId, "browser")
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
  if (isNarrow() && narrowView.get() === kind && !columnOf(left, kind)) {
    showPanel(taskId, "files")
    forgetTrail()
  }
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
  } else if (kind === "diff") {
    const col = columnOf(panels.get()[taskId] ?? FRESH, "diff")
    if (col?.kind === "diff") parkDiff(taskId, col)
  }
  dismissPanel(taskId, kind)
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

function updateSilentBrowser(
  taskId: string,
  update: (panel: TaskPanel) => TaskPanel,
  desktopTabId?: string,
  unreadKind: PanelKind = "browser",
): void {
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
  markPanelUnread(taskId, unreadKind)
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
  if (!plan.reload && isPanelDismissed(push.taskId, push.view)) {
    if (push.view === "browser") {
      updateSilentBrowser(push.taskId, (panel) => applyPlan(panel, plan, push.at))
      return
    }
    if (push.view === "diff") {
      const current = panels.get()[push.taskId] ?? FRESH
      const seed = parkedDiffOf(push.taskId) ?? columnOf(current, "diff")
      const next = applyPlan(seed ? { columns: [seed], weights: {} } : FRESH, plan, push.at)
      const nextDiff = columnOf(next, "diff")
      if (nextDiff?.kind === "diff") parkDiff(push.taskId, nextDiff)
      markPanelUnread(push.taskId, "diff")
      return
    }
    if (plan.tab === "browser") {
      updateSilentBrowser(push.taskId, (panel) => applyPlan(panel, plan, push.at), undefined, "files")
      return
    }
    markPanelUnread(push.taskId, "files")
    return
  }
  editPanel(push.taskId, (panel) => {
    let base = panel
    if (!plan.reload && plan.tab === "browser") base = withRestoredBrowser(push.taskId, base)
    if (!plan.reload && plan.tab === "diff" && !plan.path) base = withRestoredDiff(push.taskId, base)
    return applyPlan(base, plan, push.at)
  })
  if (plan.show) panelOpen.set(true)
}
