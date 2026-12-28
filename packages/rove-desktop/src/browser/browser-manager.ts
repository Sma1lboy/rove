import type { BrowserWindow, WebContents } from "electron"
import { isMutatingBatchStep, ownerHumanError, summarizeExpr } from "./action-helpers"
import { batchTab, evalTab, navigateContents, screenshotTab, snapTab } from "./browser-automation"
import { actionEvent, closedEvent, handoffEvent } from "./browser-events"
import { fetchFromTab } from "./browser-fetch"
import {
  type BatchResult,
  type BatchStep,
  type BrowserActionKind,
  type BrowserBounds,
  type BrowserHandoffEvent,
  type BrowserOwner,
  type BrowserTabInfo,
  type FetchResult,
  type ScreenshotResult,
  type SnapshotResult,
  clampBounds,
  sameBounds,
  validateBrowserUrl,
} from "./browser-protocol"
import { BROWSER_PARTITION, type ManagedTab, createManagedTab } from "./browser-tab"
import { type OverlayFactory, createOverlay } from "./presence/overlay"
import { BrowserPresence } from "./presence/presence"
import { BrowserTabStore } from "./tab-store"
import { BrowserViewHost } from "./view-host"

export { BROWSER_PARTITION }

const MAX_OPENED_PER_TAB = 5

export interface BrowserManagerHooks {
  readonly createTab?: typeof createManagedTab
  readonly configurePartition?: () => void
  readonly createOverlay?: OverlayFactory
}

export class BrowserManager {
  private readonly store = new BrowserTabStore()
  private readonly host: BrowserViewHost
  readonly presence: BrowserPresence
  private nextNum = 1

  constructor(
    private readonly log: (message: string) => void,
    private readonly hooks: BrowserManagerHooks = {},
  ) {
    this.host = new BrowserViewHost(hooks.configurePartition)
    this.presence = new BrowserPresence(this.host, hooks.createOverlay ?? (hooks.createTab ? null : createOverlay), {
      take: (tab) => void this.handoffTab({ id: tab.id, owner: "human" }),
      back: (tab) => void this.handoffTab({ id: tab.id, owner: "agent" }),
    })
  }

  setWindow(win: BrowserWindow | null, bridgeOrigin: string | null): void {
    if (this.host.window !== win) this.presence.detach()
    this.host.setWindow(win, bridgeOrigin, this.store.values())
  }

  private infoOf(tab: ManagedTab): BrowserTabInfo {
    return this.store.infoOf(tab)
  }

  private pushState(tab: ManagedTab): void {
    this.host.emit("rove-browser:state", this.infoOf(tab))
  }

  private emitAction(tab: ManagedTab, action: BrowserActionKind, detail: string): void {
    this.host.emit("rove-browser:action", actionEvent(tab, action, detail))
    this.presence.act(tab, action, detail)
  }

  private async shown<T>(tab: ManagedTab, run: () => Promise<T>): Promise<T> {
    try {
      const result = await run()
      this.presence.settle(tab)
      return result
    } catch (err) {
      this.presence.settle(tab, err instanceof Error ? err.message : String(err))
      throw err
    }
  }

  private maybeReveal(tab: ManagedTab, background?: boolean): void {
    if (background || tab.revealed) return
    tab.revealed = true
    this.host.emit("rove-browser:reveal", this.infoOf(tab))
  }

  private assertAgentControl(tab: ManagedTab, force?: boolean): void {
    if (tab.owner === "human" && !force) throw ownerHumanError(tab.id)
  }

  private createTab(opts: {
    readonly panelKey?: string
    readonly taskId?: string
    readonly openerId?: string
    readonly webContents?: WebContents
    readonly owner: BrowserOwner
  }): ManagedTab {
    this.host.configurePartition()
    const id = `b-${this.nextNum++}`
    const factory = this.hooks.createTab ?? createManagedTab
    const tab = factory(
      { id, ...opts },
      {
        bridgeOrigin: () => this.host.bridgeOrigin,
        log: this.log,
        onState: (next) => this.pushState(next),
        onDestroyed: (dead) => this.forgetTab(dead),
        onOpen: (opener, url) => this.openerFor(opener, url),
        onReloadShortcut: () => this.host.markShortcutReload(),
        onCloseRequest: (target) => {
          this.host.markShortcutClose()
          this.destroyTab(target)
          this.host.focusRenderer()
        },
      },
    )
    tab.point = (at, kind, name, around) => this.presence.point(tab, at, kind, name, around)
    tab.look = (here, around) => this.presence.seen(tab, here, around)
    this.store.add(tab)
    this.host.attachHidden(tab)
    return tab
  }

  private openerFor(opener: ManagedTab, url: string): ((webContents?: WebContents) => WebContents) | null {
    if (url && url !== "about:blank") {
      try {
        validateBrowserUrl(url, this.host.bridgeOrigin)
      } catch {
        return null
      }
    }
    if (this.store.openedBy(opener.id).length >= MAX_OPENED_PER_TAB) return null
    return (webContents) => {
      const { taskId, owner } = opener
      const tab = this.createTab({ taskId, owner, openerId: opener.id, webContents })
      this.presence.follow(tab)
      const wc = tab.view.webContents
      wc.on("did-navigate", (_event, at) => {
        if (opener.revealed && !at.startsWith("about:")) this.maybeReveal(tab)
      })
      return wc
    }
  }

  private resolveTab(id?: string, taskId?: string): ManagedTab {
    return this.store.resolve(id, taskId, (dead) => this.forgetTab(dead))
  }

  async attachPanelTab(opts: {
    readonly panelKey: string
    readonly taskId?: string
    readonly url?: string
    readonly adoptTabId?: string
  }): Promise<BrowserTabInfo> {
    const onDead = (dead: ManagedTab) => this.forgetTab(dead)
    let tab = this.store.live(this.store.getByPanelKey(opts.panelKey), onDead)
    let adopted = false
    if (!tab && opts.adoptTabId) {
      const hit = this.store.live(this.store.get(opts.adoptTabId), onDead)
      if (hit) {
        tab = this.store.bindPanelKey(hit, opts.panelKey, opts.taskId)
        adopted = true
      }
    }
    if (!tab && opts.taskId) {
      const hit = this.store.findUnadopted(opts.taskId, opts.url, onDead)
      if (hit) {
        tab = this.store.bindPanelKey(hit, opts.panelKey, opts.taskId)
        adopted = true
      }
    }
    if (!tab) {
      tab = this.createTab({ panelKey: opts.panelKey, taskId: opts.taskId, owner: "human" })
      if (opts.url) {
        const valid = validateBrowserUrl(opts.url, this.host.bridgeOrigin)
        void tab.view.webContents.loadURL(valid.href).catch(() => {})
      }
    } else if (adopted && opts.url) {
      const current = tab.view.webContents.getURL()
      if (!current || current === "about:blank") {
        const valid = validateBrowserUrl(opts.url, this.host.bridgeOrigin)
        void tab.view.webContents.loadURL(valid.href).catch(() => {})
      }
    }
    return this.infoOf(tab)
  }

  refreshBounds(): void {
    this.host.refreshBounds(this.store.values())
  }

  setBounds(id: string, bounds: BrowserBounds): void {
    const tab = this.store.get(id)
    if (!tab || !this.host.hasLiveWindow()) return
    const next = clampBounds(bounds)
    if (next.width <= 0 || next.height <= 0) {
      tab.bounds = next
      this.setVisible(id, false)
      return
    }
    const scaled = this.host.scaledBounds(next)
    if (tab.visible && sameBounds(tab.appliedBounds, scaled)) {
      tab.bounds = next
      return
    }
    tab.bounds = next
    if (this.host.reveal(tab, scaled)) this.store.markActive(tab)
    this.presence.sync()
  }

  setVisible(id: string, visible: boolean): void {
    const tab = this.store.get(id)
    if (!tab || !this.host.hasLiveWindow()) return
    if (!visible) {
      if (tab.visible) this.host.hide(tab)
    } else if (tab.bounds.width > 0 && tab.bounds.height > 0) {
      if (this.host.reveal(tab, this.host.scaledBounds(tab.bounds))) this.store.markActive(tab)
    }
    this.presence.sync()
  }

  focusRenderer(): void {
    this.host.focusRenderer()
  }

  focusedTab(): ManagedTab | undefined {
    const onDead = (dead: ManagedTab) => this.forgetTab(dead)
    for (const tab of this.store.values()) {
      if (tab.visible && this.store.live(tab, onDead) && tab.view.webContents.isFocused()) return tab
    }
    return undefined
  }

  reloadFocusedTab(ignoreCache = false): boolean {
    if (this.host.wasRecentShortcutReload()) return true
    const tab = this.focusedTab()
    if (!tab) return false
    if (ignoreCache) tab.view.webContents.reloadIgnoringCache()
    else tab.view.webContents.reload()
    return true
  }

  closeFocusedTab(): boolean {
    if (this.host.wasRecentShortcutClose()) return true
    const tab = this.focusedTab()
    if (!tab) return false
    this.destroyTab(tab)
    this.host.focusRenderer()
    return true
  }

  async capturePngBase64(id: string, rect?: BrowserBounds): Promise<string> {
    const tab = this.resolveTab(id)
    const image = await tab.view.webContents.capturePage(rect)
    return image.toPNG().toString("base64")
  }

  evaluateInTab(id: string, source: string, focus = false): Promise<unknown> {
    const tab = this.resolveTab(id)
    if (focus) tab.view.webContents.focus()
    return tab.view.webContents.executeJavaScript(source, true)
  }

  listTabs(taskId?: string): { tabs: BrowserTabInfo[]; activeTabId: string | null } {
    return this.store.list(taskId, (dead) => this.forgetTab(dead))
  }

  async newTab(opts: {
    readonly url?: string
    readonly taskId?: string
    readonly owner?: BrowserOwner
    readonly waitUntil?: "load" | "domcontentloaded" | "none"
    readonly timeoutMs?: number
    readonly background?: boolean
  }): Promise<BrowserTabInfo> {
    const tab = this.createTab({ taskId: opts.taskId, owner: opts.owner ?? "agent" })
    const { url } = opts
    if (url) {
      this.emitAction(tab, "nav", url)
      await this.shown(tab, () =>
        navigateContents(tab.view.webContents, url, {
          bridgeOrigin: this.host.bridgeOrigin,
          waitUntil: opts.waitUntil ?? "load",
          timeoutMs: opts.timeoutMs,
        }),
      )
    }
    const info = this.infoOf(tab)
    if (tab.owner === "human") this.host.emit("rove-browser:handoff", handoffEvent(tab, "agent", Date.now()))
    this.maybeReveal(tab, opts.background)
    return info
  }

  closeTab(id?: string, taskId?: string): { closed: boolean; id: string } {
    const tab = this.resolveTab(id, taskId)
    this.destroyTab(tab)
    return { closed: true, id: tab.id }
  }

  closeByPanelKey(panelKey: string): boolean {
    const tab = this.store.findByPanelKeyOrScan(panelKey)
    if (!tab) return false
    this.destroyTab(tab)
    return true
  }

  private forgetTab(tab: ManagedTab): void {
    if (!this.store.remove(tab)) return
    this.host.detachCurrent(tab)
    this.presence.forget(tab)
    this.host.emit("rove-browser:closed", closedEvent(tab))
  }

  private destroyTab(tab: ManagedTab): void {
    this.forgetTab(tab)
    this.host.destroyWebContents(tab)
  }

  focusTab(id?: string, taskId?: string): BrowserTabInfo {
    const tab = this.resolveTab(id, taskId)
    this.store.markActive(tab)
    if (this.host.hasLiveWindow() && tab.bounds.width > 0 && tab.bounds.height > 0) {
      this.host.reveal(tab, this.host.scaledBounds(tab.bounds))
      this.presence.sync()
    }
    const info = this.infoOf(tab)
    this.host.emit("rove-browser:focus", info)
    return info
  }

  handoffTab(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly owner?: BrowserOwner
    readonly reason?: string
  }): BrowserHandoffEvent {
    const tab = this.resolveTab(opts.id, opts.taskId)
    const previousOwner = tab.owner
    const owner: BrowserOwner = opts.owner ?? (previousOwner === "agent" ? "human" : "agent")
    const at = Date.now()
    tab.owner = owner
    tab.handoffReason = opts.reason
    tab.handoffAt = at
    if (!tab.taskId && opts.taskId) tab.taskId = opts.taskId
    this.store.markActive(tab)
    const event = handoffEvent(tab, previousOwner, at)
    this.presence.changed(tab)
    this.pushState(tab)
    this.host.emit("rove-browser:handoff", event)
    return event
  }

  async navigate(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly url?: string
    readonly go?: "back" | "forward" | "reload"
    readonly waitUntil?: "load" | "domcontentloaded" | "none"
    readonly timeoutMs?: number
    readonly background?: boolean
    readonly force?: boolean
    readonly origin?: "agent" | "renderer"
  }): Promise<BrowserTabInfo> {
    const fromAgent = opts.origin !== "renderer"
    if (fromAgent && !opts.id && opts.url) {
      const onDead = (dead: ManagedTab) => this.forgetTab(dead)
      const existing = opts.taskId ? this.store.findByTask(opts.taskId, onDead) : this.store.findAnyLive(onDead)
      if (!existing) {
        return this.newTab({
          url: opts.url,
          taskId: opts.taskId,
          waitUntil: opts.waitUntil,
          timeoutMs: opts.timeoutMs,
          background: opts.background,
        })
      }
    }
    const tab = this.resolveTab(opts.id, opts.taskId)
    if (fromAgent) {
      this.assertAgentControl(tab, opts.force)
      this.emitAction(tab, "nav", opts.url ?? opts.go ?? "")
    }
    const wc = tab.view.webContents
    if (opts.go === "back") {
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    } else if (opts.go === "forward") {
      if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
    } else if (opts.go === "reload") {
      wc.reload()
    } else if (opts.url) {
      const { url } = opts
      const load = () =>
        navigateContents(wc, url, {
          bridgeOrigin: this.host.bridgeOrigin,
          waitUntil: opts.waitUntil ?? "load",
          timeoutMs: opts.timeoutMs,
        })
      await (fromAgent ? this.shown(tab, load) : load())
    } else {
      throw new Error("nav requires --url or --go back|forward|reload")
    }
    this.store.markActive(tab)
    const info = this.infoOf(tab)
    this.pushState(tab)
    if (fromAgent) this.maybeReveal(tab, opts.background)
    return info
  }

  async snap(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly interactive?: boolean
    readonly root?: string
    readonly maxNodes?: number
  }): Promise<SnapshotResult> {
    const tab = this.resolveTab(opts.id, opts.taskId)
    this.emitAction(tab, "snap", opts.root ?? (opts.interactive ? "interactive" : "page"))
    return this.shown(tab, () =>
      snapTab(tab, { interactive: opts.interactive, root: opts.root, maxNodes: opts.maxNodes }),
    )
  }

  async eval(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly expr: string
    readonly awaitPromise?: boolean
    readonly force?: boolean
  }): Promise<{ id: string; url: string; value: unknown; undefined?: true }> {
    const tab = this.resolveTab(opts.id, opts.taskId)
    this.assertAgentControl(tab, opts.force)
    this.emitAction(tab, "eval", summarizeExpr(opts.expr))
    return this.shown(tab, () => evalTab(tab, opts.expr, { awaitPromise: opts.awaitPromise }))
  }

  async batch(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly steps: readonly BatchStep[]
    readonly force?: boolean
  }): Promise<BatchResult> {
    const tab = this.resolveTab(opts.id, opts.taskId)
    if (!opts.force && opts.steps.some(isMutatingBatchStep)) this.assertAgentControl(tab, false)
    const before = new Set(this.store.openedBy(tab.id))
    const result = await batchTab(tab, opts.steps, {
      bridgeOrigin: this.host.bridgeOrigin,
      onAction: (action, detail) => this.emitAction(tab, action, detail),
      assertControl: (step) => {
        if (!opts.force && isMutatingBatchStep(step)) this.assertAgentControl(tab, false)
      },
      capturePngBase64: (id, rect) => this.capturePngBase64(id, rect),
    })
    this.presence.settle(tab, result.ok ? undefined : result.results.at(-1)?.error)
    const opened = this.store.openedBy(tab.id).filter((one) => !before.has(one))
    return opened.length > 0 ? { ...result, opened: opened.map((one) => this.infoOf(one)) } : result
  }

  async fetch(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly url: string
    readonly method?: string
    readonly headers?: Readonly<Record<string, string>>
    readonly body?: string
  }): Promise<FetchResult> {
    const tab = this.resolveTab(opts.id, opts.taskId)
    return fetchFromTab(tab, {
      url: opts.url,
      method: opts.method,
      headers: opts.headers,
      body: opts.body,
      bridgeOrigin: this.host.bridgeOrigin,
    })
  }

  async screenshot(opts: {
    readonly id?: string
    readonly taskId?: string
    readonly rect?: BrowserBounds
    readonly out?: string
  }): Promise<ScreenshotResult> {
    const tab = this.resolveTab(opts.id, opts.taskId)
    this.emitAction(tab, "screenshot", opts.out ?? "viewport")
    return this.shown(tab, () =>
      screenshotTab(tab, {
        rect: opts.rect,
        out: opts.out,
        capturePngBase64: (id, rect) => this.capturePngBase64(id, rect),
      }),
    )
  }

  dispose(): void {
    for (const tab of this.store.values()) this.destroyTab(tab)
    this.presence.detach()
    this.host.window = null
  }
}
