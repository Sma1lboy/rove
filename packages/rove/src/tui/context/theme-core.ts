import { RGBA } from "@opentui/core"

import { parseRgbLiteral } from "@sma1lboy/rove-core/theme/color-literal.ts"
import type { ColorValue, FocusAccentSlot, ThemeJson, ThemeMode } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { turnHue } from "../lib/breathe"
import { ensureContrast } from "./contrast-guard"

export * from "@sma1lboy/rove-core/theme/theme-data.ts"

export type Theme = {
  primary: RGBA
  secondary: RGBA
  accent: RGBA
  error: RGBA
  warning: RGBA
  warningOnHost: RGBA
  success: RGBA
  info: RGBA
  text: RGBA
  textMuted: RGBA
  background: RGBA
  backgroundPanel: RGBA
  backgroundElement: RGBA
  backgroundMenu: RGBA
  backgroundDialog: RGBA
  border: RGBA
  borderActive: RGBA
  borderSubtle: RGBA
  diffAdded: RGBA
  diffRemoved: RGBA
  diffContext: RGBA
  diffHunkHeader: RGBA
  diffAddedBg: RGBA
  diffRemovedBg: RGBA
  selectedListItemText: RGBA
  focusAccent: RGBA
  [key: string]: RGBA
}

export function resolveTheme(theme: ThemeJson, mode: ThemeMode = "dark"): Theme {
  const defs = theme.defs ?? {}

  function resolve(c: ColorValue, chain: string[] = []): RGBA {
    if (typeof c === "string") {
      if (c === "transparent" || c === "none") return RGBA.fromInts(0, 0, 0, 0)
      if (c.startsWith("#")) return RGBA.fromHex(c)
      const rgb = parseRgbLiteral(c)
      if (rgb) return RGBA.fromInts(rgb.r, rgb.g, rgb.b, rgb.a)
      if (chain.includes(c)) {
        return RGBA.fromInts(0, 0, 0)
      }
      const next = defs[c] ?? (theme.theme[c] as ColorValue | undefined)
      if (next === undefined) return RGBA.fromInts(0, 0, 0)
      return resolve(next, [...chain, c])
    }
    return resolve(c[mode], chain)
  }

  const out: Record<string, RGBA> = {}
  for (const [k, v] of Object.entries(theme.theme)) {
    out[k] = resolve(v as ColorValue)
  }

  const text = out.text ?? RGBA.fromHex("#ffffff")
  const background = out.background ?? RGBA.fromHex("#000000")
  const fallback: Record<string, RGBA> = {
    primary: out.primary ?? text,
    secondary: out.secondary ?? text,
    accent: out.accent ?? out.primary ?? text,
    error: out.error ?? text,
    warning: out.warning ?? text,
    warningOnHost: out.warning ?? text,
    success: out.success ?? text,
    info: out.info ?? text,
    text,
    textMuted: out.textMuted ?? text,
    background,
    backgroundPanel: out.backgroundPanel ?? background,
    backgroundElement: out.backgroundElement ?? background,
    backgroundMenu: out.backgroundMenu ?? out.backgroundElement ?? background,
    backgroundDialog: out.backgroundDialog ?? out.backgroundPanel ?? background,
    border: out.border ?? text,
    borderActive: out.borderActive ?? out.border ?? text,
    borderSubtle: out.borderSubtle ?? out.border ?? text,
    diffAdded: out.diffAdded ?? out.success ?? text,
    diffRemoved: out.diffRemoved ?? out.error ?? text,
    diffContext: out.diffContext ?? out.textMuted ?? text,
    diffHunkHeader: out.diffHunkHeader ?? out.textMuted ?? text,
    diffAddedBg: out.diffAddedBg ?? background,
    diffRemovedBg: out.diffRemovedBg ?? background,
    selectedListItemText: out.selectedListItemText ?? background,
  }

  return { ...fallback, ...out } as Theme
}

export function applyDisplayOverlay(
  base: Theme,
  focusAccent: FocusAccentSlot,
  transparentBackground: boolean,
  hostBackground?: RGBA,
): Theme {
  const v: Theme = {
    ...base,
    focusAccent: base[focusAccent] ?? base.primary,
    warningOnHost: base.warning,
  }
  if (!transparentBackground) return v
  const [backgroundR, backgroundG, backgroundB] = base.background.toInts()
  const [panelR, panelG, panelB] = base.backgroundPanel.toInts()
  const transparent: Theme = {
    ...v,
    background: RGBA.fromInts(backgroundR, backgroundG, backgroundB, 0),
    backgroundPanel: RGBA.fromInts(panelR, panelG, panelB, 0),
  }
  if (!hostBackground) return transparent
  return {
    ...transparent,
    text: ensureContrast(transparent.text, hostBackground),
    textMuted: ensureContrast(transparent.textMuted, hostBackground),
    warningOnHost: ensureContrast(transparent.warning, hostBackground),
  }
}

export type DiffInks = { added: RGBA; removed: RGBA; addedBg: RGBA; removedBg: RGBA }

export function diffInks(theme: Theme, colorblind: boolean): DiffInks {
  const added = (ink: RGBA) => (colorblind ? turnHue(ink, 60, 1, 0.71) : ink)
  return {
    added: added(theme.diffAdded),
    removed: theme.diffRemoved,
    addedBg: added(theme.diffAddedBg),
    removedBg: theme.diffRemovedBg,
  }
}
