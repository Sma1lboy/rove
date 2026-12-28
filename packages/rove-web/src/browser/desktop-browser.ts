import { createStore } from "../store.ts"
import type { DesktopTerminalBridge } from "../terminal/desktop/desktop-terminal.ts"
import { dropTabPlaces } from "./tab-places.ts"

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
  readonly openerId?: string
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
  readonly openerId?: string
  readonly reason?: string
  readonly at: number
}

export interface DesktopBrowserActionEvent {
  readonly id: string
  readonly taskId?: string
  readonly action: string
  readonly detail?: string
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
  focusRenderer?(): Promise<void>
  setPresenceLook?(look: {
    readonly vars: Readonly<Record<string, string>>
    readonly labels: Readonly<Record<string, string>>
  }): Promise<void>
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
  onReveal?(listener: (info: DesktopBrowserTabInfo) => void): () => void
  onAction?(listener: (event: DesktopBrowserActionEvent) => void): () => void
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

export function focusDesktopRenderer(): void {
  const bridge = desktopBrowser()
  if (!bridge?.focusRenderer) return
  void bridge.focusRenderer().catch(() => {})
}

export function browserPanelKey(taskId: string, tabId: string): string {
  return `${taskId}:${tabId}`
}

export const nativeTabTitles = createStore<Readonly<Record<string, string>>>({})

export function setNativeTabTitle(panelKey: string, title: string): void {
  const trimmed = title.trim()
  const prev = nativeTabTitles.get()
  if (!trimmed) {
    if (!(panelKey in prev)) return
    const next = { ...prev }
    delete next[panelKey]
    nativeTabTitles.set(next)
    return
  }
  if (prev[panelKey] === trimmed) return
  nativeTabTitles.set({ ...prev, [panelKey]: trimmed })
}

export function clearNativeTabTitle(panelKey: string): void {
  const prev = nativeTabTitles.get()
  if (!(panelKey in prev)) return
  const next = { ...prev }
  delete next[panelKey]
  nativeTabTitles.set(next)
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
  const key = browserPanelKey(taskId, tabId)
  clearNativeTabTitle(key)
  dropTabPlaces(taskId, tabId)
  const bridge = desktopBrowser()
  if (!bridge) return
  void bridge.closeByPanelKey(key).catch(() => {})
}

export interface RectLike {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly width: number
  readonly height: number
}

export function rectsOverlap(a: RectLike, b: RectLike): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export const OVERLAY_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"][data-open="true"], dialog[open], [data-radix-popper-content-wrapper], [data-rove-popover], [data-popover], .prefix-guide, .rail-peek, body > .fixed.z-30'

export interface OverlayNodeLike {
  hasAttribute(name: string): boolean
  getAttribute(name: string): string | null
  getBoundingClientRect(): RectLike
}

export function isOverlayOccluding(
  stageRect: RectLike | null,
  root: { querySelectorAll(selector: string): Iterable<OverlayNodeLike> } = document,
): boolean {
  const nodes = root.querySelectorAll(OVERLAY_SELECTOR)
  for (const node of nodes) {
    if (typeof node?.getBoundingClientRect !== "function") continue
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true" || node.hasAttribute("inert")) {
      continue
    }
    if (!stageRect || stageRect.width <= 0 || stageRect.height <= 0) return true
    const rect = node.getBoundingClientRect()
    if (rectsOverlap(rect, stageRect)) return true
  }
  return false
}

interface OcclusionEntry {
  readonly getRect: () => RectLike | null
  readonly onChange: (occluded: boolean) => void
  last: boolean
}

const occlusionEntries = new Set<OcclusionEntry>()
let bodyObserver: MutationObserver | null = null
let appObserver: MutationObserver | null = null
let tipObserver: MutationObserver | null = null
let occlusionFrame = 0
let lastFlushAt = 0
const OCCLUSION_THROTTLE_MS = 32

function observeTip(): void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return
  const tip = document.getElementById("rove-tip")
  tipObserver?.disconnect()
  if (!tip) {
    tipObserver = null
    return
  }
  tipObserver = new MutationObserver(scheduleOcclusion)
  tipObserver.observe(tip, { attributes: true, attributeFilter: ["data-open", "hidden", "style"] })
}

function flushOcclusion(): void {
  occlusionFrame = 0
  lastFlushAt = typeof performance !== "undefined" ? performance.now() : Date.now()
  for (const entry of occlusionEntries) {
    const next = isOverlayOccluding(entry.getRect())
    if (next !== entry.last) {
      entry.last = next
      entry.onChange(next)
    }
  }
}

function scheduleOcclusion(): void {
  if (occlusionFrame) return
  if (typeof requestAnimationFrame === "function") {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now()
    const run = () => {
      occlusionFrame = requestAnimationFrame(flushOcclusion)
    }
    if (now - lastFlushAt >= OCCLUSION_THROTTLE_MS) run()
    else {
      occlusionFrame = window.setTimeout(() => {
        occlusionFrame = 0
        flushOcclusion()
      }, OCCLUSION_THROTTLE_MS)
    }
  } else {
    flushOcclusion()
  }
}

export function notifyOverlayChange(): void {
  if (occlusionEntries.size > 0) scheduleOcclusion()
}

export function watchOverlayOcclusion(
  getRect: () => RectLike | null,
  onChange: (occluded: boolean) => void,
): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {}
  if (occlusionEntries.size === 0) {
    bodyObserver = new MutationObserver(() => {
      observeTip()
      scheduleOcclusion()
    })
    bodyObserver.observe(document.body, { childList: true, subtree: false })
    const appEl = document.querySelector(".app")
    if (appEl) {
      appObserver = new MutationObserver(scheduleOcclusion)
      appObserver.observe(appEl, { childList: true, subtree: false, attributes: true, attributeFilter: ["class"] })
    }
    observeTip()
    window.addEventListener("resize", scheduleOcclusion)
  }
  const initial = isOverlayOccluding(getRect())
  const entry: OcclusionEntry = { getRect, onChange, last: initial }
  occlusionEntries.add(entry)
  onChange(initial)
  return () => {
    occlusionEntries.delete(entry)
    if (occlusionEntries.size === 0) {
      if (occlusionFrame) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(occlusionFrame)
        window.clearTimeout(occlusionFrame)
      }
      occlusionFrame = 0
      bodyObserver?.disconnect()
      bodyObserver = null
      appObserver?.disconnect()
      appObserver = null
      tipObserver?.disconnect()
      tipObserver = null
      window.removeEventListener("resize", scheduleOcclusion)
    }
  }
}

const RENDERER_FOCUS_TARGET =
  '[data-composer], textarea, input, .xterm, .term-host, [data-terminal], main[data-tp-region="workspace"]'

let focusWatchCount = 0
let removeFocusWatch: (() => void) | null = null

export function watchRendererFocus(bridge: DesktopBrowserBridge): () => void {
  if (typeof window === "undefined" || !bridge.focusRenderer) return () => {}
  if (focusWatchCount === 0) {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target
      if (!(target instanceof Element)) return
      if (target.closest("[data-native-browser]")) return
      if (target.closest(RENDERER_FOCUS_TARGET)) {
        void bridge.focusRenderer?.().catch(() => {})
      }
    }
    window.addEventListener("pointerdown", onPointerDown, true)
    removeFocusWatch = () => window.removeEventListener("pointerdown", onPointerDown, true)
  }
  focusWatchCount++
  return () => {
    focusWatchCount = Math.max(0, focusWatchCount - 1)
    if (focusWatchCount === 0) {
      removeFocusWatch?.()
      removeFocusWatch = null
    }
  }
}

export async function captureNative(id: string, name: string, rect?: DesktopBrowserBounds): Promise<File> {
  const base64 = await desktopBrowser()?.capture(id, rect)
  if (!base64) throw new Error("the page gave no picture")
  return new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type: "image/png" })
}
