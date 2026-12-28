import { type BrowserWindowConstructorOptions, type WebContents, WebContentsView } from "electron"
import { browserViewShortcut } from "../shell/menu-keys"
import { type BrowserBounds, type BrowserOwner, type BrowserTabInfo, validateBrowserUrl } from "./browser-protocol"
import type { AutomationTab } from "./page-target"

export const BROWSER_PARTITION = "persist:rove-browser"

export interface ManagedTab extends AutomationTab {
  readonly view: WebContentsView
  panelKey?: string
  taskId?: string
  readonly openerId?: string
  owner: BrowserOwner
  handoffReason?: string
  handoffAt?: number
  visible: boolean
  revealed: boolean
  bounds: BrowserBounds
  appliedBounds?: BrowserBounds
  loading: boolean
}

type PopupOptions = BrowserWindowConstructorOptions & { readonly webContents?: WebContents }

export function tabInfoOf(tab: ManagedTab, activeId: string | null): BrowserTabInfo {
  const wc = tab.view.webContents
  const destroyed = wc.isDestroyed()
  return {
    id: tab.id,
    ...(tab.panelKey ? { panelKey: tab.panelKey } : {}),
    ...(tab.taskId ? { taskId: tab.taskId } : {}),
    url: destroyed ? "" : wc.getURL(),
    title: destroyed ? "" : wc.getTitle(),
    loading: tab.loading,
    canGoBack: destroyed ? false : wc.navigationHistory.canGoBack(),
    canGoForward: destroyed ? false : wc.navigationHistory.canGoForward(),
    visible: tab.visible,
    active: activeId === tab.id,
    ...(tab.openerId ? { openerId: tab.openerId } : {}),
    owner: tab.owner,
    ...(tab.handoffReason ? { handoffReason: tab.handoffReason } : {}),
    ...(tab.handoffAt !== undefined ? { handoffAt: tab.handoffAt } : {}),
  }
}

export function createManagedTab(
  opts: {
    readonly id: string
    readonly panelKey?: string
    readonly taskId?: string
    readonly openerId?: string
    readonly webContents?: WebContents
    readonly owner: BrowserOwner
  },
  hooks: {
    readonly bridgeOrigin: () => string | null
    readonly log: (message: string) => void
    readonly onState: (tab: ManagedTab) => void
    readonly onDestroyed: (tab: ManagedTab) => void
    readonly onOpen: (opener: ManagedTab, url: string) => ((webContents?: WebContents) => WebContents) | null
    readonly onCloseRequest?: (tab: ManagedTab) => void
    readonly onReloadShortcut?: (tab: ManagedTab) => void
  },
): ManagedTab {
  const view = new WebContentsView({
    ...(opts.webContents ? { webContents: opts.webContents } : {}),
    webPreferences: {
      partition: BROWSER_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })
  view.setBackgroundColor("#141413")
  view.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
  view.setVisible(false)
  const tab: ManagedTab = {
    id: opts.id,
    view,
    webContents: view.webContents,
    refs: new Map(),
    ...(opts.panelKey ? { panelKey: opts.panelKey } : {}),
    ...(opts.taskId ? { taskId: opts.taskId } : {}),
    ...(opts.openerId ? { openerId: opts.openerId } : {}),
    owner: opts.owner,
    visible: false,
    revealed: Boolean(opts.panelKey),
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    loading: false,
  }
  const wc = view.webContents
  wc.on("before-input-event", (event, input) => {
    const action = browserViewShortcut(input, process.platform === "darwin")
    if (!action) return
    event.preventDefault()
    if (action === "reload") {
      hooks.onReloadShortcut?.(tab)
      wc.reload()
    } else if (action === "force-reload") {
      hooks.onReloadShortcut?.(tab)
      wc.reloadIgnoringCache()
    } else if (action === "back") {
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    } else if (action === "forward") {
      if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
    } else if (action === "close") {
      hooks.onCloseRequest?.(tab)
    }
  })
  wc.setWindowOpenHandler(({ url }) => {
    const open = hooks.onOpen(tab, url)
    if (!open) return { action: "deny" }
    return { action: "allow", outlivesOpener: true, createWindow: (options: PopupOptions) => open(options.webContents) }
  })
  wc.on("will-navigate", (event, url) => {
    try {
      validateBrowserUrl(url, hooks.bridgeOrigin())
    } catch {
      event.preventDefault()
    }
  })
  wc.on("did-start-loading", () => {
    tab.loading = true
    hooks.onState(tab)
  })
  wc.on("did-stop-loading", () => {
    tab.loading = false
    hooks.onState(tab)
  })
  wc.on("did-navigate", () => {
    tab.refs = new Map()
    hooks.onState(tab)
  })
  wc.on("did-navigate-in-page", () => hooks.onState(tab))
  wc.on("page-title-updated", () => hooks.onState(tab))
  wc.on("did-fail-load", (_e, code, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3) return
    tab.loading = false
    hooks.log(`browser ${opts.id} load failed (${code}): ${description} ${failedUrl}`)
    hooks.onState(tab)
  })
  wc.once("destroyed", () => hooks.onDestroyed(tab))
  return tab
}
