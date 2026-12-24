/** @jsxImportSource @opentui/react */

import { RGBA } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { isThemePackage } from "@sma1lboy/rove-core/theme/package/types.ts"
import { themeSupportsMode } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from "react"
import {
  BUNDLED_THEMES,
  DEFAULT_THEME,
  DEFAULT_THEME_MODE,
  type FocusAccentSlot,
  type Theme,
  type ThemeJson,
  type ThemeMode,
  type ThemeModePreference,
  applyDisplayOverlay,
  resolveTheme,
  resolveThemeMode,
} from "../../tui/context/theme-core"
import { useAccessor } from "../lib/use-accessor"

export { DEFAULT_THEME } from "../../tui/context/theme-core"
export type { FocusAccentSlot, Theme, ThemeJson } from "../../tui/context/theme-core"

type State = {
  readonly themes: Record<string, ThemeJson>
  readonly picks: Readonly<Record<ThemeMode, string>>
  readonly mode: ThemeModePreference
  readonly transparentBackground: boolean
  readonly focusAccent: FocusAccentSlot
}

const store = createStateCell<State>({
  themes: { ...BUNDLED_THEMES },
  picks: { light: DEFAULT_THEME, dark: DEFAULT_THEME },
  mode: DEFAULT_THEME_MODE,
  transparentBackground: true,
  focusAccent: "primary",
})

function listThemes(): string[] {
  return Object.keys(store.get().themes)
}

export function themePackageNames(): string[] {
  return Object.entries(store.get().themes)
    .filter(([, theme]) => isThemePackage(theme))
    .map(([name]) => name)
}

export function hasTheme(name: string): boolean {
  return Boolean(store.get().themes[name])
}

export function addTheme(name: string, theme: ThemeJson): boolean {
  if (!name) return false
  if (!theme || typeof theme !== "object" || !theme.theme) return false
  store.update((s) => ({ ...s, themes: { ...s.themes, [name]: theme } }))
  return true
}

export function themeSupporting(mode: ThemeMode): string[] {
  return Object.entries(store.get().themes)
    .filter(([, theme]) => themeSupportsMode(theme, mode))
    .map(([name]) => name)
}

export function selectedTheme(mode: ThemeMode): string {
  return store.get().picks[mode]
}

export function setTheme(mode: ThemeMode, name: string): boolean {
  if (!hasTheme(name)) return false
  store.update((s) => ({ ...s, picks: { ...s.picks, [mode]: name } }))
  return true
}

export function transparentBackground(): boolean {
  return store.get().transparentBackground
}

export function setTransparentBackground(v: boolean): void {
  store.update((s) => ({ ...s, transparentBackground: v }))
}

export function focusAccent(): FocusAccentSlot {
  return store.get().focusAccent
}

export function setFocusAccent(v: FocusAccentSlot): void {
  store.update((s) => ({ ...s, focusAccent: v }))
}

export function themeMode(): ThemeModePreference {
  return store.get().mode
}

export function setThemeMode(mode: ThemeModePreference): void {
  store.update((s) => ({ ...s, mode }))
}

export type ThemeContextValue = {
  theme: Theme
  surfaceTheme: Theme
  selected: string
  picks: Readonly<Record<ThemeMode, string>>
  transparentBackground: boolean
  focusAccent: FocusAccentSlot
  modePreference: ThemeModePreference
  mode(): ThemeMode
  set(mode: ThemeMode, name: string): boolean
  setMode(mode: ThemeModePreference): void
  setTransparentBackground(v: boolean): void
  setFocusAccent(v: FocusAccentSlot): void
  preview(options: {
    themeLight: string
    themeDark: string
    themeMode: ThemeModePreference
    focusAccent: FocusAccentSlot
    transparentBackground: boolean
    themeOverride?: ThemeJson
  }): Theme
  all(): string[]
  has(name: string): boolean
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

const HOST_PALETTE_QUERY_TIMEOUT_MS = 2_000

function resolveActive(state: State, mode: ThemeMode): Theme {
  const active = state.themes[state.picks[mode]]
  if (active) return resolveTheme(active, mode)
  const fallback = state.themes[DEFAULT_THEME] ?? Object.values(state.themes)[0]
  if (!fallback) {
    return resolveTheme({ theme: { background: "#000000", text: "#ffffff" } }, mode)
  }
  return resolveTheme(fallback, mode)
}

function useHostThemeMode(renderer: ReturnType<typeof useRenderer> | null): ThemeMode | null {
  const [mode, setMode] = useState<ThemeMode | null>(() => renderer?.themeMode ?? null)
  useEffect(() => {
    if (!renderer) return
    const onChange = (next: ThemeMode) => setMode(next)
    renderer.on("theme_mode", onChange)
    setMode(renderer.themeMode)
    return () => {
      renderer.off("theme_mode", onChange)
    }
  }, [renderer])
  return mode
}

export function ThemeProvider(props: { children?: ReactNode; mode?: ThemeModePreference; theme?: string }) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: seed-once semantics.
  useMemo(() => {
    store.update((s) => ({
      ...s,
      mode: props.mode ?? s.mode,
      picks: props.theme && s.themes[props.theme] ? { light: props.theme, dark: props.theme } : s.picks,
    }))
  }, [])

  const state = useAccessor(store)
  const renderer = useRenderer()
  const hostMode = useHostThemeMode(renderer)
  const mode = resolveThemeMode(state.mode, hostMode)

  const [hostBackground, setHostBackground] = useState<RGBA | null>(null)
  useEffect(() => {
    if (!state.transparentBackground) {
      setHostBackground(null)
      return
    }
    if (renderer?.screenMode === "split-footer") return
    if (!renderer) return
    let cancelled = false
    const applyPalette = (colors: { defaultBackground?: string | null } | null | undefined) => {
      if (cancelled || !colors?.defaultBackground) return
      setHostBackground(RGBA.fromHex(colors.defaultBackground))
    }
    renderer.on("palette", applyPalette)
    renderer
      .getPalette({ timeout: HOST_PALETTE_QUERY_TIMEOUT_MS })
      .then(applyPalette)
      .catch(() => {
        // silent-catch-ok: terminals that ignore OSC 11 fall back to unshifted theme inks
      })
    return () => {
      cancelled = true
      renderer.off("palette", applyPalette)
    }
  }, [renderer, state.transparentBackground])

  const baseTheme = useMemo(() => resolveActive(state, mode), [state, mode])

  const surfaceTheme = useMemo(
    () => applyDisplayOverlay(baseTheme, state.focusAccent, state.transparentBackground),
    [baseTheme, state.focusAccent, state.transparentBackground],
  )

  const theme = useMemo(
    () => applyDisplayOverlay(baseTheme, state.focusAccent, state.transparentBackground, hostBackground ?? undefined),
    [baseTheme, state.focusAccent, state.transparentBackground, hostBackground],
  )

  useEffect(() => {
    if (renderer?.screenMode === "split-footer") return
    renderer?.setBackgroundColor(theme.background ?? RGBA.fromInts(0, 0, 0))
  }, [renderer, theme])

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      surfaceTheme,
      selected: state.picks[mode],
      picks: state.picks,
      transparentBackground: state.transparentBackground,
      focusAccent: state.focusAccent,
      modePreference: state.mode,
      mode: () => mode,
      set: setTheme,
      setMode(next: ThemeModePreference): void {
        store.update((s) => ({ ...s, mode: next }))
      },
      setTransparentBackground(v: boolean): void {
        store.update((s) => ({ ...s, transparentBackground: v }))
      },
      setFocusAccent(v: FocusAccentSlot): void {
        store.update((s) => ({ ...s, focusAccent: v }))
      },
      preview: (options) => {
        const resolvedMode = resolveThemeMode(options.themeMode, hostMode)
        const base = options.themeOverride
          ? resolveTheme(options.themeOverride, resolvedMode)
          : resolveActive({ ...state, picks: { light: options.themeLight, dark: options.themeDark } }, resolvedMode)
        return applyDisplayOverlay(
          base,
          options.focusAccent,
          options.transparentBackground,
          hostBackground ?? undefined,
        )
      },
      all: listThemes,
      has: hasTheme,
    }),
    [theme, surfaceTheme, state, mode, hostMode, hostBackground],
  )

  return <ThemeContext.Provider value={value}>{props.children}</ThemeContext.Provider>
}

export function SurfaceThemeProvider(props: { active?: boolean; children?: ReactNode }) {
  const ctx = useTheme()
  const active = props.active ?? true
  const value = useMemo<ThemeContextValue>(
    () => (!active || ctx.theme === ctx.surfaceTheme ? ctx : { ...ctx, theme: ctx.surfaceTheme }),
    [active, ctx],
  )
  return <ThemeContext.Provider value={value}>{props.children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error("Theme context must be used within a context provider")
  return value
}
