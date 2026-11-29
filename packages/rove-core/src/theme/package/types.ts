/**
 * Theme-package manifest types: a theme (`defs` + `theme` palette, or `extends`) plus the parts only
 * some clients draw (`layout`, `slots`, `engineColors`). Validation lives in `./manifest.ts`.
 */

import type { ModNode } from "@sma1lboy/rove-daemon/plugins/mod-tree"
import type { ColorValue, ThemeJson } from "../theme-data.ts"
import type { SlotDataKind } from "./slot-data.ts"
import type { ThemeSlotId } from "./slots.ts"

/** The manifest file inside `~/.rove/themes/<name>/`. */
export const THEME_PACKAGE_FILE = "theme.json"

export const THEME_FRAMES = ["flush", "cards"] as const
export type ThemeFrame = (typeof THEME_FRAMES)[number]

export const THEME_DENSITIES = ["compact", "comfortable", "spacious"] as const
export type ThemeDensity = (typeof THEME_DENSITIES)[number]

export const THEME_BORDER_STYLES = ["hairline", "solid", "none"] as const
export type ThemeBorderStyle = (typeof THEME_BORDER_STYLES)[number]

export const THEME_STATUS_BAR_MODES = ["auto", "always", "hidden"] as const
export type ThemeStatusBarMode = (typeof THEME_STATUS_BAR_MODES)[number]

export const THEME_SLOT_SURFACES = ["paper", "sidebar", "surface", "inset", "accentSoft", "engineTint"] as const
export type ThemeSlotSurface = (typeof THEME_SLOT_SURFACES)[number]

export const THEME_SLOT_VARIANTS = ["default", "card", "compact", "pill", "minimal"] as const
export type ThemeSlotVariant = (typeof THEME_SLOT_VARIANTS)[number]

export interface ThemeLayout {
  readonly frame?: ThemeFrame
  readonly paneGap?: number
  readonly shellPadding?: number
  readonly radius?: number
  readonly radiusSm?: number
  readonly radiusXs?: number
  readonly density?: ThemeDensity
  readonly railWidth?: number
  /** The right column's width while the package fills `panel.frame`. */
  readonly panelWidth?: number
  readonly borderStyle?: ThemeBorderStyle
  readonly statusBar?: ThemeStatusBarMode
}

export interface ThemeSlotSpec {
  readonly component?: string
  readonly export?: string
  readonly fields?: readonly string[]
  readonly secondaryFields?: readonly string[]
  readonly tree?: ModNode
  readonly hidden?: boolean
  readonly surface?: ThemeSlotSurface
  readonly variant?: ThemeSlotVariant
  /** Extra data the slot's component reads (`slot-data.ts`); each kind is fetched only while a slot names it. */
  readonly data?: readonly SlotDataKind[]
}

/** A theme JSON that also carries layout, slot layouts and components. `theme` is always the resolved palette. */
export interface ThemePackageManifest extends ThemeJson {
  readonly description?: string
  readonly author?: string
  /** Bundled or plain user theme whose palette this package uses instead of declaring its own. */
  readonly extends?: string
  /** Per-engine tint keyed by engine id (or `"default"`); values use the palette's `defs`. */
  readonly engineColors?: Readonly<Record<string, ColorValue>>
  readonly layout?: ThemeLayout
  readonly slots?: Readonly<Partial<Record<ThemeSlotId, ThemeSlotSpec>>>
}

export interface ThemeValidationIssue {
  readonly path: string
  readonly message: string
}

export type ThemePackageValidateResult =
  | { readonly ok: true; readonly manifest: ThemePackageManifest }
  | { readonly ok: false; readonly issues: readonly ThemeValidationIssue[]; readonly summary: string }

/** True when a loaded theme brings parts beyond its palette. */
export function isThemePackage(theme: ThemeJson): theme is ThemePackageManifest {
  return "layout" in theme || "slots" in theme || "engineColors" in theme
}
