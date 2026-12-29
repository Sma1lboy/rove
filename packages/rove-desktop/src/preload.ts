import { contextBridge, ipcRenderer, sharedTexture, webUtils } from "electron"
import type {
  BrowserActionEvent,
  BrowserBounds,
  BrowserClosedEvent,
  BrowserCookieClearResult,
  BrowserCookieSummaryResult,
  BrowserHandoffEvent,
  BrowserImportSourceId,
  BrowserOwner,
  BrowserSourcesResult,
  BrowserTabInfo,
  ChromeCookieImportResult,
  ChromeProfilesResult,
} from "./browser/browser-protocol"
import type {
  NativeTerminalAppearance,
  NativeTerminalCreateOpts,
  NativeTerminalEvent,
  NativeTerminalKeyEvent,
} from "./ghostty/ghostty-manager"

export interface DesktopBrowserBridge {
  attach(opts: { panelKey: string; taskId?: string; url?: string; adoptTabId?: string }): Promise<BrowserTabInfo>
  setBounds(id: string, bounds: BrowserBounds): Promise<void>
  setVisible(id: string, visible: boolean): Promise<void>
  navigate(id: string, url: string): Promise<BrowserTabInfo>
  goBack(id: string): Promise<BrowserTabInfo>
  goForward(id: string): Promise<BrowserTabInfo>
  reload(id: string): Promise<BrowserTabInfo>
  closeByPanelKey(panelKey: string): Promise<boolean>
  handoff(id: string, owner?: BrowserOwner, reason?: string): Promise<BrowserHandoffEvent>
  capture(id: string, rect?: BrowserBounds): Promise<string>
  evaluate(id: string, source: string, focus?: boolean): Promise<unknown>
  focusRenderer(): Promise<void>
  setPresenceLook(look: unknown): Promise<void>
  listChromeProfiles(): Promise<ChromeProfilesResult>
  importChromeCookies(opts: {
    profileId: string
    domains: string | readonly string[]
    tabId?: string
  }): Promise<ChromeCookieImportResult>
  listBrowserSources(opts?: { includeCounts?: boolean }): Promise<BrowserSourcesResult>
  importBrowserCookies(opts: {
    sourceId: BrowserImportSourceId
    profileId: string
    domains?: string | readonly string[]
    tabId?: string
  }): Promise<ChromeCookieImportResult>
  getCookieSummary(): Promise<BrowserCookieSummaryResult>
  clearBrowserCookies(): Promise<BrowserCookieClearResult>
  checkFullDiskAccess(): Promise<boolean>
  openFullDiskAccessSettings(): Promise<boolean>
  onState(listener: (info: BrowserTabInfo) => void): () => void
  onHandoff(listener: (event: BrowserHandoffEvent) => void): () => void
  onFocus(listener: (info: BrowserTabInfo) => void): () => void
  onReveal(listener: (info: BrowserTabInfo) => void): () => void
  onAction(listener: (event: BrowserActionEvent) => void): () => void
  onClosed(listener: (payload: BrowserClosedEvent) => void): () => void
}

const browser: DesktopBrowserBridge = {
  attach: (opts) => ipcRenderer.invoke("rove-browser:attach", opts),
  setBounds: (id, bounds) => ipcRenderer.invoke("rove-browser:bounds", id, bounds),
  setVisible: (id, visible) => ipcRenderer.invoke("rove-browser:visible", id, visible),
  navigate: (id, url) => ipcRenderer.invoke("rove-browser:nav", { id, url }),
  goBack: (id) => ipcRenderer.invoke("rove-browser:nav", { id, go: "back" }),
  goForward: (id) => ipcRenderer.invoke("rove-browser:nav", { id, go: "forward" }),
  reload: (id) => ipcRenderer.invoke("rove-browser:nav", { id, go: "reload" }),
  closeByPanelKey: (panelKey) => ipcRenderer.invoke("rove-browser:close-panel", panelKey),
  handoff: (id, owner, reason) => ipcRenderer.invoke("rove-browser:handoff", { id, owner, reason }),
  capture: (id, rect) => ipcRenderer.invoke("rove-browser:capture", id, rect),
  evaluate: (id, source, focus) => ipcRenderer.invoke("rove-browser:evaluate", id, source, focus),
  focusRenderer: () => ipcRenderer.invoke("rove-browser:focus-renderer"),
  setPresenceLook: (look) => ipcRenderer.invoke("rove-browser:presence-look", look),
  listChromeProfiles: () => ipcRenderer.invoke("rove-browser:chrome-profiles"),
  importChromeCookies: (opts) => ipcRenderer.invoke("rove-browser:import-chrome-cookies", opts),
  listBrowserSources: (opts) => ipcRenderer.invoke("rove-browser:sources", opts),
  importBrowserCookies: (opts) => ipcRenderer.invoke("rove-browser:import-cookies", opts),
  getCookieSummary: () => ipcRenderer.invoke("rove-browser:cookie-summary"),
  clearBrowserCookies: () => ipcRenderer.invoke("rove-browser:clear-cookies"),
  checkFullDiskAccess: () => ipcRenderer.invoke("rove-browser:check-fda"),
  openFullDiskAccessSettings: () => ipcRenderer.invoke("rove-browser:open-fda-settings"),
  onState(listener) {
    const fn = (_e: Electron.IpcRendererEvent, info: BrowserTabInfo) => listener(info)
    ipcRenderer.on("rove-browser:state", fn)
    return () => ipcRenderer.removeListener("rove-browser:state", fn)
  },
  onHandoff(listener) {
    const fn = (_e: Electron.IpcRendererEvent, event: BrowserHandoffEvent) => listener(event)
    ipcRenderer.on("rove-browser:handoff", fn)
    return () => ipcRenderer.removeListener("rove-browser:handoff", fn)
  },
  onFocus(listener) {
    const fn = (_e: Electron.IpcRendererEvent, info: BrowserTabInfo) => listener(info)
    ipcRenderer.on("rove-browser:focus", fn)
    return () => ipcRenderer.removeListener("rove-browser:focus", fn)
  },
  onReveal(listener) {
    const fn = (_e: Electron.IpcRendererEvent, info: BrowserTabInfo) => listener(info)
    ipcRenderer.on("rove-browser:reveal", fn)
    return () => ipcRenderer.removeListener("rove-browser:reveal", fn)
  },
  onAction(listener) {
    const fn = (_e: Electron.IpcRendererEvent, event: BrowserActionEvent) => listener(event)
    ipcRenderer.on("rove-browser:action", fn)
    return () => ipcRenderer.removeListener("rove-browser:action", fn)
  },
  onClosed(listener) {
    const fn = (_e: Electron.IpcRendererEvent, payload: BrowserClosedEvent) => listener(payload)
    ipcRenderer.on("rove-browser:closed", fn)
    return () => ipcRenderer.removeListener("rove-browser:closed", fn)
  },
}

const menu = {
  setKeys: (keys: Record<string, string>) => ipcRenderer.send("rove-menu:keys", keys),
  onCommand(listener: (id: string) => void) {
    const fn = (_e: Electron.IpcRendererEvent, id: string) => listener(id)
    ipcRenderer.on("rove-menu:command", fn)
    return () => ipcRenderer.removeListener("rove-menu:command", fn)
  },
}

const folders = {
  pick: (start?: string): Promise<string | null> => ipcRenderer.invoke("rove-desktop:pick-folder", start),
  take: (): Promise<string | null> => ipcRenderer.invoke("rove-desktop:take-folder"),
  pathOf: (file: File): string => webUtils.getPathForFile(file),
  onOpen(listener: (path: string) => void) {
    const fn = (_e: Electron.IpcRendererEvent, path: string) => listener(path)
    ipcRenderer.on("rove-desktop:open-folder", fn)
    return () => ipcRenderer.removeListener("rove-desktop:open-folder", fn)
  },
}

const snapshot = {
  get: (): Promise<unknown> => ipcRenderer.invoke("rove-snapshot:get"),
  set: (patch: Record<string, unknown>): Promise<unknown> => ipcRenderer.invoke("rove-snapshot:set", patch),
  openPrivacy: (pane: "screen" | "accessibility"): Promise<void> =>
    ipcRenderer.invoke("rove-snapshot:open-privacy", pane),
  onCaptured(listener: (capture: unknown) => void) {
    const fn = (_e: Electron.IpcRendererEvent, capture: unknown) => listener(capture)
    ipcRenderer.on("rove-snapshot:captured", fn)
    return () => ipcRenderer.removeListener("rove-snapshot:captured", fn)
  },
  onFailed(listener: (reason: string) => void) {
    const fn = (_e: Electron.IpcRendererEvent, reason: string) => listener(reason)
    ipcRenderer.on("rove-snapshot:failed", fn)
    return () => ipcRenderer.removeListener("rove-snapshot:failed", fn)
  },
}

function readBoolArg(prefix: string): boolean | null {
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (!hit) return null
  return hit.slice(prefix.length) === "1"
}

const terminalAvailableArg = readBoolArg("--rove-term-available=")
const terminalForceArg = readBoolArg("--rove-term-force=")
const terminalAvailable = terminalAvailableArg ?? Boolean(ipcRenderer.sendSync("rove-term:available"))
const terminalForceEnabled = terminalForceArg ?? Boolean(ipcRenderer.sendSync("rove-term:force-enabled"))
const frameListeners = new Map<string, Set<() => void>>()
const canvasCache = new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null }>()

function findGhosttyCanvas(id: string): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } | null {
  const cached = canvasCache.get(id)
  if (cached?.canvas.isConnected) return cached
  canvasCache.delete(id)
  const el = document.querySelector<HTMLCanvasElement>(`canvas[data-ghostty-id="${CSS.escape(id)}"]`)
  if (!el) return null
  const entry = { canvas: el, ctx: el.getContext("2d", { alpha: false }) }
  canvasCache.set(id, entry)
  return entry
}

if (terminalAvailable && typeof sharedTexture?.setSharedTextureReceiver === "function") {
  sharedTexture.setSharedTextureReceiver(async (data, slot: string) => {
    const imported = data.importedSharedTexture
    let vf: VideoFrame | null = null
    try {
      vf = imported.getVideoFrame()
      const target = typeof slot === "string" ? findGhosttyCanvas(slot) : null
      if (target) {
        const { canvas, ctx } = target
        if (canvas.width !== vf.displayWidth || canvas.height !== vf.displayHeight) {
          canvas.width = vf.displayWidth
          canvas.height = vf.displayHeight
        }
        ctx?.drawImage(vf, 0, 0)
        const listeners = frameListeners.get(slot)
        if (listeners) {
          for (const fn of listeners) fn()
        }
      }
    } finally {
      vf?.close()
      imported.release()
    }
  })
}

const terminal = {
  available: terminalAvailable,
  forceEnabled: terminalForceEnabled,
  create: (opts: NativeTerminalCreateOpts): Promise<boolean> => ipcRenderer.invoke("rove-term:create", opts),
  resize: (id: string, width: number, height: number, scale: number): Promise<void> =>
    ipcRenderer.invoke("rove-term:resize", id, width, height, scale),
  setAppearance: (id: string, appearance: NativeTerminalAppearance): Promise<void> =>
    ipcRenderer.invoke("rove-term:appearance", id, appearance),
  setFocus: (id: string, focused: boolean): void => ipcRenderer.send("rove-term:focus", id, focused),
  setVisible: (id: string, visible: boolean): void => ipcRenderer.send("rove-term:visible", id, visible),
  sendKey: (id: string, ev: NativeTerminalKeyEvent): void => ipcRenderer.send("rove-term:key", id, ev),
  sendText: (id: string, text: string): void => ipcRenderer.send("rove-term:text", id, text),
  sendPreedit: (id: string, text: string | null): void => ipcRenderer.send("rove-term:preedit", id, text),
  sendPaste: (id: string, text: string): void => ipcRenderer.send("rove-term:paste", id, text),
  mousePos: (id: string, x: number, y: number, mods: number): void =>
    ipcRenderer.send("rove-term:mouse-pos", id, x, y, mods),
  mouseButton: (id: string, pressed: boolean, button: number, mods: number): void =>
    ipcRenderer.send("rove-term:mouse-button", id, pressed, button, mods),
  mouseScroll: (id: string, dx: number, dy: number, precision: boolean, momentum?: number): void =>
    ipcRenderer.send("rove-term:mouse-scroll", id, dx, dy, precision, momentum ?? 0),
  performAction: (id: string, name: string): Promise<boolean> => ipcRenderer.invoke("rove-term:action", id, name),
  input: (id: string, data: string): void => ipcRenderer.send("rove-term:input", id, data),
  reattach: (id: string): Promise<void> => ipcRenderer.invoke("rove-term:reattach", id),
  getSelection: (id: string): Promise<string> => ipcRenderer.invoke("rove-term:selection", id),
  getImePoint: (id: string): Promise<{ x: number; y: number; width: number; height: number }> =>
    ipcRenderer.invoke("rove-term:ime-point", id),
  destroy: (id: string): Promise<void> => {
    canvasCache.delete(id)
    frameListeners.delete(id)
    return ipcRenderer.invoke("rove-term:destroy", id)
  },
  onEvent(listener: (event: NativeTerminalEvent) => void) {
    const fn = (_e: Electron.IpcRendererEvent, event: NativeTerminalEvent) => listener(event)
    ipcRenderer.on("rove-term:event", fn)
    return () => ipcRenderer.removeListener("rove-term:event", fn)
  },
  onFrame(id: string, listener: () => void) {
    let set = frameListeners.get(id)
    if (!set) {
      set = new Set()
      frameListeners.set(id, set)
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
      if (set?.size === 0) frameListeners.delete(id)
    }
  },
  benchList: (): Promise<
    Array<{ id: string; stream: string; cols: number; rows: number; live: boolean; transport: string }>
  > => ipcRenderer.invoke("rove-term:bench-list"),
  benchViewport: (id: string): Promise<string> => ipcRenderer.invoke("rove-term:bench-viewport", id),
  benchResetMetrics: (): Promise<boolean> => ipcRenderer.invoke("rove-term:bench-reset-metrics"),
  benchMetrics: (): Promise<unknown> => ipcRenderer.invoke("rove-term:bench-metrics"),
}

addEventListener("DOMContentLoaded", () => {
  const page = document.documentElement
  const tell = () => ipcRenderer.send("rove-desktop:language", page.lang)
  tell()
  new MutationObserver(tell).observe(page, { attributeFilter: ["lang"] })
})

const LOCAL_ORIGIN_ARG = "--rove-local-origin="
const localOrigin = process.argv.find((arg) => arg.startsWith(LOCAL_ORIGIN_ARG))?.slice(LOCAL_ORIGIN_ARG.length)
const computers = {
  open: (url: string): Promise<boolean> => ipcRenderer.invoke("rove-computers:open", url),
  home: (): Promise<boolean> => ipcRenderer.invoke("rove-computers:home"),
}

contextBridge.exposeInMainWorld(
  "roveDesktop",
  localOrigin && location.origin !== localOrigin
    ? { menu, computers: { home: computers.home }, platform: process.platform }
    : {
        browser,
        menu,
        folders,
        terminal,
        computers: { open: computers.open },
        platform: process.platform,
        ...(process.platform === "darwin" ? { snapshot } : {}),
      },
)
