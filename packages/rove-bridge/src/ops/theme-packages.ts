/**
 * `theme.packages`: the theme packages in `~/.rove/themes/<name>/` (layout, slot layouts, component
 * bundle status), every theme that failed to load and why, and the raw `activeTheme`, so the web
 * client can say so when the selected one is broken. Selecting is `prefs.set theme`, like any theme.
 * Every call re-reads the directory, so a hard refresh picks up edits.
 */

import { type StateSnapshot, loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { type ScannedThemes, scanUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import type { ThemeLoadFailure } from "@sma1lboy/rove-core/theme/package/loader.ts"
import type { ThemePackageManifest } from "@sma1lboy/rove-core/theme/package/manifest.ts"
import { type ThemeBundleError, bundleThemePackage } from "../theme-bundle.ts"
import type { OpTable } from "./types.ts"

export interface ThemePackageSummary {
  readonly id: string
  readonly manifest: ThemePackageManifest
  readonly fingerprint: string
  readonly hasComponents: boolean
  readonly bundleUrl: string | null
  readonly bundleError?: ThemeBundleError
}

export interface ThemePackagesReply {
  readonly dir: string
  /** `activeTheme` as stored, even when it names a theme that no longer loads. */
  readonly active: string | null
  readonly packs: readonly ThemePackageSummary[]
  readonly errors: readonly ThemeLoadFailure[]
}

export interface ThemePackageOpsDeps {
  readonly loadState: () => StateSnapshot
  readonly scan: () => ScannedThemes
}

async function listThemePackages(deps: ThemePackageOpsDeps): Promise<ThemePackagesReply> {
  const active = deps.loadState().activeTheme
  const scanned = deps.scan()
  const packs: ThemePackageSummary[] = []
  for (const { package: pack } of scanned.themes) {
    if (!pack) continue
    const hasComponents = pack.components.length > 0
    const built = hasComponents ? await bundleThemePackage(pack) : null
    const bundleError = built && !built.ok ? built.error : undefined
    packs.push({
      id: pack.id,
      manifest: pack.manifest,
      fingerprint: pack.fingerprint,
      hasComponents,
      bundleUrl:
        hasComponents && !bundleError
          ? `/themes/${encodeURIComponent(pack.id)}/bundle.js?v=${encodeURIComponent(pack.fingerprint)}`
          : null,
      ...(bundleError ? { bundleError } : {}),
    })
  }
  return { dir: scanned.dir, active: typeof active === "string" ? active : null, packs, errors: scanned.errors }
}

export function createThemePackageOps(deps: ThemePackageOpsDeps): OpTable {
  return {
    "theme.packages": {
      kind: "read",
      destructive: false,
      wraps: "read ~/.rove/themes/ packages, load errors, component bundle status, and the stored activeTheme",
      async run() {
        return listThemePackages(deps)
      },
    },
  }
}

export const themePackageOps: OpTable = createThemePackageOps({
  loadState: loadStateFile,
  scan: () => scanUserThemes(),
})
