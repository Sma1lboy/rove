import { useEffect } from "react"
import { useCrossTaskNotices } from "../inbox/notify.ts"
import { whenBundledFontReady } from "../lib/bundled-fonts.ts"
import type { AppModel } from "../model.ts"
import { useMode, useTaskColorFeed } from "../sessions/task-colors.ts"
import { useStore } from "../store.ts"
import { applyThemePackage } from "../theme-package/apply.ts"
import { loadThemePackages, setThemePackageMode, useActiveThemePackage } from "../theme-package/runtime.ts"
import {
  UI_FONT_SIZE,
  cssVars,
  fontFamilyFor,
  monoFontStack,
  paletteFor,
  resolveFontFamily,
  resolveMode,
  sansFontStack,
  terminalFontFamily,
  terminalFontSize,
  terminalFontStack,
  terminalTheme,
  themeFor,
  themePreview,
  xtermTheme,
} from "./prefs-theme.ts"
import { loadPrefs, prefsStore, usePrefs } from "./prefs.ts"

const ATTRS = ["runningTitle", "taskColors", "colorblind", "fontLigatures"] as const

export function applyCachedTheme(): void {
  if (typeof document === "undefined") return
  const state = prefsStore.get()
  if (state.themes.length === 0) return
  const systemDark = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true
  const mode = resolveMode(state.prefs.themeMode, systemDark)
  const themeName = themeFor(state.prefs, mode)
  const palette = paletteFor(state.themes, themeName, mode)
  if (!palette) return
  const root = document.documentElement
  const vars = cssVars(palette, state.prefs)
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
  root.style.colorScheme = mode
  for (const key of ATTRS) root.dataset[key] = String(state.prefs[key])
  terminalTheme.set(xtermTheme(palette))
  const themeFont = fontFamilyFor(state.themes, themeName)
  const monoFont = resolveFontFamily(state.prefs.monoFont, themeFont)
  const uiFont = resolveFontFamily(state.prefs.uiFont, null)
  if (monoFont) root.style.setProperty("--mono", monoFontStack(monoFont))
  if (uiFont) root.style.setProperty("--sans", sansFontStack(uiFont))
  terminalFontSize.set(state.prefs.termFontSize)
}

export function usePrefsApply(model: AppModel): void {
  const { client } = model
  const state = usePrefs()
  const mode = useMode()
  const preview = useStore(themePreview)
  const pack = useActiveThemePackage()
  useTaskColorFeed(model)
  useCrossTaskNotices(model)

  useEffect(() => {
    const load = () => {
      void loadPrefs(client).catch(() => undefined)
    }
    const shown = () => document.visibilityState === "visible" && load()
    const stop = client.onOpen(load)
    const stopPush = client.on("prefs", load)
    window.addEventListener("focus", load)
    document.addEventListener("visibilitychange", shown)
    return () => {
      stop()
      stopPush()
      window.removeEventListener("focus", load)
      document.removeEventListener("visibilitychange", shown)
    }
  }, [client])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `state` is the trigger; every prefs read rereads the themes dir
  useEffect(() => {
    void loadThemePackages(client).catch(() => undefined)
  }, [client, state])

  useEffect(() => setThemePackageMode(mode), [mode])

  useEffect(() => {
    const root = document.documentElement
    const themeName = themeFor(state.prefs, mode)
    const shown = preview?.shownIn ?? mode
    const palette = preview ? preview[shown] : paletteFor(state.themes, themeName, mode)
    const themeFont = preview ? (preview.fontFamily ?? null) : fontFamilyFor(state.themes, themeName)
    const monoFont = resolveFontFamily(state.prefs.monoFont, themeFont)
    const uiFont = resolveFontFamily(state.prefs.uiFont, null)
    const vars = palette ? cssVars(palette, state.prefs) : {}
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
    if (monoFont) root.style.setProperty("--mono", monoFontStack(monoFont))
    else root.style.removeProperty("--mono")
    if (uiFont) root.style.setProperty("--sans", sansFontStack(uiFont))
    else root.style.removeProperty("--sans")
    applyThemePackage(root, preview && preview.name !== themeName ? null : pack, vars)
    root.style.colorScheme = shown
    for (const key of ATTRS) root.dataset[key] = String(state.prefs[key])
    terminalTheme.set(palette ? xtermTheme(palette) : null)
    let stale = false
    const setTermFont = () => !stale && terminalFontFamily.set(monoFont ? terminalFontStack(monoFont) : null)
    const facesReady = whenBundledFontReady(monoFont)
    if (facesReady) void facesReady.then(setTermFont)
    else setTermFont()
    terminalFontSize.set(state.prefs.termFontSize)
    root.style.setProperty("--fs-shift", `${state.prefs.uiFontSize - UI_FONT_SIZE}px`)
    root.style.setProperty("--rail-row", `${state.prefs.railRowHeight}px`)
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement("meta")
      meta.name = "theme-color"
      document.head.append(meta)
    }
    meta.content = getComputedStyle(document.body).backgroundColor
    return () => {
      stale = true
    }
  }, [state, mode, preview, pack])
}
