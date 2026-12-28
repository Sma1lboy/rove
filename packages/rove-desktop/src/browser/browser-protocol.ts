import { createHash } from "node:crypto"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"

export type BrowserOwner = "human" | "agent"

export interface BrowserBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface BrowserTabInfo {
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
  readonly owner: BrowserOwner
  readonly handoffReason?: string
  readonly handoffAt?: number
}

export interface BrowserHandoffEvent {
  readonly id: string
  readonly panelKey?: string
  readonly taskId?: string
  readonly url: string
  readonly title: string
  readonly owner: BrowserOwner
  readonly previousOwner: BrowserOwner
  readonly openerId?: string
  readonly reason?: string
  readonly at: number
}

export type BrowserActionKind =
  | "nav"
  | "click"
  | "fill"
  | "type"
  | "press"
  | "select"
  | "check"
  | "upload"
  | "hover"
  | "focus"
  | "scroll"
  | "eval"
  | "snap"
  | "screenshot"

export interface BrowserActionEvent {
  readonly id: string
  readonly panelKey?: string
  readonly taskId?: string
  readonly action: BrowserActionKind
  readonly detail: string
  readonly at: number
}

export interface BrowserClosedEvent {
  readonly id: string
  readonly panelKey?: string
  readonly taskId?: string
}

export interface ScreenshotResult {
  readonly id: string
  readonly url: string
  readonly title: string
  readonly path: string
  readonly width: number
  readonly height: number
}

export interface SnapshotNode {
  readonly ref: string
  readonly role: string
  readonly name: string
  readonly depth: number
  readonly interactive: boolean
  readonly value?: string
  readonly checked?: boolean | "mixed"
  readonly disabled?: boolean
  readonly expanded?: boolean
  readonly selected?: boolean
  readonly focused?: boolean
  readonly required?: boolean
  readonly level?: number
}

export interface SnapshotResult {
  readonly id: string
  readonly url: string
  readonly title: string
  readonly interactive: boolean
  readonly root?: string
  readonly count: number
  readonly totalNodes: number
  readonly truncated: boolean
  readonly text: string
  readonly nodes: readonly SnapshotNode[]
}

export type BatchStep =
  | {
      readonly action: "nav"
      readonly url: string
      readonly waitUntil?: "load" | "domcontentloaded" | "none"
      readonly optional?: boolean
    }
  | { readonly action: "click"; readonly ref?: string; readonly selector?: string; readonly optional?: boolean }
  | {
      readonly action: "fill"
      readonly ref?: string
      readonly selector?: string
      readonly value: string
      readonly optional?: boolean
    }
  | {
      readonly action: "type"
      readonly ref?: string
      readonly selector?: string
      readonly text: string
      readonly optional?: boolean
    }
  | {
      readonly action: "press"
      readonly key: string
      readonly ref?: string
      readonly selector?: string
      readonly optional?: boolean
    }
  | {
      readonly action: "select"
      readonly ref?: string
      readonly selector?: string
      readonly value: string
      readonly optional?: boolean
    }
  | {
      readonly action: "check"
      readonly ref?: string
      readonly selector?: string
      readonly checked?: boolean
      readonly optional?: boolean
    }
  | {
      readonly action: "upload"
      readonly ref?: string
      readonly selector?: string
      readonly files: readonly string[]
      readonly optional?: boolean
    }
  | { readonly action: "hover"; readonly ref?: string; readonly selector?: string; readonly optional?: boolean }
  | { readonly action: "focus"; readonly ref?: string; readonly selector?: string; readonly optional?: boolean }
  | {
      readonly action: "scroll"
      readonly ref?: string
      readonly selector?: string
      readonly x?: number
      readonly y?: number
      readonly optional?: boolean
    }
  | {
      readonly action: "wait"
      readonly ms?: number
      readonly selector?: string
      readonly text?: string
      readonly timeout?: number
      readonly optional?: boolean
    }
  | { readonly action: "eval"; readonly expr: string; readonly optional?: boolean }
  | {
      readonly action: "snap"
      readonly interactive?: boolean
      readonly root?: string
      readonly maxNodes?: number
      readonly optional?: boolean
    }
  | {
      readonly action: "screenshot"
      readonly rect?: BrowserBounds
      readonly out?: string
      readonly optional?: boolean
    }

export interface BatchStepResult {
  readonly index: number
  readonly action: BatchStep["action"]
  readonly ok: boolean
  readonly value?: unknown
  readonly error?: string
}

export interface BatchResult {
  readonly id: string
  readonly url: string
  readonly title: string
  readonly ok: boolean
  readonly completed: number
  readonly total: number
  readonly results: readonly BatchStepResult[]
  readonly opened?: readonly BrowserTabInfo[]
}

export interface FetchResult {
  readonly id: string
  readonly url: string
  readonly status: number
  readonly statusText: string
  readonly ok: boolean
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
  readonly json?: unknown
  readonly truncated?: boolean
}

export type BrowserImportSourceId =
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

export type BrowserEngineKind = "chromium" | "firefox" | "safari"

export type BrowserImportSourceStatus = "ready" | "needs_full_disk_access" | "app_bound_unsupported"

export interface BrowserProfileInfo {
  readonly id: string
  readonly name: string
  readonly cookieCount?: number
}

export interface BrowserImportSourceInfo {
  readonly id: BrowserImportSourceId
  readonly name: string
  readonly engine: BrowserEngineKind
  readonly profiles: readonly BrowserProfileInfo[]
  readonly status: BrowserImportSourceStatus
  readonly running: boolean
}

export interface ChromeProfileInfo {
  readonly id: string
  readonly name: string
}

export type ChromeCookieErrorCode =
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

export type BrowserSourcesResult =
  | { readonly ok: true; readonly sources: readonly BrowserImportSourceInfo[] }
  | { readonly ok: false; readonly code: ChromeCookieErrorCode; readonly message: string }

export type ChromeProfilesResult =
  | { readonly ok: true; readonly profiles: readonly ChromeProfileInfo[] }
  | { readonly ok: false; readonly code: ChromeCookieErrorCode; readonly message: string }

export type ChromeCookieImportResult =
  | {
      readonly ok: true
      readonly imported: number
      readonly skipped: number
      readonly domains: readonly string[]
      readonly totalDomains?: number
    }
  | { readonly ok: false; readonly code: ChromeCookieErrorCode; readonly message: string }

export interface BrowserCookieSummary {
  readonly count: number
  readonly totalDomains: number
  readonly domains: readonly string[]
}

export type BrowserCookieSummaryResult =
  | ({ readonly ok: true } & BrowserCookieSummary)
  | { readonly ok: false; readonly message: string }

export type BrowserCookieClearResult =
  | { readonly ok: true; readonly cleared: number }
  | { readonly ok: false; readonly message: string }

export interface IpcRequest {
  readonly id: string
  readonly method: string
  readonly params?: Record<string, unknown>
}

export type IpcResponse =
  | { readonly id: string; readonly ok: true; readonly result: unknown }
  | { readonly id: string; readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

export function desktopBrowserSocketPath(homeDir?: string, platform: NodeJS.Platform = process.platform): string {
  const override = process.env.ROVE_DESKTOP_BROWSER_SOCKET_PATH?.trim()
  if (override) return override
  const base = homeDir ?? process.env.ROVE_HOME_DIR?.trim() ?? homedir()
  const tag = createHash("sha1").update(base).digest("hex").slice(0, 8)
  if (platform === "win32") return `\\\\.\\pipe\\rove-${tag}-desktop-browser`
  const natural = join(base, ".rove", "desktop-browser.sock")
  if (Buffer.byteLength(natural, "utf8") <= 100) return natural
  return join(tmpdir(), `rove-${tag}-desktop-browser.sock`)
}

export function validateBrowserUrl(raw: string, bridgeOrigin: string | null): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`invalid URL: ${raw}`)
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`unsupported URL scheme "${url.protocol}": only http and https are allowed`)
  }
  if (bridgeOrigin && url.origin === bridgeOrigin) {
    throw new Error("cannot open Rove's own bridge origin inside the embedded browser")
  }
  return url
}

export function isSafeExternalUrl(raw: string): boolean {
  try {
    const { protocol } = new URL(raw)
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:"
  } catch {
    return false
  }
}

export function clampBounds(bounds: BrowserBounds): BrowserBounds {
  return {
    x: Math.max(0, Math.round(bounds.x)),
    y: Math.max(0, Math.round(bounds.y)),
    width: Math.max(0, Math.round(bounds.width)),
    height: Math.max(0, Math.round(bounds.height)),
  }
}

export function scaleBounds(bounds: BrowserBounds, factor: number): BrowserBounds {
  const scale = Number.isFinite(factor) && factor > 0 ? factor : 1
  return clampBounds({
    x: bounds.x * scale,
    y: bounds.y * scale,
    width: bounds.width * scale,
    height: bounds.height * scale,
  })
}

export function sameBounds(a: BrowserBounds | undefined, b: BrowserBounds): boolean {
  return Boolean(a && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
}
