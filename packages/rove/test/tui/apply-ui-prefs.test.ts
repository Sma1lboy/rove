import { describe, expect, test } from "vitest"
import {
  DEFAULT_FOCUS_ACCENT_SLOT,
  DEFAULT_UI_PREFS_THEME_MODE,
  type UiPrefsTarget,
  applyUiPrefs,
} from "../../src/tui/lib/apply-ui-prefs.ts"

interface FakeState {
  dark: string
  light: string
  registry: Set<string>
  diskThemes: string[]
  mode: string
  transparent: boolean
  accent: string
}

function makeTarget(initial?: Partial<FakeState & { theme: string }>) {
  const fallback = initial?.theme ?? "claude"
  const state: FakeState = {
    dark: initial?.dark ?? fallback,
    light: initial?.light ?? fallback,
    registry: initial?.registry ?? new Set(["claude", "nord"]),
    diskThemes: initial?.diskThemes ?? [],
    mode: initial?.mode ?? "dark",
    transparent: initial?.transparent ?? false,
    accent: initial?.accent ?? "primary",
  }
  const calls: string[] = []
  const target: UiPrefsTarget = {
    selectedTheme: (mode) => state[mode],
    hasTheme: (name) => state.registry.has(name),
    setTheme: (mode, name) => {
      calls.push(`setTheme:${mode}:${name}`)
      if (!state.registry.has(name)) return false
      state[mode] = name
      return true
    },
    reloadUserThemes: () => {
      calls.push("reloadUserThemes")
      for (const name of state.diskThemes) state.registry.add(name)
    },
    themeMode: () => state.mode,
    setThemeMode: (mode) => {
      calls.push(`setThemeMode:${mode}`)
      state.mode = mode
    },
    transparentBackground: () => state.transparent,
    setTransparentBackground: (v) => {
      calls.push(`setTransparentBackground:${v}`)
      state.transparent = v
    },
    focusAccent: () => state.accent,
    setFocusAccent: (slot) => {
      calls.push(`setFocusAccent:${slot}`)
      state.accent = slot
    },
  }
  return { state, calls, target }
}

describe("applyUiPrefs", () => {
  test("identical payload is a strict no-op (the echo-loop guard)", () => {
    const { calls, target } = makeTarget({ theme: "nord", transparent: true, accent: "info" })
    applyUiPrefs(target, { theme: "nord", transparentBackground: true, focusAccent: "info" })
    expect(calls).toEqual([])
  })

  test("applies all three prefs when they differ", () => {
    const { state, calls, target } = makeTarget()
    applyUiPrefs(target, { theme: "nord", transparentBackground: true, focusAccent: "success" })
    expect(calls).toEqual([
      "setTheme:dark:nord",
      "setTheme:light:nord",
      "setTransparentBackground:true",
      "setFocusAccent:success",
    ])
    expect(state).toMatchObject({ dark: "nord", light: "nord", transparent: true, accent: "success" })
  })

  test("per-mode themeDark and themeLight apply independently", () => {
    const { state, calls, target } = makeTarget()
    applyUiPrefs(target, { themeDark: "nord", themeLight: "claude" })
    expect(calls).toEqual(["setTheme:dark:nord"])
    expect(state).toMatchObject({ dark: "nord", light: "claude" })
  })

  test("unknown theme triggers ONE user-theme reload, then switches when it resolves", () => {
    const { state, calls, target } = makeTarget({ diskThemes: ["osaka-jade"] })
    applyUiPrefs(target, { theme: "osaka-jade" })
    expect(calls).toEqual(["reloadUserThemes", "setTheme:dark:osaka-jade", "setTheme:light:osaka-jade"])
    expect(state).toMatchObject({ dark: "osaka-jade", light: "osaka-jade" })
  })

  test("theme still unknown after the reload keeps the current theme (no fallback yank)", () => {
    const { state, calls, target } = makeTarget()
    applyUiPrefs(target, { theme: "does-not-exist" })
    expect(calls).toEqual(["reloadUserThemes"])
    expect(state).toMatchObject({ dark: "claude", light: "claude" })
  })

  test("focusAccent null (persisted 'unset') converges on the default slot", () => {
    const { calls, target } = makeTarget({ accent: "info" })
    applyUiPrefs(target, { focusAccent: null })
    expect(calls).toEqual([`setFocusAccent:${DEFAULT_FOCUS_ACCENT_SLOT}`])
  })

  test("unknown focusAccent slot is skipped, not guessed", () => {
    const { calls, target } = makeTarget({ accent: "info" })
    applyUiPrefs(target, { focusAccent: "chartreuse" })
    expect(calls).toEqual([])
  })

  test("themeMode: a known mode applies, null (unset) converges on dark, unknown or absent is skipped", () => {
    const { state, calls, target } = makeTarget()
    applyUiPrefs(target, { themeMode: "auto" })
    applyUiPrefs(target, { themeMode: "auto" })
    applyUiPrefs(target, { themeMode: "sepia" })
    applyUiPrefs(target, { theme: "claude" })
    expect(state.mode).toBe("auto")
    applyUiPrefs(target, { themeMode: null })
    expect(calls).toEqual(["setThemeMode:auto", `setThemeMode:${DEFAULT_UI_PREFS_THEME_MODE}`])
  })

  test("absent / malformed fields are skipped — a partial snapshot can't reset prefs it didn't carry", () => {
    const { calls, target } = makeTarget({ theme: "nord", transparent: true, accent: "info" })
    applyUiPrefs(target, {})
    applyUiPrefs(target, { theme: 42, transparentBackground: "yes" })
    expect(calls).toEqual([])
  })
})
