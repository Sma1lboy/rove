import type { WebContents } from "electron"
import { type BrowserBounds, type ScreenshotResult, validateBrowserUrl } from "../browser-protocol"
import { writeScreenshotPng } from "./action-helpers"

const MAX_WAIT_TIMEOUT_MS = 30_000
const DEFAULT_NAV_TIMEOUT_MS = 15_000

export interface CaptureableTab {
  readonly id: string
  readonly webContents: WebContents
}

export async function navigateContents(
  wc: WebContents,
  url: string,
  opts: {
    readonly bridgeOrigin: string | null
    readonly waitUntil?: "load" | "domcontentloaded" | "none"
    readonly timeoutMs?: number
  },
): Promise<void> {
  const valid = validateBrowserUrl(url, opts.bridgeOrigin)
  const waitUntil = opts.waitUntil ?? "load"
  if (waitUntil === "none") {
    void wc.loadURL(valid.href).catch(() => {})
    return
  }
  const timeoutMs = Math.min(MAX_WAIT_TIMEOUT_MS, Math.max(500, opts.timeoutMs ?? DEFAULT_NAV_TIMEOUT_MS))
  const domReady = waitUntil === "domcontentloaded"
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const done = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (domReady) wc.removeListener("dom-ready", onLoad)
      else wc.removeListener("did-finish-load", onLoad)
      wc.removeListener("did-fail-load", onFail)
      wc.removeListener("destroyed", onDestroyed)
      fn()
    }
    const onLoad = () => done(resolve)
    const onDestroyed = () => done(() => reject(new Error("tab is closed")))
    const onFail = (_e: Electron.Event, code: number, desc: string, _url: string, isMainFrame: boolean) => {
      if (!isMainFrame || code === -3) return
      done(() => reject(new Error(`navigation failed (${code}): ${desc}`)))
    }
    const timer = setTimeout(
      () => done(() => reject(new Error(`navigation timed out after ${timeoutMs}ms`))),
      timeoutMs,
    )
    if (domReady) wc.once("dom-ready", onLoad)
    else wc.once("did-finish-load", onLoad)
    wc.on("did-fail-load", onFail)
    wc.once("destroyed", onDestroyed)
    wc.loadURL(valid.href).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err)
      if (/ERR_ABORTED|-3/.test(msg)) return
      done(() => reject(err instanceof Error ? err : new Error(msg)))
    })
  })
}

export async function screenshotTab(
  tab: CaptureableTab,
  opts: {
    readonly rect?: BrowserBounds
    readonly out?: string
    readonly capturePngBase64?: (id: string, rect?: BrowserBounds) => Promise<string>
  } = {},
): Promise<ScreenshotResult> {
  const wc = tab.webContents
  const png = opts.capturePngBase64
    ? Buffer.from(await opts.capturePngBase64(tab.id, opts.rect), "base64")
    : (await wc.capturePage(opts.rect)).toPNG()
  const saved = writeScreenshotPng(png, tab.id, opts.out)
  const destroyed = wc.isDestroyed()
  return { id: tab.id, url: destroyed ? "" : wc.getURL(), title: destroyed ? "" : wc.getTitle(), ...saved }
}
