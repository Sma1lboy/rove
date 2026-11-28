/**
 * Installing a theme into `<roveStateDir()>/themes/`: shared by `rove theme add` and the bridge's
 * `theme.install`, so both apply the same parse, schema check, name rule and no-clobber rule.
 * Errors are `ThemeInstallError` with a one-line reason; each caller words its own failure.
 */

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { updateStateFile } from "../state/store"
import { BUNDLED_THEME_JSONS } from "./bundled"
import { scanUserThemes, userThemesDir } from "./loader"
import { isThemeName } from "./name"
import { loadThemePackage } from "./package/loader"
import { validateTheme } from "./schema"
import { parseTerminalScheme, themeFromTerminalScheme } from "./terminal-scheme"
import type { ThemeJson } from "./theme-data"

/** Served from rove.run/themes (sources in `packages/rove-landing/themes/`), not bundled. */
export const HOSTED_THEMES = [
  "catppuccin",
  "dracula",
  "everforest",
  "gruvbox",
  "kanagawa",
  "nord",
  "opencode",
  "osaka-jade",
  "rose-pine",
  "solarized",
] as const

export const hostedThemeUrl = (name: string): string => `https://rove.run/themes/${name}.json`

export class ThemeInstallError extends Error {}

/** A theme JSON text, validated; the parsed value is what gets written back. */
export function parseTheme(text: string): ThemeJson {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new ThemeInstallError(`source is not valid JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
  const result = validateTheme(parsed)
  if (!result.ok) throw new ThemeInstallError(`source is not a valid Rove theme: ${result.reason}`)
  return result.theme
}

/**
 * `rove theme add`'s source: a theme JSON, or a terminal color scheme file converted to one. Anything
 * that opens with `{` is JSON, so a broken theme still reports its JSON error.
 */
export function parseThemeSource(text: string): { theme: ThemeJson; fromScheme: boolean } {
  if (text.trimStart().startsWith("{")) return { theme: parseTheme(text), fromScheme: false }
  const scheme = parseTerminalScheme(text)
  if (!scheme) {
    throw new ThemeInstallError(
      "source is neither a Rove theme JSON nor a terminal color scheme (no `background` and `foreground` colors)",
    )
  }
  return { theme: parseTheme(JSON.stringify(themeFromTerminalScheme(scheme))), fromScheme: true }
}

/** Writes `<name>.json` and returns its path; refuses an existing file unless `force`. */
export function writeUserTheme(name: string, theme: ThemeJson, force: boolean): string {
  if (!isThemeName(name))
    throw new ThemeInstallError(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  const dir = userThemesDir()
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, `${name}.json`)
  if (existsSync(dest) && !force) throw new ThemeInstallError(`${dest} already exists (pass --force to overwrite)`)
  // Re-serialise the validated theme: strips BOM/odd whitespace, keeps key order.
  writeFileSync(dest, `${JSON.stringify(theme, null, 2)}\n`, "utf8")
  return dest
}

/**
 * Copies a theme package directory (`theme.json` + `components/`) to `<themes dir>/<name>/` after
 * the same validation the loader applies; refuses an existing package unless `force`.
 */
export function installThemePackage(srcDir: string, name: string, force: boolean): string {
  if (!isThemeName(name))
    throw new ThemeInstallError(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  const plain = scanUserThemes().themes
  const loaded = loadThemePackage(
    srcDir,
    name,
    (base) => plain.find((t) => t.name === base && !t.package)?.theme ?? BUNDLED_THEME_JSONS[base],
  )
  if (!loaded.ok) throw new ThemeInstallError(`source is not a valid theme package: ${loaded.error.message}`)
  const dest = join(userThemesDir(), name)
  if (existsSync(dest)) {
    if (!force) throw new ThemeInstallError(`${dest} already exists (pass --force to overwrite)`)
    rmSync(dest, { recursive: true, force: true })
  }
  cpSync(srcDir, dest, { recursive: true })
  return dest
}

/** Switches `activeTheme` in `state.json`; a running daemon pushes the change live to attached clients. */
export function activateUserTheme(name: string): void {
  if (!isThemeName(name)) {
    throw new ThemeInstallError(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  }
  updateStateFile((state) => {
    state.activeTheme = name
    return undefined
  })
}

export { isThemeName }
