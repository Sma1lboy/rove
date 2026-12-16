import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "../env"
import { errorMessage } from "../lib/pure/error-message"
import { BUNDLED_THEME_JSONS } from "./bundled"
import { isThemeName } from "./name"
import { type LoadedThemePackage, type ThemeLoadFailure, loadThemePackage } from "./package/loader"
import { validateTheme } from "./schema"
import type { ThemeJson } from "./theme-data"

export function userThemesDir(): string {
  return join(roveStateDir(), "themes")
}

export type LoadedTheme = { name: string; theme: ThemeJson; package?: LoadedThemePackage }

export interface ScannedThemes {
  readonly dir: string
  readonly themes: LoadedTheme[]
  readonly errors: ThemeLoadFailure[]
}

export function scanUserThemes(dir: string = userThemesDir()): ScannedThemes {
  let entries: string[]
  try {
    entries = readdirSync(dir).sort()
  } catch {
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

export function loadUserThemes(): LoadedTheme[] {
  const { themes, errors } = scanUserThemes()
  for (const err of errors) console.warn(`[rove] skipping user theme ${join(err.dir, err.file)}: ${err.message}`)
  return themes
}
