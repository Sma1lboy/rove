/**
 * Mounts the Settings knobs onto the page: reads the TUI's prefs when the bridge connects (and
 * again when the window regains focus or comes back into view, so a change made in the TUI shows up), paints the theme
 * into the `:root` tokens, mirrors the flags the stylesheet reacts to as `data-*` attributes.
 */

import { useEffect } from "react"
import type { AppModel } from "./model.ts"
import { useCrossTaskNotices } from "./notify.ts"
import {
  cssVars,
  fontFamilyFor,
  monoFontStack,
  paletteFor,
  terminalFontFamily,
  terminalFontStack,
  terminalTheme,
  themePreview,
  xtermTheme,
} from "./prefs-theme.ts"
import { loadPrefs, usePrefs } from "./prefs.ts"
import { loadSnippets } from "./snippets.ts"
import { useStore } from "./store.ts"
import { useMode, useTaskColorFeed } from "./task-colors.ts"
import { applyThemePackage } from "./theme-package/apply.ts"
import { loadThemePackages, useActiveThemePackage } from "./theme-package/runtime.ts"

const ATTRS = ["workingBorder", "runningTitle", "taskColors", "colorblind"] as const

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
      void loadSnippets(client).catch(() => undefined)
    }
    // A phone back on the tab fires visibilitychange, not always focus; the TUI may have changed a pref.
    const shown = () => document.visibilityState === "visible" && load()
    const stop = client.onOpen(load)
    window.addEventListener("focus", load)
    document.addEventListener("visibilitychange", shown)
    return () => {
      stop()
      window.removeEventListener("focus", load)
      document.removeEventListener("visibilitychange", shown)
    }
  }, [client])

  // A theme package's layout and components follow the selected theme, whichever client picked it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `state` is the trigger; every prefs read rereads the themes dir
  useEffect(() => {
    void loadThemePackages(client).catch(() => undefined)
  }, [client, state])

  useEffect(() => {
    const root = document.documentElement
    const themeName = state.prefs.theme
    const palette = preview ? preview[mode] : paletteFor(state.themes, themeName, mode)
    const fontFamily = preview ? (preview.fontFamily ?? null) : fontFamilyFor(state.themes, themeName)
    const vars = palette ? cssVars(palette, state.prefs) : {}
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
    if (fontFamily) root.style.setProperty("--mono", monoFontStack(fontFamily))
    else root.style.removeProperty("--mono")
    // Pointing at another theme previews its colours on the built-in layout; the picked one keeps its own.
    applyThemePackage(root, preview && preview.name !== themeName ? null : pack, vars)
    root.style.colorScheme = mode
    for (const key of ATTRS) root.dataset[key] = String(state.prefs[key])
    terminalTheme.set(palette ? xtermTheme(palette) : null)
    terminalFontFamily.set(fontFamily ? terminalFontStack(fontFamily) : null)
    // The phone browser's toolbar takes the page colour (Android reads theme-color).
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement("meta")
      meta.name = "theme-color"
      document.head.append(meta)
    }
    meta.content = getComputedStyle(document.body).backgroundColor
  }, [state, mode, preview, pack])
}
