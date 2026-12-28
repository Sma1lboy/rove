import { type BrowserColumn, activateTab, blankBrowser, closeTab } from "../browser/browser-tabs.ts"
import { localAddress, loopbackPort } from "../browser/browser-url.ts"
import {
  browserPanelKey,
  clearNativeTabTitle,
  closeNativePanelTab,
  queueAdoptedTab,
} from "../browser/desktop-browser.ts"
import { approveProxyPort } from "../browser/preview/approved-ports.ts"
import { openedAgain } from "../files/open-again.ts"
import { rememberFile } from "../files/recent-files.ts"
import { isNarrow, returnedPlace } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { chatSidebar, sideColumns } from "../transcript/chat-mode.ts"
import { type Preview, newSession, page } from "../ui.ts"
import { type PanelPush, applyPlan, planPanelPush } from "./panel-contract.ts"
import { forgetTrail, narrowTo, narrowView, panelExpanded, panelOpen } from "./panel-layout.ts"
import {
  clearBrowserDismissed,
  clearPanelDismissed,
  dismissBrowser,
  dismissPanel,
  isBrowserDismissed,
  isPanelDismissed,
  markPanelUnread,
} from "./panel-marks.ts"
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
import { readPanels, remember, savePanels, withPanel } from "./panel-storage.ts"

const panels = createStore(
  returnedPlace ? withPanel(readPanels(), returnedPlace.taskId, returnedPlace.panel) : readPanels(),
)
const unsaved = new Set<string>()
const FRESH: TaskPanel = { columns: [], weights: {} }
const parkedBrowsers = createStore<Readonly<Record<string, BrowserColumn>>>({})
const parkedDiffs = createStore<Readonly<Record<string, DiffColumn>>>({})

let activeTaskId: string | null = null
let activeHostKey: string | undefined
let activeMachine: string | undefined

export function setActiveBrowserContext(taskId: string | null, hostKey?: string, machine?: string): void {
  activeTaskId = taskId
  activeHostKey = hostKey
  activeMachine = machine
}

export const activeSessionIsFar = (): boolean => activeMachine !== undefined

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

export const keptPanel = (taskId: string): TaskPanel => panels.get()[taskId] ?? FRESH

export const onPanelsChange = (fn: () => void): (() => void) => panels.subscribe(fn)

export function flushPanelsStorage(): void {
  try {
    savePanels(panels.get(), unsaved)
    unsaved.clear()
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
  unsaved.add(taskId)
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
  openedAgain(view.taskId, view.path)
}

export function openFile(taskId: string, path: string, place?: Parameters<typeof showFile>[3]): void {
  rememberFile(taskId, path)
  clearPanelDismissed(taskId, "files")
  clearPanelDismissed(taskId, "browser")
  editPanel(taskId, (panel) => showFile(withRestoredBrowser(taskId, panel), path, undefined, place))
  panelOpen.set(true)
  if (isNarrow()) narrowTo(taskId, "browser")
  openedAgain(taskId, path)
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
    if (
      !activeMachine &&
      typeof location !== "undefined" &&
      location.origin !== "null" &&
      parsed.origin === location.origin
    ) {
      return false
    }
  } catch {
    return false
  }
  const address = localAddress(url) ?? url
  const port = loopbackPort(address)
  if (port !== null) approveProxyPort(port, activeHostKey, activeMachine)
  openBrowser(activeTaskId, address)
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
  readonly place?: { readonly newTab: boolean; readonly reuseSameOrigin: boolean }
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
    return opts.url ? showBrowser(panel, opts.url, opts.place) : showKind(panel, "browser")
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
