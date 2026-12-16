import { afterEach, describe, expect, test } from "bun:test"
import { defaultCookieDomain, formatCookieImportError } from "../src/browser/browser-cookies-dialog.tsx"
import { formatCookieDomainsPreview, resolveInitialSelection } from "../src/browser/browser-import-wizard.tsx"
import { canFrame } from "../src/browser/browser-url.ts"
import {
  type DesktopBrowserSource,
  browserPanelKey,
  hasDesktopBrowser,
  queueAdoptedTab,
  takeAdoptedTab,
} from "../src/browser/desktop-browser.ts"
import { locale } from "../src/i18n/index.ts"
import { visibleSectionGroups } from "../src/settings/settings-sections.ts"

const local = { origin: "http://127.0.0.1:7961", hostname: "127.0.0.1" }
const remote = { origin: "https://rove.example.com", hostname: "rove.example.com" }

afterEach(() => {
  ;(globalThis as { window?: unknown }).window = undefined
  locale.set("en")
})

describe("native desktop browser rules", () => {
  test("native mode allows https, plain external http, and localhost while still refusing Rove itself", () => {
    expect(canFrame("https://github.com/Sma1lboy/rove", local, true, true)).toBe("yes")
    expect(canFrame("http://example.com/", local, true, true)).toBe("yes")
    expect(canFrame("http://localhost:5173/", remote, false, true)).toBe("yes")
    expect(canFrame("http://127.0.0.1:7961/#token=x", local, true, true)).toBe("self")
  })

  test("iframe fallback mode keeps existing restrictions when native is false", () => {
    expect(canFrame("http://example.com/", local, true, false)).toBe("unreachable")
    expect(canFrame("http://localhost:5173/", remote, false, false)).toBe("remote")
  })

  test("hasDesktopBrowser detects window.roveDesktop.browser and falls back cleanly without it", () => {
    expect(hasDesktopBrowser()).toBe(false)
    ;(globalThis as { window?: unknown }).window = {}
    expect(hasDesktopBrowser()).toBe(false)
    ;(globalThis as { window?: unknown }).window = { roveDesktop: { browser: {} } }
    expect(hasDesktopBrowser()).toBe(true)
  })

  test("pending tab adoption consumes once per panelKey", () => {
    const key = browserPanelKey("task-1", "t2")
    queueAdoptedTab(key, "b-7")
    expect(takeAdoptedTab(key)).toBe("b-7")
    expect(takeAdoptedTab(key)).toBeUndefined()
  })

  test("defaultCookieDomain extracts hostnames only for http and https URLs", () => {
    expect(defaultCookieDomain("https://github.com/Sma1lboy/rove")).toBe("github.com")
    expect(defaultCookieDomain("http://localhost:3000/admin")).toBe("localhost")
    expect(defaultCookieDomain("file:///tmp/a.html")).toBe("")
    expect(defaultCookieDomain("")).toBe("")
  })

  test("formatCookieImportError maps error codes to localized messages in en and zh", () => {
    locale.set("en")
    expect(formatCookieImportError("KEYCHAIN_DENIED", "")).toContain("Keychain")
    expect(formatCookieImportError("CHROME_NOT_FOUND", "")).toContain("Chrome")
    expect(formatCookieImportError("UNSUPPORTED_PLATFORM", "")).toContain("macOS")
    expect(formatCookieImportError("PERMISSION_DENIED", "")).toContain("Permission denied")
    expect(formatCookieImportError("NEEDS_FULL_DISK_ACCESS", "")).toContain("Full Disk Access")
    expect(formatCookieImportError("BROWSER_LOCKED", "")).toContain("locked")
    expect(formatCookieImportError("APP_BOUND_UNSUPPORTED", "")).toContain("App-Bound")

    locale.set("zh")
    expect(formatCookieImportError("KEYCHAIN_DENIED", "")).toContain("钥匙串")
    expect(formatCookieImportError("CHROME_NOT_FOUND", "")).toContain("Chrome")
    expect(formatCookieImportError("UNSUPPORTED_PLATFORM", "")).toContain("macOS")
    expect(formatCookieImportError("PERMISSION_DENIED", "")).toContain("权限")
    expect(formatCookieImportError("NEEDS_FULL_DISK_ACCESS", "")).toContain("完全磁盘访问权限")
    expect(formatCookieImportError("BROWSER_LOCKED", "")).toContain("占用")
    expect(formatCookieImportError("APP_BOUND_UNSUPPORTED", "")).toContain("应用绑定加密")
  })

  test("resolves default and preferred multi-browser selections and formats domain previews", () => {
    const sources: DesktopBrowserSource[] = [
      {
        id: "safari",
        name: "Safari",
        engine: "safari",
        profiles: [{ id: ".", name: "Safari" }],
        status: "needs_full_disk_access",
        running: false,
      },
      {
        id: "arc",
        name: "Arc",
        engine: "chromium",
        profiles: [
          { id: "Default", name: "Work" },
          { id: "Profile 1", name: "Personal" },
        ],
        status: "ready",
        running: true,
      },
      {
        id: "firefox",
        name: "Firefox",
        engine: "firefox",
        profiles: [{ id: "Profiles/main", name: "Main" }],
        status: "ready",
        running: false,
      },
    ]
    expect(resolveInitialSelection(sources)).toEqual({
      selectedIds: ["arc"],
      profileBySource: { safari: ".", arc: "Default", firefox: "Profiles/main" },
    })
    expect(
      resolveInitialSelection(sources, [
        { sourceId: "safari" },
        { sourceId: "arc", profileId: "Profile 1" },
        { sourceId: "firefox" },
      ]),
    ).toEqual({
      selectedIds: ["arc", "firefox"],
      profileBySource: { safari: ".", arc: "Profile 1", firefox: "Profiles/main" },
    })

    locale.set("en")
    expect(formatCookieDomainsPreview(["github.com", "vercel.com"])).toBe("Including github.com, vercel.com")
    expect(formatCookieDomainsPreview(["a.com", "b.com", "c.com", "d.com", "e.com"], 7)).toBe(
      "Including a.com, b.com, c.com, d.com and 3 more",
    )
  })

  test("shows Settings → Browser only when Rove Desktop browser bridge is present", () => {
    const webSections = visibleSectionGroups(false).flatMap((g) => g.sections)
    const desktopSections = visibleSectionGroups(true).flatMap((g) => g.sections)
    expect(webSections).not.toContain("browser")
    expect(desktopSections).toContain("browser")
  })
})
