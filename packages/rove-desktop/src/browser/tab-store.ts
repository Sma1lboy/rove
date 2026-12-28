import { normalizeComparableUrl } from "./action-helpers"
import type { BrowserTabInfo } from "./browser-protocol"
import { type ManagedTab, tabInfoOf } from "./browser-tab"

export class BrowserTabStore {
  private readonly tabs = new Map<string, ManagedTab>()
  private readonly byPanelKey = new Map<string, string>()
  private readonly activeByTask = new Map<string, string>()
  activeId: string | null = null

  get(id: string): ManagedTab | undefined {
    return this.tabs.get(id)
  }

  getByPanelKey(panelKey: string): ManagedTab | undefined {
    const id = this.byPanelKey.get(panelKey)
    return id ? this.tabs.get(id) : undefined
  }

  deletePanelKey(panelKey: string): void {
    this.byPanelKey.delete(panelKey)
  }

  values(): ManagedTab[] {
    return [...this.tabs.values()]
  }

  openedBy(id: string): ManagedTab[] {
    return this.values().filter((tab) => tab.openerId === id)
  }

  add(tab: ManagedTab): void {
    this.tabs.set(tab.id, tab)
    if (tab.panelKey) this.byPanelKey.set(tab.panelKey, tab.id)
    this.markActive(tab)
  }

  markActive(tab: ManagedTab): void {
    this.activeId = tab.id
    if (tab.taskId) this.activeByTask.set(tab.taskId, tab.id)
  }

  infoOf(tab: ManagedTab): BrowserTabInfo {
    return tabInfoOf(tab, this.activeId)
  }

  live(tab: ManagedTab | undefined, onDead: (dead: ManagedTab) => void): ManagedTab | undefined {
    if (!tab) return undefined
    if (tab.view.webContents.isDestroyed()) {
      onDead(tab)
      return undefined
    }
    return tab
  }

  findByTask(taskId: string, onDead: (dead: ManagedTab) => void): ManagedTab | undefined {
    const taskActiveId = this.activeByTask.get(taskId)
    const taskActive = taskActiveId ? this.live(this.tabs.get(taskActiveId), onDead) : undefined
    if (taskActive?.taskId === taskId) return taskActive
    const active = this.activeId ? this.live(this.tabs.get(this.activeId), onDead) : undefined
    if (active?.taskId === taskId) return active
    for (const tab of this.values()) {
      if (tab.taskId === taskId && this.live(tab, onDead)) return tab
    }
    return undefined
  }

  findAnyLive(onDead: (dead: ManagedTab) => void): ManagedTab | undefined {
    const active = this.activeId ? this.live(this.tabs.get(this.activeId), onDead) : undefined
    if (active) return active
    for (const tab of this.values()) {
      if (this.live(tab, onDead)) return tab
    }
    return undefined
  }

  resolve(id: string | undefined, taskId: string | undefined, onDead: (dead: ManagedTab) => void): ManagedTab {
    if (id) {
      const direct = this.live(this.tabs.get(id), onDead)
      if (direct) return direct
      if (taskId) {
        const byPanel = this.byPanelKey.get(`${taskId}:${id}`)
        const hit = byPanel ? this.live(this.tabs.get(byPanel), onDead) : undefined
        if (hit) return hit
      }
      for (const tab of this.values()) {
        if (tab.panelKey === id && this.live(tab, onDead)) return tab
      }
      throw new Error(`TAB_NOT_FOUND: browser tab "${id}" not found`)
    }
    if (taskId) {
      const hit = this.findByTask(taskId, onDead)
      if (hit) return hit
      throw new Error(
        `TAB_NOT_FOUND: no browser tab is open for task "${taskId}" — open one with \`rove api web nav <url>\``,
      )
    }
    const any = this.findAnyLive(onDead)
    if (any) return any
    throw new Error("TAB_NOT_FOUND: no browser tab is open — open one with `rove api web tab new --url <url>`")
  }

  bindPanelKey(tab: ManagedTab, panelKey: string, taskId?: string): ManagedTab {
    if (tab.panelKey && this.byPanelKey.get(tab.panelKey) === tab.id) this.byPanelKey.delete(tab.panelKey)
    tab.panelKey = panelKey
    if (taskId) tab.taskId = taskId
    tab.revealed = true
    this.byPanelKey.set(panelKey, tab.id)
    this.markActive(tab)
    return tab
  }

  findUnadopted(taskId: string, url: string | undefined, onDead: (dead: ManagedTab) => void): ManagedTab | undefined {
    const candidates = this.values().filter((t) => !t.panelKey && t.taskId === taskId && this.live(t, onDead))
    if (candidates.length === 0) return undefined
    const targetUrl = normalizeComparableUrl(url)
    if (targetUrl) {
      const urlMatch = candidates.find((t) => normalizeComparableUrl(t.view.webContents.getURL()) === targetUrl)
      if (urlMatch) return urlMatch
    }
    const taskActiveId = this.activeByTask.get(taskId)
    return (
      candidates.find((t) => t.owner === "agent" && t.id === taskActiveId) ??
      candidates.find((t) => t.owner === "agent")
    )
  }

  findByPanelKeyOrScan(panelKey: string): ManagedTab | undefined {
    const id = this.byPanelKey.get(panelKey)
    const direct = id ? this.tabs.get(id) : undefined
    if (direct) return direct
    if (id) this.byPanelKey.delete(panelKey)
    return this.values().find((t) => t.panelKey === panelKey)
  }

  remove(tab: ManagedTab): boolean {
    if (!this.tabs.delete(tab.id)) return false
    const opener = tab.openerId ? this.tabs.get(tab.openerId) : undefined
    if (tab.panelKey && this.byPanelKey.get(tab.panelKey) === tab.id) this.byPanelKey.delete(tab.panelKey)
    if (tab.taskId && this.activeByTask.get(tab.taskId) === tab.id) {
      const next = opener?.taskId === tab.taskId ? opener : this.values().find((t) => t.taskId === tab.taskId)
      if (next) this.activeByTask.set(tab.taskId, next.id)
      else this.activeByTask.delete(tab.taskId)
    }
    if (this.activeId === tab.id) this.activeId = opener?.id ?? this.tabs.keys().next().value ?? null
    return true
  }

  list(
    taskId: string | undefined,
    onDead: (dead: ManagedTab) => void,
  ): {
    tabs: BrowserTabInfo[]
    activeTabId: string | null
  } {
    const tabs = this.values()
      .filter((t) => !taskId || t.taskId === taskId)
      .map((t) => this.infoOf(t))
    const activeTabId = taskId ? (this.findByTask(taskId, onDead)?.id ?? null) : this.activeId
    return { tabs, activeTabId }
  }
}
