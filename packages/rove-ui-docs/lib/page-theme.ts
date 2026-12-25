import { themeStyle, useDark } from "@/lib/look"
import { type Theme, paletteOf } from "@/lib/presets"
import { useEffect } from "react"
import { flushSync } from "react-dom"

export function usePageTheme(theme: Theme | undefined) {
  const dark = useDark()
  useEffect(() => {
    if (!theme) return
    const root = document.documentElement
    const vars = Object.entries(themeStyle(paletteOf(theme, dark ? "dark" : "light"), dark))
    for (const [name, value] of vars) root.style.setProperty(name, String(value))
    return () => {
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
