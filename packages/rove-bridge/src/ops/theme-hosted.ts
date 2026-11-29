/**
 * `theme.hosted` / `theme.install`: the themes and theme packages served from rove.run (not bundled),
 * resolved to palettes so a page can preview one before it is installed, and installed by name into
 * `<state dir>/themes/` through the same parse and write as `rove theme add`. Only the hosted names
 * are accepted: a page never makes the Mac fetch or write a URL of its choosing. `theme.hosted` also
 * names that directory, which the page hands to an agent asked to write a theme.
 */

import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import {
  HOSTED_THEMES,
  HOSTED_THEME_PACKAGES,
  ThemeInstallError,
  type ThemePackageBundle,
  hostedThemePackageUrl,
  hostedThemeUrl,
  installThemePackageBundle,
  parseTheme,
  parseThemePackageBundle,
  writeUserTheme,
} from "@sma1lboy/rove-core/theme/install.ts"
import { loadUserThemes, userThemesDir } from "@sma1lboy/rove-core/theme/loader.ts"
import { validateThemePackage } from "@sma1lboy/rove-core/theme/package/manifest.ts"
import type { ThemeJson } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { BridgeError } from "../protocol.ts"
import { palette } from "./theme-palette.ts"
import type { OpTable } from "./types.ts"

export interface HostedThemeDeps {
  readonly fetchText: (url: string) => Promise<string>
  /** Names in `<state dir>/themes/`. */
  readonly installed: () => readonly string[]
  readonly write: (name: string, theme: ThemeJson) => void
  readonly writePackage: (name: string, bundle: ThemePackageBundle) => void
}

const FETCH_TIMEOUT_MS = 8000

const realDeps: HostedThemeDeps = {
  async fetchText(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  },
  installed: () => loadUserThemes().map((t) => t.name),
  write: (name, theme) => {
    writeUserTheme(name, theme, false)
  },
  writePackage: (name, bundle) => {
    installThemePackageBundle(bundle, name, false)
  },
}

/** One catalogue entry: a plain theme, or a package with the bundle its install writes. */
interface Entry {
  readonly theme: ThemeJson
  readonly bundle?: ThemePackageBundle
  readonly description?: string
}

const CATALOGUE: readonly { readonly name: string; readonly url: string; readonly isPackage: boolean }[] = [
  ...HOSTED_THEMES.map((name) => ({ name, url: hostedThemeUrl(name), isPackage: false })),
  ...HOSTED_THEME_PACKAGES.map((name) => ({ name, url: hostedThemePackageUrl(name), isPackage: true })),
]

/** A fetched bundle as an entry; its manifest is checked here so a broken one is never offered. */
function packageEntry(text: string): Entry {
  const bundle = parseThemePackageBundle(text)
  const checked = validateThemePackage(bundle.theme, (base) => BUNDLED_THEME_JSONS[base])
  if (!checked.ok) throw new ThemeInstallError(checked.summary)
  return { theme: checked.manifest, bundle, description: checked.manifest.description }
}

export function createHostedThemeOps(deps: HostedThemeDeps): OpTable {
  // A theme's file does not change between releases of the site; one fetch per bridge is enough.
  const cache = new Map<string, Entry>()
  const load = async (item: (typeof CATALOGUE)[number]): Promise<Entry> => {
    const known = cache.get(item.name)
    if (known) return known
    const text = await deps.fetchText(item.url)
    const entry = item.isPackage ? packageEntry(text) : { theme: parseTheme(text) }
    cache.set(item.name, entry)
    return entry
  }

  return {
    "theme.hosted": {
      kind: "read",
      destructive: false,
      wraps:
        "the rove.run theme catalogue, each theme or theme package resolved to #rrggbb for dark and light, whether it is installed, and the user themes directory",
      async run() {
        const installed = new Set(deps.installed())
        const settled = await Promise.allSettled(CATALOGUE.map(load))
        const themes = []
        const unavailable: string[] = []
        for (const [i, item] of CATALOGUE.entries()) {
          const got = settled[i]
          if (got?.status !== "fulfilled") {
            unavailable.push(item.name)
            continue
          }
          themes.push({
            name: item.name,
            installed: installed.has(item.name),
            dark: palette(got.value.theme, "dark"),
            light: palette(got.value.theme, "light"),
            ...(item.isPackage ? { package: true, description: got.value.description } : {}),
          })
        }
        return { themes, unavailable, dir: userThemesDir() }
      },
    },
    "theme.install": {
      kind: "write",
      destructive: false,
      wraps:
        "rove theme add https://rove.run/themes/<name>.json (or <name>.package.json), for a catalogue name only; never overwrites",
      async run(args) {
        const item = CATALOGUE.find((entry) => entry.name === args.name)
        if (!item) throw new BridgeError("BAD_ARGS", `name must be one of ${CATALOGUE.map((e) => e.name).join("|")}`)
        const { name } = item
        if (deps.installed().includes(name)) return { name, installed: false }
        let entry: Entry
        try {
          entry = await load(item)
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err)
          throw new BridgeError("UNAVAILABLE", `could not fetch ${item.url}: ${reason}`)
        }
        try {
          if (entry.bundle) deps.writePackage(name, entry.bundle)
          else deps.write(name, entry.theme)
        } catch (err) {
          if (err instanceof ThemeInstallError) throw new BridgeError("CONFLICT", err.message)
          throw err
        }
        return { name, installed: true }
      },
    },
  }
}

export const hostedThemeOps: OpTable = createHostedThemeOps(realDeps)
