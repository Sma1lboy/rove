import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

vi.mock("../../src/tui/context/theme-core", () => ({
  FOCUS_ACCENT_SLOTS: ["primary", "success", "info"] as const,
  THEME_MODE_PREFERENCES: ["dark", "light", "auto"] as const,
  DEFAULT_THEME_MODE: "dark",
  hasBundledTheme: (name: string) => ["claude", "tokyonight"].includes(name),
}))

const { defaultTransparentBackground, readPersistedUiPrefs } = await import(
  "@sma1lboy/rove-core/lib/node/persisted-ui-prefs.ts"
)

const UNSET_TRANSPARENT = defaultTransparentBackground()

let home: string
let prevHome: string | undefined

function writeState(content: string): void {
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "state.json"), content)
}

beforeEach(() => {
  prevHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-uiprefs-"))
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  rmSync(home, { recursive: true, force: true })
})

describe("readPersistedUiPrefs", () => {
  test("reads valid persisted prefs", () => {
    writeState(
      JSON.stringify({
        activeTheme: "tokyonight",
        themeMode: "auto",
        transparentBackground: true,
        focusAccent: "success",
        locale: "en",
      }),
    )
    expect(readPersistedUiPrefs("claude")).toEqual({
      themeLight: "tokyonight",
      themeDark: "tokyonight",
      themeMode: "auto",
      transparent: true,
      focusAccent: "success",
      locale: "en",
    })
  })

  test("a stale/unknown theme name falls back to the caller's fallback", () => {
    writeState(JSON.stringify({ activeTheme: "deleted-user-theme" }))
    expect(readPersistedUiPrefs("claude").themeDark).toBe("claude")
  })

  test("a caller-supplied registry check keeps a user-installed theme", () => {
    writeState(JSON.stringify({ activeTheme: "gruvbox" }))
    expect(readPersistedUiPrefs("claude").themeDark).toBe("claude")
    const knows = (name: string) => ["claude", "tokyonight", "gruvbox"].includes(name)
    expect(readPersistedUiPrefs("claude", knows).themeDark).toBe("gruvbox")
  })

  test("each field validates independently — garbage in one doesn't poison the others", () => {
    writeState(
      JSON.stringify({
        activeTheme: "claude",
        themeMode: "sepia",
        transparentBackground: "yes",
        focusAccent: "not-a-slot",
        locale: "xx-nope",
      }),
    )
    const prefs = readPersistedUiPrefs("claude")
    expect(prefs.themeDark).toBe("claude")
    expect(prefs.themeMode).toBe("dark")
    expect(prefs.transparent).toBe(UNSET_TRANSPARENT)
    expect(prefs.focusAccent).toBeNull()
    expect(prefs.locale).toBe("en")
  })

  test("missing or corrupt state.json yields full defaults, never throws", () => {
    expect(readPersistedUiPrefs("claude")).toEqual({
      themeLight: "claude",
      themeDark: "claude",
      themeMode: "dark",
      transparent: UNSET_TRANSPARENT,
      focusAccent: null,
      locale: "en",
    })
    writeState(JSON.stringify({ transparentBackground: false }))
    expect(readPersistedUiPrefs("claude").transparent).toBe(false)
    writeState(JSON.stringify({ transparentBackground: true }))
    expect(readPersistedUiPrefs("claude").transparent).toBe(true)
    writeState("{corrupt")
    expect(readPersistedUiPrefs("claude").themeDark).toBe("claude")
    expect(readPersistedUiPrefs("claude").transparent).toBe(UNSET_TRANSPARENT)
  })
})

describe("defaultTransparentBackground", () => {
  test("opaque on Windows, transparent everywhere else", () => {
    expect(defaultTransparentBackground("win32")).toBe(false)
    expect(defaultTransparentBackground("darwin")).toBe(true)
    expect(defaultTransparentBackground("linux")).toBe(true)
  })
})
