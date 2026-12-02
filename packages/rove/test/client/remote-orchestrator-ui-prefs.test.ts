import { decodeUiPrefsPayload } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { describe, expect, it } from "vitest"

describe("decodeUiPrefsPayload — backward-compat defaults", () => {
  it("keeps a payload whose theme is null — state.json names no selection", () => {
    const decoded = decodeUiPrefsPayload({ theme: null, locale: "zh", sortMode: "recent" })
    expect(decoded).not.toBeNull()
    expect(decoded?.theme).toBeNull()
    expect(decoded?.locale).toBe("zh")
    expect(decoded?.sortMode).toBe("recent")
  })

  it("an older daemon's theme-only payload resolves every newer field to its absent-sentinel", () => {
    expect(decodeUiPrefsPayload({ theme: "claude" })).toEqual({
      theme: "claude",
      themeLight: null,
      themeDark: null,
      transparentBackground: true,
      focusAccent: null,
      locale: "",
      sortMode: "default",
      keysCollapsed: false,
      projectFilter: null,
    })
    expect("themeMode" in (decodeUiPrefsPayload({ theme: "claude" }) ?? {})).toBe(false)
    expect(decodeUiPrefsPayload({ theme: "claude", themeMode: null })?.themeMode).toBeNull()
    expect(decodeUiPrefsPayload({ theme: "claude", themeMode: "auto" })?.themeMode).toBe("auto")
  })

  it("carries real values through and normalizes odd ones", () => {
    expect(
      decodeUiPrefsPayload({ theme: "tokyonight", locale: "zh-CN", sortMode: "recent", keysCollapsed: true }),
    ).toEqual({
      theme: "tokyonight",
      themeLight: null,
      themeDark: null,
      transparentBackground: true,
      focusAccent: null,
      locale: "zh-CN",
      sortMode: "recent",
      keysCollapsed: true,
      projectFilter: null,
    })
    const d = decodeUiPrefsPayload({ theme: "x", projectFilter: "", sortMode: "weird", focusAccent: "#abc" })
    expect(d?.projectFilter).toBeNull()
    expect(d?.sortMode).toBe("default")
    expect(d?.focusAccent).toBe("#abc")
    expect(decodeUiPrefsPayload({ theme: "x", transparentBackground: false })?.transparentBackground).toBe(false)
  })
})
