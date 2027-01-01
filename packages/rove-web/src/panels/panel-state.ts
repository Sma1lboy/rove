import { carryPanels, oldLayout } from "../blocks/block-legacy.ts"
import { blocksAreNew, pagesInFront, revealTab, startBlocks, tabShown } from "../blocks/block-state.ts"
import { type BrowserColumn, type BrowserTab, activateTab, blankBrowser, closeTab } from "../browser/browser-tabs.ts"
import { localAddress } from "../browser/browser-url.ts"
import {
  browserPanelKey,
  clearNativeTabTitle,
  closeNativePanelTab,
  hasDesktopBrowser,
  queueAdoptedTab,
} from "../browser/desktop-browser.ts"
import type { FilePlace } from "../browser/file-jump.ts"
import { openedAgain } from "../files/open-again.ts"
import { rememberFile } from "../files/recent-files.ts"
import { isNarrow, returnedPlace } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { type Preview, newSession, page } from "../ui.ts"
import { type PanelPush, applyBehind, applyPlan, planPanelPush } from "./panel-contract.ts"
import { forgetTrail, narrowTo, narrowView } from "./panel-layout.ts"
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
  type Column,
  type DiffColumn,
  type FileFace,
  type PanelKind,
  type TaskPanel,
  closeColumn,
  columnOf,
  editBrowser,
  restoreBrowser,
  restoreDiff,
  showBrowser,
  showDiff,
  showFile,
  showKind,
} from "./panel-model.ts"
import {
  readPanels,
  readStowed,
  remember,
  savePanels,
  saveStowed,
  savedPanels,
  stowAll,
  withPanel,
} from "./panel-storage.ts"

function keptPanels(): { panels: Record<string, TaskPanel>; stowed: Record<string, readonly Column[]> } {
  let kept = readPanels()
  if (isNarrow()) return { panels: kept, stowed: {} }
  let kinds = readStowed()
  if (blocksAreNew) {
    const was = oldLayout()
    if (was.open) kept = carryPanels(kept, was.sideChat)
    else kinds = stowAll(kept)
    try {
      if (was.open) savePanels(kept, Object.keys(kept))
      else saveStowed(kinds)
      startBlocks()
    } catch (err) {
      console.warn("[panels] layout not carried over", err)
    }
  }
  const away = (id: string, col: Column): boolean => kinds[id]?.includes(col.kind) ?? false
  const split = (stowed: boolean) =>
    Object.entries(kept).map(([id, panel]) => [id, panel.columns.filter((col) => away(id, col) === stowed)] as const)
  return {
    panels: Object.fromEntries(split(false).map(([id, columns]) => [id, { ...(kept[id] as TaskPanel), columns }])),
    stowed: Object.fromEntries(split(true)),
  }
}

const start = keptPanels()
const known = savedPanels()
const stowedAtStart = <K extends "browser" | "diff">(kind: K): Record<string, Extract<Column, { kind: K }>> =>
  Object.fromEntries(
    Object.entries(start.stowed).flatMap(([id, columns]) =>
      columns.filter((col): col is Extract<Column, { kind: K }> => col.kind === kind).map((col) => [id, col] as const),
    ),
  )

if (!hasDesktopBrowser())
  for (const [id, columns] of Object.entries(start.stowed)) for (const col of columns) dismissPanel(id, col.kind)

const panels = createStore(
  returnedPlace ? withPanel(start.panels, returnedPlace.taskId, returnedPlace.panel) : start.panels,
)
const unsaved = new Set<string>()
const FRESH: TaskPanel = { columns: [], weights: {} }
const parkedBrowsers = createStore<Readonly<Record<string, BrowserColumn>>>(stowedAtStart("browser"))
const parkedDiffs = createStore<Readonly<Record<string, DiffColumn>>>(stowedAtStart("diff"))
const asleep = new WeakSet<BrowserTab | DiffColumn>([
  ...Object.values(parkedBrowsers.get()).flatMap((col) => col.tabs),
  ...Object.values(parkedDiffs.get()),
])

let activeTaskId: string | null = null
let activeMachine: string | undefined

export function setActiveBrowserContext(taskId: string | null, machine?: string): void {
  activeTaskId = taskId
  activeMachine = machine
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

export const pageAsleep = (tab: BrowserTab): boolean => asleep.has(tab)

function stowedColumns(taskId: string): readonly Column[] {
  const browser = parkedBrowserOf(taskId)
  const diff = parkedDiffOf(taskId)
  return [...(browser ? [browser] : []), ...(diff && asleep.has(diff) ? [diff] : [])]
}

function parkBrowser(taskId: string, col: BrowserColumn): void {
  unsaved.add(taskId)
  parkedBrowsers.set({ ...parkedBrowsers.get(), [taskId]: col })
}

function unparkBrowser(taskId: string): BrowserColumn | null {
  const all = parkedBrowsers.get()
  const col = all[taskId]
  if (!col) return null
  const next = { ...all }
  delete next[taskId]
  for (const tab of col.tabs) asleep.delete(tab)
  unsaved.add(taskId)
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
  asleep.delete(col)
  unsaved.add(taskId)
  parkedDiffs.set(next)
  return col
}

function nextPage(taskId: string): number {
  const saved = columnOf(readPanels()[taskId] ?? FRESH, "browser")
  return saved?.kind === "browser" ? saved.next : 1
}

const numbered = (taskId: string, col: BrowserColumn): BrowserColumn => ({
  ...col,
  next: Math.max(col.next, nextPage(taskId)),
})

function ready(taskId: string, panel: TaskPanel): TaskPanel {
  if (!columnOf(panel, "browser")) return { ...panel, nextPage: nextPage(taskId) }
  return editBrowser(panel, (col) => ({ ...numbered(taskId, col), front: pagesInFront(taskId) }))
}

function settled({ nextPage: _next, ...panel }: TaskPanel): TaskPanel {
  return editBrowser(panel, ({ front: _front, ...col }) => col)
}

function withRestoredBrowser(taskId: string, panel: TaskPanel): TaskPanel {
  const parked = unparkBrowser(taskId)
  return parked ? restoreBrowser(panel, numbered(taskId, parked)) : panel
}

function withRestoredDiff(taskId: string, panel: TaskPanel): TaskPanel {
  const parked = unparkDiff(taskId)
  return parked ? restoreDiff(panel, parked) : panel
}

const sideColumns = (taskId: string) =>
  (panels.get()[taskId] ?? FRESH).columns.filter((col) => isNarrow() || col.kind !== "chat")

export function panelShown(taskId: string | null): boolean {
  if (newSession.get() !== null || page.get() !== null) return false
  return taskId === null || sideColumns(taskId).length > 0
}

function front(taskId: string, kind: PanelKind): void {
  const col = columnOf(panels.get()[taskId] ?? FRESH, kind)
  if (col) revealTab(taskId, col.kind === "browser" ? `page:${col.active}` : kind)
}

export const keptPanel = (taskId: string): TaskPanel => panels.get()[taskId] ?? FRESH

export const onPanelsChange = (fn: () => void): (() => void) => panels.subscribe(fn)

export function flushPanelsStorage(): void {
  if (unsaved.size === 0) return
  try {
    savePanels(panels.get(), unsaved, stowedColumns, known)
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
  const now = ready(taskId, panels.get()[taskId] ?? FRESH)
  const next = edit(now)
  if (next === now) return
  panels.set(remember(panels.get(), taskId, settled(next)))
  unsaved.add(taskId)
  if (opts?.persist !== false) flushPanelsStorage()
}

export function openColumn(taskId: string, kind: PanelKind): void {
  editPanel(taskId, (panel) => {
    const base =
      kind === "browser"
        ? withRestoredBrowser(taskId, panel)
        : kind === "diff"
          ? withRestoredDiff(taskId, panel)
          : panel
    return showKind(base, kind)
  })
}

export function showPanel(taskId: string, kind: PanelKind): void {
  clearPanelDismissed(taskId, kind)
  openColumn(taskId, kind)
  front(taskId, kind)
  if (isNarrow()) narrowTo(taskId, kind)
}

export function togglePanel(taskId: string, kind: Exclude<PanelKind, "browser" | "chat">): void {
  if (columnOf(panels.get()[taskId] ?? FRESH, kind) && tabShown(taskId, kind)) closePanelColumn(taskId, kind)
  else showPanel(taskId, kind)
}

export function openDiff(view: Preview, auto?: true): void {
  clearPanelDismissed(view.taskId, "diff")
  unparkDiff(view.taskId)
  editPanel(view.taskId, (panel) =>
    auto
      ? restoreDiff(panel, { kind: "diff", path: view.path, scope: view.scope, auto })
      : showDiff(panel, view.path, view.scope),
  )
  front(view.taskId, "diff")
  if (isNarrow()) narrowTo(view.taskId, "diff")
  openedAgain(view.taskId, view.path)
}

export function openFile(taskId: string, path: string, place?: FilePlace, face?: FileFace): void {
  rememberFile(taskId, path)
  clearPanelDismissed(taskId, "files")
  clearPanelDismissed(taskId, "browser")
  editPanel(taskId, (panel) => showFile(withRestoredBrowser(taskId, panel), path, undefined, place, face))
  front(taskId, "browser")
  if (isNarrow()) narrowTo(taskId, "browser")
  openedAgain(taskId, path)
}

export function openBrowser(taskId: string, url: string, opts?: Parameters<typeof showBrowser>[2]): void {
  clearBrowserDismissed(taskId)
  editPanel(taskId, (panel) => showBrowser(withRestoredBrowser(taskId, panel), url, opts))
  front(taskId, "browser")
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
  openBrowser(activeTaskId, localAddress(url) ?? url)
  return true
}

function settleClosed(taskId: string, kind: PanelKind): void {
  const left = panels.get()[taskId] ?? FRESH
  if (isNarrow() && narrowView.get() === kind && !columnOf(left, kind)) {
    showPanel(taskId, "files")
    forgetTrail()
  }
}

export function hideBrowser(taskId: string): void {
  const col = columnOf(panels.get()[taskId] ?? FRESH, "browser")
  if (col?.kind !== "browser") return
  parkBrowser(taskId, col)
  dismissPanel(taskId, "browser")
  editPanel(taskId, (panel) => closeColumn(panel, "browser"))
  settleClosed(taskId, "browser")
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
  flushPanelsStorage()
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
    flushPanelsStorage()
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
  const current = ready(taskId, panels.get()[taskId] ?? FRESH)
  const live = columnOf(current, "browser")
  const parked = parkedBrowserOf(taskId)
  const seed: TaskPanel =
    live?.kind === "browser"
      ? { columns: [live], weights: {} }
      : { columns: [parked ? numbered(taskId, parked) : blankBrowser(current.nextPage)], weights: {} }
  const next = update(seed)
  const nextCol = columnOf(next, "browser")
  if (nextCol?.kind !== "browser") return
  if (desktopTabId) queueAdoptedTab(browserPanelKey(taskId, nextCol.active), desktopTabId)
  if (live?.kind === "browser") {
    editPanel(taskId, (panel) => restoreBrowser(panel, nextCol))
  } else {
    parkBrowser(taskId, nextCol)
    flushPanelsStorage()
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
  if (!isNarrow()) front(opts.taskId, "browser")
  else narrowView.set("browser")
}

export function applyPanelPush(push: PanelPush, hereTaskId: string | null): void {
  const plan = planPanelPush(push, { taskId: hereTaskId, narrow: isNarrow() })
  if (!plan.reload && isNarrow() && hereTaskId === push.taskId && narrowView.get() === plan.tab) {
    editPanel(push.taskId, (panel) => applyBehind(panel, plan))
    return
  }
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
  if (plan.show) front(push.taskId, plan.tab)
}
