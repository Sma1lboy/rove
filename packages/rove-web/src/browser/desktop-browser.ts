import type { DesktopTerminalBridge } from "../terminal/desktop/desktop-terminal.ts"

export type DesktopBrowserOwner = "human" | "agent"

export interface DesktopBrowserBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface DesktopBrowserTabInfo {
  readonly id: string
  readonly panelKey?: string
  readonly taskId?: string
  readonly url: string
  readonly title: string
  readonly loading: boolean
  readonly canGoBack: boolean
  readonly canGoForward: boolean
  readonly visible: boolean
  readonly active: boolean
  readonly owner: DesktopBrowserOwner
  readonly handoffReason?: string
  readonly handoffAt?: number
}

export interface DesktopBrowserHandoffEvent {
  readonly id: string
  readonly panelKey?: string
  readonly taskId?: string
  readonly url: string
  readonly title: string
  readonly owner: DesktopBrowserOwner
  readonly previousOwner: DesktopBrowserOwner
  readonly reason?: string
  readonly at: number
}

export type DesktopBrowserImportSourceId =
  | "chrome"
  | "arc"
  | "brave"
  | "edge"
  | "safari"
  | "firefox"
  | "zen"
  | "chromium"
  | "vivaldi"
  | "opera"
  | "dia"
  | "helium"

export type DesktopBrowserEngineKind = "chromium" | "firefox" | "safari"

export type DesktopBrowserSourceStatus = "ready" | "needs_full_disk_access" | "app_bound_unsupported"

export interface DesktopBrowserProfile {
  readonly id: string
  readonly name: string
  readonly cookieCount?: number
}

export interface DesktopBrowserSource {
  readonly id: DesktopBrowserImportSourceId
  readonly name: string
  readonly engine: DesktopBrowserEngineKind
  readonly profiles: readonly DesktopBrowserProfile[]
  readonly status: DesktopBrowserSourceStatus
  readonly running: boolean
}

export interface DesktopChromeProfile {
  readonly id: string
  readonly name: string
}

export type DesktopChromeCookieErrorCode =
  | "UNSUPPORTED_PLATFORM"
  | "CHROME_NOT_FOUND"
  | "SOURCE_NOT_FOUND"
  | "PROFILE_NOT_FOUND"
  | "INVALID_DOMAIN"
  | "PERMISSION_DENIED"
  | "NEEDS_FULL_DISK_ACCESS"
  | "KEYCHAIN_DENIED"
  | "KEYCHAIN_NOT_FOUND"
  | "KEYCHAIN_ERROR"
  | "BROWSER_LOCKED"
  | "APP_BOUND_UNSUPPORTED"
  | "SQLITE_ERROR"
  | "READ_FAILED"
  | "IMPORT_FAILED"

export type DesktopBrowserSourcesResult =
  | { readonly ok: true; readonly sources: readonly DesktopBrowserSource[] }
  | { readonly ok: false; readonly code: DesktopChromeCookieErrorCode; readonly message: string }

export type DesktopChromeProfilesResult =
  | { readonly ok: true; readonly profiles: readonly DesktopChromeProfile[] }
  | { readonly ok: false; readonly code: DesktopChromeCookieErrorCode; readonly message: string }

export type DesktopChromeCookieImportResult =
  | {
      readonly ok: true
      readonly imported: number
      readonly skipped: number
      readonly domains: readonly string[]
      readonly totalDomains?: number
    }
  | { readonly ok: false; readonly code: DesktopChromeCookieErrorCode; readonly message: string }

export type DesktopBrowserCookieSummaryResult =
  | { readonly ok: true; readonly count: number; readonly totalDomains: number; readonly domains: readonly string[] }
  | { readonly ok: false; readonly message: string }

export type DesktopBrowserCookieClearResult =
  | { readonly ok: true; readonly cleared: number }
  | { readonly ok: false; readonly message: string }

export interface DesktopBrowserBridge {
  attach(opts: {
    panelKey: string
    taskId?: string
    url?: string
    adoptTabId?: string
  }): Promise<DesktopBrowserTabInfo>
  setBounds(id: string, bounds: DesktopBrowserBounds): Promise<void>
  setVisible(id: string, visible: boolean): Promise<void>
  navigate(id: string, url: string): Promise<DesktopBrowserTabInfo>
  goBack(id: string): Promise<DesktopBrowserTabInfo>
  goForward(id: string): Promise<DesktopBrowserTabInfo>
  reload(id: string): Promise<DesktopBrowserTabInfo>
  closeByPanelKey(panelKey: string): Promise<boolean>
  handoff(id: string, owner?: DesktopBrowserOwner, reason?: string): Promise<DesktopBrowserHandoffEvent>
  capture(id: string, rect?: DesktopBrowserBounds): Promise<string>
  evaluate(id: string, source: string, focus?: boolean): Promise<unknown>
  listChromeProfiles?(): Promise<DesktopChromeProfilesResult>
  importChromeCookies?(opts: {
    profileId: string
    domains: string | readonly string[]
    tabId?: string
  }): Promise<DesktopChromeCookieImportResult>
  listBrowserSources?(opts?: { includeCounts?: boolean }): Promise<DesktopBrowserSourcesResult>
  importBrowserCookies?(opts: {
    sourceId: DesktopBrowserImportSourceId
    profileId: string
    domains?: string | readonly string[]
    tabId?: string
  }): Promise<DesktopChromeCookieImportResult>
  getCookieSummary?(): Promise<DesktopBrowserCookieSummaryResult>
  clearBrowserCookies?(): Promise<DesktopBrowserCookieClearResult>
  checkFullDiskAccess?(): Promise<boolean>
  openFullDiskAccessSettings?(): Promise<boolean>
  onState(listener: (info: DesktopBrowserTabInfo) => void): () => void
  onHandoff(listener: (event: DesktopBrowserHandoffEvent) => void): () => void
  onFocus(listener: (info: DesktopBrowserTabInfo) => void): () => void
  onClosed(listener: (payload: { id: string; panelKey?: string }) => void): () => void
}

export type SnapshotModifier = "shift" | "control" | "option" | "command"

export interface SnapshotSettings {
  readonly enabled: boolean
  readonly modifier: SnapshotModifier
  readonly includeText: boolean
  readonly sound: boolean
}

export interface SnapshotState {
  readonly settings: SnapshotSettings
  readonly permissions: { readonly screen: string; readonly accessibility: boolean }
  readonly available: boolean
}

export interface SnapshotCapture {
  readonly app: string
  readonly png: Uint8Array
  readonly imageName: string
  readonly notes?: { readonly name: string; readonly markdown: string }
}

export interface DesktopSnapshotBridge {
  get(): Promise<SnapshotState>
  set(patch: Partial<SnapshotSettings>): Promise<SnapshotState>
  openPrivacy(pane: "screen" | "accessibility"): Promise<void>
  onCaptured(listener: (capture: SnapshotCapture) => void): () => void
  onFailed(listener: (reason: string) => void): () => void
}

declare global {
  interface Window {
    roveDesktop?: {
      readonly browser?: DesktopBrowserBridge
      readonly terminal?: DesktopTerminalBridge
      readonly menu?: {
        setKeys(keys: Record<string, string>): void
        onCommand(listener: (id: string) => void): () => void
      }
      readonly folders?: {
        pick(start?: string): Promise<string | null>
        take(): Promise<string | null>
        pathOf(file: File): string
        onOpen(listener: (path: string) => void): () => void
      }
      readonly computers?: {
        open?(url: string): Promise<boolean>
        home?(): Promise<boolean>
      }
      readonly snapshot?: DesktopSnapshotBridge
      readonly platform?: string
    }
  }
}

export function desktopBrowser(): DesktopBrowserBridge | null {
  return typeof window !== "undefined" ? (window.roveDesktop?.browser ?? null) : null
}

export const MAC_DESKTOP = typeof window !== "undefined" && window.roveDesktop?.platform === "darwin"

export const primaryModifier = (e: { readonly ctrlKey: boolean; readonly metaKey: boolean }): boolean =>
  MAC_DESKTOP ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey

export function hasDesktopBrowser(): boolean {
  return desktopBrowser() !== null
}

export function browserPanelKey(taskId: string, tabId: string): string {
  return `${taskId}:${tabId}`
}

const pendingAdoptions = new Map<string, string>()

export function queueAdoptedTab(panelKey: string, desktopTabId: string): void {
  pendingAdoptions.set(panelKey, desktopTabId)
}

export function takeAdoptedTab(panelKey: string): string | undefined {
  const id = pendingAdoptions.get(panelKey)
  if (id !== undefined) pendingAdoptions.delete(panelKey)
  return id
}

export function closeNativePanelTab(taskId: string, tabId: string): void {
  const bridge = desktopBrowser()
  if (!bridge) return
  void bridge.closeByPanelKey(browserPanelKey(taskId, tabId)).catch(() => {})
}

const OVERLAY_SELECTOR = '[role="dialog"], [role="menu"], [role="listbox"], dialog[open]'

const occlusionListeners = new Set<(occluded: boolean) => void>()
let occlusionObserver: MutationObserver | null = null
let occlusionFrame = 0
let lastOccluded = false

function flushOcclusion(): void {
  occlusionFrame = 0
  const next = Boolean(document.querySelector(OVERLAY_SELECTOR))
  if (next === lastOccluded) return
  lastOccluded = next
  for (const listener of occlusionListeners) listener(next)
}

function scheduleOcclusion(): void {
  if (occlusionFrame) return
  if (typeof requestAnimationFrame === "function") {
    occlusionFrame = requestAnimationFrame(flushOcclusion)
  } else {
    flushOcclusion()
  }
}

export function watchOverlayOcclusion(onChange: (occluded: boolean) => void): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {}
  if (occlusionListeners.size === 0) {
    lastOccluded = Boolean(document.querySelector(OVERLAY_SELECTOR))
    occlusionObserver = new MutationObserver(scheduleOcclusion)
    occlusionObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    })
  }
  occlusionListeners.add(onChange)
  onChange(lastOccluded)
  return () => {
    occlusionListeners.delete(onChange)
    if (occlusionListeners.size === 0) {
      if (occlusionFrame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(occlusionFrame)
      occlusionFrame = 0
      occlusionObserver?.disconnect()
      occlusionObserver = null
    }
  }
}
