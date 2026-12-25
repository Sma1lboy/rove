import { themeStyle, useDark } from "@/lib/look"
import { type Theme, paletteOf } from "@/lib/presets"
import { useLayoutEffect } from "react"
import { flushSync } from "react-dom"

export function usePageTheme(theme: Theme | undefined) {
  const dark = useDark()
  useLayoutEffect(() => {
    if (!theme) return
    const root = document.documentElement
    const vars = Object.entries(themeStyle(paletteOf(theme, dark ? "dark" : "light"), dark))
    for (const [name, value] of vars) root.style.setProperty(name, String(value))
    const panels = document.createElement("style")
    const night = Object.entries(themeStyle(paletteOf(theme, "dark"), true))
    panels.textContent = `.dark:not(html){${night.map(([name, value]) => `${name}:${value}`).join(";")}}`
    document.head.append(panels)
    return () => {
      panels.remove()
      for (const [name] of vars) root.style.removeProperty(name)
    }
  }, [theme, dark])
  return dark
}

export function withTransition(change: () => void) {
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    document.startViewTransition(() => flushSync(change))
  else change()
}
