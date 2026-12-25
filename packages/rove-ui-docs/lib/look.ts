import themes from "@/lib/registry-themes.json"
import { type Palette, SHADCN_NEUTRAL } from "@/lib/shadcn-neutral"
import { stored } from "@/lib/stored"
import { useTheme } from "next-themes"
import { type CSSProperties, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"

export const LOOKS = [
  { value: "rove", label: "Rove" },
  { value: "shadcn", label: "shadcn default" },
] as const

const useStoredLook = stored("rove-ui-preview-look", ["rove", "shadcn"])

export function themeStyle(palette: Palette, dark: boolean): CSSProperties {
  const all = { ...themes.base.light, ...(dark ? themes.base.dark : {}), ...palette }
  return Object.fromEntries(Object.entries(all).map(([name, value]) => [`--${name}`, value]))
}

const never = () => () => {}

export function useDark() {
  const { resolvedTheme } = useTheme()
  const mounted = useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
  return mounted && resolvedTheme === "dark"
}

export function useSetMode() {
  const { setTheme } = useTheme()
  return (mode: "light" | "dark") => {
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      document.startViewTransition(() => flushSync(() => setTheme(mode)))
    else setTheme(mode)
  }
}

export type Look = (typeof LOOKS)[number]["value"]

export function lookStyle(look: Look, dark: boolean): CSSProperties {
  const mode = dark ? "dark" : "light"
  return { ...themeStyle(look === "shadcn" ? SHADCN_NEUTRAL[mode] : themes.rove[mode], dark), colorScheme: mode }
}

export function useLook() {
  const dark = useDark()
  const [look, pick] = useStoredLook()
  const style = look === "shadcn" ? lookStyle(look, dark) : undefined
  return { look, pick, style, dark }
}
