/**
 * Applies the active theme package's layout tokens onto `document.documentElement` and clears them
 * when the theme changes. Colours are not set here: they come from the theme's palette, like any theme.
 */

import { type ThemePackageManifest, resolveEngineColors } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { Mode } from "../prefs-theme.ts"
import { themeTokensStore } from "./runtime.ts"

const LAYOUT_VARS = ["--radius", "--radius-sm", "--radius-xs", "--hairline", "--tp-pane-gap", "--tp-shell-pad"] as const

/** Apply the package's layout vars and data attributes; pass `null` for a plain theme. */
export function applyThemePackage(
  root: HTMLElement,
  pack: { readonly id: string; readonly manifest: ThemePackageManifest } | null,
  vars: Readonly<Record<string, string>>,
): void {
  for (const name of LAYOUT_VARS) root.style.removeProperty(name)
  delete root.dataset.tpFrame
  delete root.dataset.tpDensity
  delete root.dataset.tpPack
  themeTokensStore.set(vars)
  if (!pack) return

  const layout = pack.manifest.layout
  if (layout) {
    if (layout.radius !== undefined) root.style.setProperty("--radius", `${layout.radius}px`)
    if (layout.radiusSm !== undefined) root.style.setProperty("--radius-sm", `${layout.radiusSm}px`)
    if (layout.radiusXs !== undefined) root.style.setProperty("--radius-xs", `${layout.radiusXs}px`)
    if (layout.paneGap !== undefined) root.style.setProperty("--tp-pane-gap", `${layout.paneGap}px`)
    if (layout.shellPadding !== undefined) root.style.setProperty("--tp-shell-pad", `${layout.shellPadding}px`)
    if (layout.borderStyle === "none") root.style.setProperty("--hairline", "0px")
    else if (layout.borderStyle === "solid") root.style.setProperty("--hairline", "1px")
    if (layout.frame) root.dataset.tpFrame = layout.frame
    if (layout.density) root.dataset.tpDensity = layout.density
  }
  root.dataset.tpPack = pack.id
}

/** An engine's tint from the active package's `engineColors`: by its id, else by the built-in engine it runs. */
export function engineColorForPack(
  manifest: ThemePackageManifest | null | undefined,
  engine: string | { readonly id: string | null; readonly protocol?: string } | null | undefined,
  mode: Mode,
): string | undefined {
  if (!manifest?.engineColors) return undefined
  const map = resolveEngineColors(manifest, mode)
  const id = typeof engine === "string" ? engine : engine?.id
  const protocol = typeof engine === "string" ? undefined : engine?.protocol
  return (id && map[id]) || (protocol && map[protocol]) || map.default
}
