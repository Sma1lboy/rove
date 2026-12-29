import type {
  BrowserActionEvent,
  BrowserActionKind,
  BrowserClosedEvent,
  BrowserHandoffEvent,
  BrowserOwner,
} from "./browser-protocol"
import type { ManagedTab } from "./browser-tab"

const scope = (tab: ManagedTab) => ({
  id: tab.id,
  ...(tab.panelKey ? { panelKey: tab.panelKey } : {}),
  ...(tab.taskId ? { taskId: tab.taskId } : {}),
})

export function actionEvent(tab: ManagedTab, action: BrowserActionKind, detail: string): BrowserActionEvent {
  return { ...scope(tab), action, detail, at: Date.now() }
}

export function closedEvent(tab: ManagedTab): BrowserClosedEvent {
  return scope(tab)
}

export function handoffEvent(tab: ManagedTab, previousOwner: BrowserOwner, at: number): BrowserHandoffEvent {
  const wc = tab.view.webContents
  const destroyed = wc.isDestroyed()
  return {
    ...scope(tab),
    url: destroyed ? "" : wc.getURL(),
    title: destroyed ? "" : wc.getTitle(),
    owner: tab.owner,
    previousOwner,
    ...(tab.openerId ? { openerId: tab.openerId } : {}),
    ...(tab.handoffReason ? { reason: tab.handoffReason } : {}),
    at,
  }
}
