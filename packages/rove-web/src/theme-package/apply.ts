import { type ThemePackageManifest, resolveEngineColors } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { Mode } from "../settings/prefs-theme.ts"
import { themeTokensStore } from "./runtime.ts"

const RADIUS_VARS = {
  radius: ["--radius", "--radius-overlay", "--radius-panel"],
  radiusSm: ["--radius-sm", "--radius-item", "--radius-control", "--radius-icon"],
  radiusXs: ["--radius-xs"],
} as const
const LAYOUT_VARS = [...Object.values(RADIUS_VARS).flat(), "--hairline", "--tp-pane-gap", "--tp-shell-pad"]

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
    for (const key of ["radius", "radiusSm", "radiusXs"] as const)
      if (layout[key] !== undefined)
        for (const name of RADIUS_VARS[key]) root.style.setProperty(name, `${layout[key]}px`)
    if (layout.paneGap !== undefined) root.style.setProperty("--tp-pane-gap", `${layout.paneGap}px`)
    if (layout.shellPadding !== undefined) root.style.setProperty("--tp-shell-pad", `${layout.shellPadding}px`)
    if (layout.borderStyle === "none") root.style.setProperty("--hairline", "0px")
    else if (layout.borderStyle === "solid") root.style.setProperty("--hairline", "1px")
    if (layout.frame) root.dataset.tpFrame = layout.frame
    if (layout.density) root.dataset.tpDensity = layout.density
  }
  root.dataset.tpPack = pack.id
}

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
