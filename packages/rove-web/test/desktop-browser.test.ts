import { afterEach, describe, expect, test } from "bun:test"
import { defaultCookieDomain, formatCookieImportError } from "../src/browser-cookies-dialog.tsx"
import { canFrame } from "../src/browser-url.ts"
import { browserPanelKey, hasDesktopBrowser, queueAdoptedTab, takeAdoptedTab } from "../src/desktop-browser.ts"
import { locale } from "../src/i18n/index.ts"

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

    locale.set("zh")
    expect(formatCookieImportError("KEYCHAIN_DENIED", "")).toContain("钥匙串")
    expect(formatCookieImportError("CHROME_NOT_FOUND", "")).toContain("Chrome")
    expect(formatCookieImportError("UNSUPPORTED_PLATFORM", "")).toContain("macOS")
    expect(formatCookieImportError("PERMISSION_DENIED", "")).toContain("权限")
  })
})
