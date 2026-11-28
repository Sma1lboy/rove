/**
 * Loads user themes from `<roveStateDir()>/themes/`: a plain theme is `<name>.json`, a theme package
 * is `<name>/theme.json` (the same palette plus layout, slot layouts and components; see
 * `./package/`). One name space; a package wins over a plain file of the same name.
 *   - **Sync**: few files, and it must run BEFORE `<App />` mounts so the
 *     ThemeProvider's `init` sees `hasTheme(props.theme)`.
 *   - **Never throws**: a broken file or package is returned in `errors` and skipped, so the client
 *     falls back to the default theme; it must not crash boot.
 *   - **No mkdir**: a missing dir is empty; only `rove theme add` creates it.
 *   - **Name = filename sans `.json`, or the package directory name**. A bundled-name collision
 *     lets the user win (`addTheme` runs after the bundled set and overwrites).
 */

import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "../env"
import { errorMessage } from "../lib/error-message"
import { BUNDLED_THEME_JSONS } from "./bundled"
import { isThemeName } from "./name"
import { type LoadedThemePackage, type ThemeLoadFailure, loadThemePackage } from "./package/loader"
import { validateTheme } from "./schema"
import type { ThemeJson } from "./theme-data"

export function userThemesDir(): string {
  return join(roveStateDir(), "themes")
}

/** `package` is set for a theme package; `theme` is then its manifest (palette included). */
export type LoadedTheme = { name: string; theme: ThemeJson; package?: LoadedThemePackage }

export interface ScannedThemes {
  readonly dir: string
  readonly themes: LoadedTheme[]
  readonly errors: ThemeLoadFailure[]
}

/** Every user theme and package under `dir`, plus the ones that failed and why. Never throws. */
export function scanUserThemes(dir: string = userThemesDir()): ScannedThemes {
  let entries: string[]
  try {
    entries = readdirSync(dir).sort()
  } catch {
    // ENOENT (never ran `rove theme add`, the normal fresh-install case) or EACCES: no user themes.
    return { dir, themes: [], errors: [] }
  }

  const plain = new Map<string, ThemeJson>()
  const errors: ThemeLoadFailure[] = []
  for (const file of entries) {
    if (!file.endsWith(".json")) continue
    const name = file.slice(0, -".json".length)
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), "utf8"))
    } catch (err) {
      errors.push({ id: name, dir, file, kind: "json", message: `invalid JSON: ${errorMessage(err)}` })
      continue
    }
    const result = validateTheme(parsed)
    if (result.ok) plain.set(name, result.theme)
    else errors.push({ id: name, dir, file, kind: "manifest", message: result.reason })
  }

  const themes: LoadedTheme[] = []
  const baseTheme = (name: string) => plain.get(name) ?? BUNDLED_THEME_JSONS[name]
  for (const name of entries) {
    if (name.startsWith(".") || !isThemeName(name)) continue
    const full = join(dir, name)
    try {
      if (!statSync(full).isDirectory()) continue
    } catch {
      continue
    }
    const loaded = loadThemePackage(full, name, baseTheme)
    if (loaded.ok) themes.push({ name, theme: loaded.pack.manifest, package: loaded.pack })
    else errors.push(loaded.error)
  }
  const packaged = new Set(themes.map((t) => t.name))
  for (const [name, theme] of plain) if (!packaged.has(name)) themes.push({ name, theme })
  return { dir, themes, errors }
}

/** Broken entries are `console.warn`ed and skipped. Safe before the ThemeProvider mounts. */
export function loadUserThemes(): LoadedTheme[] {
  const { themes, errors } = scanUserThemes()
  for (const err of errors) console.warn(`[rove] skipping user theme ${join(err.dir, err.file)}: ${err.message}`)
  return themes
}
