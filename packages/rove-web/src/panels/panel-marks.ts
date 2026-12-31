import { createStore, useStore } from "../store.ts"
import type { PanelKind } from "./panel-model.ts"

const panelDismissed = createStore<ReadonlySet<string>>(new Set())
const panelUnread = createStore<ReadonlySet<string>>(new Set())

export const onDismissedChange = (fn: () => void): (() => void) => panelDismissed.subscribe(fn)

const kindKey = (taskId: string, kind: PanelKind): string => `${taskId}\0${kind}`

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
