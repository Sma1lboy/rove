import { type BrowserWindow, session } from "electron"
import { type BrowserBounds, sameBounds, scaleBounds } from "./browser-protocol"
import { BROWSER_PARTITION, type ManagedTab } from "./browser-tab"

const ALLOWED_BROWSER_PERMISSIONS = new Set(["clipboard-sanitized-write", "fullscreen"])
const SHORTCUT_DEDUP_MS = 150

export class BrowserViewHost {
  window: BrowserWindow | null = null
  bridgeOrigin: string | null = null
  private partitionConfigured = false
  private lastShortcutCloseAt = 0
  private lastShortcutReloadAt = 0

  constructor(private readonly configurePartitionHook?: () => void) {}

  setWindow(win: BrowserWindow | null, bridgeOrigin: string | null, tabs: readonly ManagedTab[]): void {
    if (this.window !== win) {
      const prev = this.window && !this.window.isDestroyed() ? this.window : null
      for (const tab of tabs) {
        if (prev) this.detach(prev, tab)
        else {
          tab.visible = false
          tab.appliedBounds = undefined
        }
      }
    }
    const changed = this.window !== win
    this.window = win
    this.bridgeOrigin = bridgeOrigin
    if (changed) for (const tab of tabs) this.attachHidden(tab)
    if (win) this.configurePartition()
  }

  configurePartition(): void {
    if (this.partitionConfigured) return
    this.partitionConfigured = true
    if (this.configurePartitionHook) {
      this.configurePartitionHook()
      return
    }
    const ses = session.fromPartition(BROWSER_PARTITION)
    ses.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(ALLOWED_BROWSER_PERMISSIONS.has(permission))
    })
    ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_BROWSER_PERMISSIONS.has(permission))
  }

  hasLiveWindow(): boolean {
    return Boolean(this.window && !this.window.isDestroyed())
  }

  emit(channel: string, payload: unknown): void {
    if (!this.window || this.window.isDestroyed()) return
    this.window.webContents.send(channel, payload)
  }

  scaledBounds(bounds: BrowserBounds): BrowserBounds {
    const factor = this.window && !this.window.isDestroyed() ? this.window.webContents.getZoomFactor() : 1
    return scaleBounds(bounds, factor)
  }

  attachHidden(tab: ManagedTab): void {
    if (!this.window || this.window.isDestroyed()) return
    tab.view.setVisible(false)
    this.window.contentView.addChildView(tab.view)
  }

  hide(tab: ManagedTab): void {
    try {
      tab.view.setVisible(false)
    } catch {}
    tab.visible = false
    tab.appliedBounds = undefined
  }

  private detach(win: BrowserWindow, tab: ManagedTab): void {
    try {
      tab.view.setVisible(false)
    } catch {}
    try {
      win.contentView.removeChildView(tab.view)
    } catch {}
    tab.visible = false
    tab.appliedBounds = undefined
  }

  detachCurrent(tab: ManagedTab): void {
    if (this.window && !this.window.isDestroyed()) {
      this.detach(this.window, tab)
      return
    }
    tab.visible = false
    tab.appliedBounds = undefined
  }

  reveal(tab: ManagedTab, scaled: BrowserBounds): boolean {
    if (!this.window || this.window.isDestroyed()) return false
    if (!sameBounds(tab.appliedBounds, scaled)) {
      tab.view.setBounds(scaled)
      tab.appliedBounds = scaled
    }
    if (!tab.visible) {
      this.window.contentView.addChildView(tab.view)
      tab.view.setVisible(true)
      tab.visible = true
    }
    return true
  }

  refreshBounds(tabs: readonly ManagedTab[]): void {
    if (!this.hasLiveWindow()) return
    for (const tab of tabs) {
      if (tab.visible && tab.bounds.width > 0 && tab.bounds.height > 0) {
        const scaled = this.scaledBounds(tab.bounds)
        if (!sameBounds(tab.appliedBounds, scaled)) {
          tab.view.setBounds(scaled)
          tab.appliedBounds = scaled
        }
      }
    }
  }

  focusRenderer(): void {
    if (!this.window || this.window.isDestroyed()) return
    this.window.webContents.focus()
  }

  markShortcutReload(): void {
    this.lastShortcutReloadAt = Date.now()
  }

  markShortcutClose(): void {
    this.lastShortcutCloseAt = Date.now()
  }

  wasRecentShortcutReload(): boolean {
    return Date.now() - this.lastShortcutReloadAt < SHORTCUT_DEDUP_MS
  }

  wasRecentShortcutClose(): boolean {
    return Date.now() - this.lastShortcutCloseAt < SHORTCUT_DEDUP_MS
  }

  destroyWebContents(tab: ManagedTab): void {
    const wc = tab.view.webContents
    if (wc.isDestroyed()) return
    try {
      if (wc.debugger.isAttached()) wc.debugger.detach()
    } catch {}
    try {
      wc.close({ waitForBeforeUnload: false })
    } catch {}
  }
}
