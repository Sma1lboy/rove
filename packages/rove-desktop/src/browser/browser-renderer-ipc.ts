import { session, shell } from "electron"
import { createAuthorizedRendererIpc } from "../shell/renderer-ipc"
import { BROWSER_PARTITION, type BrowserManager } from "./browser-manager"
import type { BrowserBounds, BrowserImportSourceId, BrowserOwner } from "./browser-protocol"
import {
  checkSafariFullDiskAccess,
  clearSessionCookiesSafe,
  importBrowserCookiesSafe,
  importChromeCookiesSafe,
  listBrowserSourcesSafe,
  listChromeProfilesSafe,
  summarizeSessionCookiesSafe,
} from "./cookies/browser-cookies"
import { cleanLook } from "./presence/presence-look"

const FULL_DISK_ACCESS_SETTINGS_URL = "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"

export function registerBrowserRendererIpc(manager: BrowserManager, allowedOrigin: () => string | null): void {
  const { handle } = createAuthorizedRendererIpc(allowedOrigin, "unauthorized browser IPC sender")
  handle("rove-browser:attach", (opts: { panelKey: string; taskId?: string; url?: string; adoptTabId?: string }) =>
    manager.attachPanelTab(opts),
  )
  handle("rove-browser:bounds", (id: string, bounds: BrowserBounds) => manager.setBounds(id, bounds))
  handle("rove-browser:visible", (id: string, visible: boolean) => manager.setVisible(id, visible))
  handle("rove-browser:nav", (opts: { id: string; url?: string; go?: "back" | "forward" | "reload" }) =>
    manager.navigate({ ...opts, waitUntil: "none", origin: "renderer" }),
  )
  handle("rove-browser:close-panel", (panelKey: string) => manager.closeByPanelKey(panelKey))
  handle("rove-browser:handoff", (opts: { id: string; owner?: BrowserOwner; reason?: string }) =>
    manager.handoffTab(opts),
  )
  handle("rove-browser:capture", (id: string, rect?: BrowserBounds) => manager.capturePngBase64(id, rect))
  handle("rove-browser:evaluate", (id: string, source: string, focus?: boolean) =>
    manager.evaluateInTab(id, source, focus),
  )
  handle("rove-browser:focus-renderer", () => manager.focusRenderer())
  handle("rove-browser:presence-look", (look: unknown) => manager.presence.setLook(cleanLook(look)))
  handle("rove-browser:chrome-profiles", () => listChromeProfilesSafe())
  handle(
    "rove-browser:import-chrome-cookies",
    async (opts: { profileId: string; domains: string | readonly string[]; tabId?: string }) => {
      const ses = session.fromPartition(BROWSER_PARTITION)
      const result = await importChromeCookiesSafe({
        profileId: opts.profileId,
        domains: opts.domains,
        cookieStore: ses.cookies,
      })
      if (result.ok && result.imported > 0 && opts.tabId) {
        try {
          await manager.navigate({ id: opts.tabId, go: "reload", waitUntil: "none" })
        } catch {}
      }
      return result
    },
  )
  handle("rove-browser:sources", (opts?: { includeCounts?: boolean }) =>
    listBrowserSourcesSafe({ includeCounts: opts?.includeCounts ?? true }),
  )
  handle(
    "rove-browser:import-cookies",
    async (opts: {
      sourceId: BrowserImportSourceId
      profileId: string
      domains?: string | readonly string[]
      tabId?: string
    }) => {
      const ses = session.fromPartition(BROWSER_PARTITION)
      const result = await importBrowserCookiesSafe({
        sourceId: opts.sourceId,
        profileId: opts.profileId,
        ...(opts.domains !== undefined ? { domains: opts.domains } : {}),
        cookieStore: ses.cookies,
      })
      if (result.ok && result.imported > 0 && opts.tabId) {
        try {
          await manager.navigate({ id: opts.tabId, go: "reload", waitUntil: "none" })
        } catch {}
      }
      return result
    },
  )
  handle("rove-browser:cookie-summary", () => {
    const ses = session.fromPartition(BROWSER_PARTITION)
    return summarizeSessionCookiesSafe(ses.cookies)
  })
  handle("rove-browser:clear-cookies", () => {
    const ses = session.fromPartition(BROWSER_PARTITION)
    return clearSessionCookiesSafe(ses)
  })
  handle("rove-browser:check-fda", () => checkSafariFullDiskAccess())
  handle("rove-browser:open-fda-settings", async () => {
    if (process.platform !== "darwin") return false
    try {
      await shell.openExternal(FULL_DISK_ACCESS_SETTINGS_URL)
      return true
    } catch {
      return false
    }
  })
}
