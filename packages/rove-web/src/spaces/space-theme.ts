import type { SpaceTheme } from "@sma1lboy/rove-mod-sdk/contract"

const COLORS = ["paper", "inset", "line", "ink", "subtle", "accent"]

export function themeNow(): SpaceTheme {
  const look = getComputedStyle(document.documentElement)
  return {
    mode: look.colorScheme === "light" ? "light" : "dark",
    colors: Object.fromEntries(COLORS.map((name) => [name, look.getPropertyValue(`--${name}`).trim()])),
  }
}

export function watchTheme(changed: () => void): () => void {
  let last = JSON.stringify(themeNow())
  const watcher = new MutationObserver(() => {
    const now = JSON.stringify(themeNow())
    if (now === last) return
    last = now
    changed()
  })
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
  return () => watcher.disconnect()
}
