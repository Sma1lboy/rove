import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"

export type TabStripMenuAction = "rename" | "continueEngine" | "copyAddress" | "copySessionId" | "closeOthers" | "close"

export interface TabStripMenuItem {
  readonly action: TabStripMenuAction
  readonly labelKey: string
  readonly danger?: boolean
  readonly bindingId?: string
}

export function tabStripMenuItems(tab: TerminalTab, tabCount: number): TabStripMenuItem[] {
  const items: TabStripMenuItem[] = [
    { action: "rename", labelKey: "terminal.tab.menu.rename", bindingId: "chat.tab.rename" },
  ]
  if (tab.kind === "engine") {
    items.push({
      action: "continueEngine",
      labelKey: "terminal.tab.menu.continueEngine",
      bindingId: "chat.tab.fork",
    })
  }
  if (tab.kind !== "content") items.push({ action: "copyAddress", labelKey: "terminal.tab.menu.copyAddress" })
  if (tab.kind === "engine") items.push({ action: "copySessionId", labelKey: "terminal.tab.menu.copySessionId" })
  if (tabCount > 1) items.push({ action: "closeOthers", labelKey: "terminal.tab.menu.closeOthers", danger: true })
  items.push({ action: "close", labelKey: "terminal.tab.menu.close", bindingId: "chat.tab.close" })
  return items
}
