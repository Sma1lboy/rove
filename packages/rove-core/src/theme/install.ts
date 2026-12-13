import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { updateStateFile } from "../state/store"
import { BUNDLED_THEME_JSONS } from "./bundled"
import { scanUserThemes, userThemesDir } from "./loader"
import { isThemeName } from "./name"
import { type LoadedThemePackage, loadThemePackage } from "./package/loader"
import { isComponentPath } from "./package/manifest"
import { THEME_PACKAGE_FILE } from "./package/types"
import { validateTheme } from "./schema"
import { parseTerminalScheme, themeFromTerminalScheme } from "./terminal-scheme"
import { type ThemeJson, themePicksFor } from "./theme-data"

export const HOSTED_THEMES = [
  "catppuccin",
  "dracula",
  "eigengrau",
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

export const HOSTED_THEME_PACKAGES = [
  "mahjong",
  "receipt",
  "status-inspector",
  "subway",
  "swimlane",
  "ticket-cards",
  "zen",
] as const

export const hostedThemePackageUrl = (name: string): string => `https://rove.run/themes/${name}.package.json`

export const THEME_BUNDLE_KEY = "rovePackage"
const THEME_BUNDLE_VERSION = 1
const BUNDLE_MAX_FILES = 64
const BUNDLE_MAX_BYTES = 1024 * 1024

export interface ThemePackageBundle {
  readonly name: string
  readonly theme: Record<string, unknown>
  readonly files: Readonly<Record<string, string>>
}

export class ThemeInstallError extends Error {}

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

export function parseThemePackageBundle(text: string): ThemePackageBundle {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new ThemeInstallError(`source is not valid JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
  const bad = (reason: string) => new ThemeInstallError(`source is not a valid theme package bundle: ${reason}`)
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw bad("not an object")
  const doc = raw as Record<string, unknown>
  if (doc[THEME_BUNDLE_KEY] !== THEME_BUNDLE_VERSION)
    throw bad(`"${THEME_BUNDLE_KEY}" must be ${THEME_BUNDLE_VERSION} (a newer Rove may be needed)`)
  if (typeof doc.name !== "string" || !isThemeName(doc.name)) throw bad(`"name" must be a theme name`)
  if (typeof doc.theme !== "object" || doc.theme === null || Array.isArray(doc.theme))
    throw bad(`"theme" must be the package's theme.json object`)
  if (typeof doc.files !== "object" || doc.files === null || Array.isArray(doc.files))
    throw bad(`"files" must be an object of path to text`)
  const files = Object.entries(doc.files)
  if (files.length > BUNDLE_MAX_FILES) throw bad(`more than ${BUNDLE_MAX_FILES} files`)
  let bytes = 0
  for (const [path, body] of files) {
    if (!isComponentPath(path))
      throw bad(`file "${path}" must be under components/ and end in .tsx, .ts, .jsx or .js, without ".."`)
    if (typeof body !== "string") throw bad(`file "${path}" must be text`)
    bytes += body.length
  }
  if (bytes > BUNDLE_MAX_BYTES) throw bad(`files are larger than ${BUNDLE_MAX_BYTES} bytes together`)
  return { name: doc.name, theme: doc.theme as Record<string, unknown>, files: doc.files as Record<string, string> }
}

export function looksLikeThemePackageBundle(text: string): boolean {
  if (!text.trimStart().startsWith("{")) return false
  try {
    const raw: unknown = JSON.parse(text)
    return typeof raw === "object" && raw !== null && THEME_BUNDLE_KEY in raw
  } catch {
    return false
  }
}

export function writeUserTheme(name: string, theme: ThemeJson, force: boolean): string {
  if (!isThemeName(name))
    throw new ThemeInstallError(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  const dir = userThemesDir()
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, `${name}.json`)
  if (existsSync(dest) && !force) throw new ThemeInstallError(`${dest} already exists (pass --force to overwrite)`)
  writeFileSync(dest, `${JSON.stringify(theme, null, 2)}\n`, "utf8")
  return dest
}

export function loadThemePackageSource(srcDir: string, name: string): LoadedThemePackage {
  const plain = scanUserThemes().themes
  const loaded = loadThemePackage(
    srcDir,
    name,
    (base) => plain.find((t) => t.name === base && !t.package)?.theme ?? BUNDLED_THEME_JSONS[base],
  )
  if (!loaded.ok) throw new ThemeInstallError(`source is not a valid theme package: ${loaded.error.message}`)
  return loaded.pack
}

export function installThemePackage(srcDir: string, name: string, force: boolean): string {
  if (!isThemeName(name))
    throw new ThemeInstallError(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  loadThemePackageSource(srcDir, name)
  const dest = join(userThemesDir(), name)
  const plainFile = `${dest}.json`
  if (existsSync(plainFile) && !force)
    throw new ThemeInstallError(`${plainFile} already exists (pass --force to load the package instead of it)`)
  if (existsSync(dest)) {
    if (!force) throw new ThemeInstallError(`${dest} already exists (pass --force to overwrite)`)
    rmSync(dest, { recursive: true, force: true })
  }
  cpSync(srcDir, dest, { recursive: true })
  return dest
}

export function installThemePackageBundle(bundle: ThemePackageBundle, name: string, force: boolean): string {
  const scratch = mkdtempSync(join(tmpdir(), "rove-theme-"))
  try {
    writeFileSync(join(scratch, THEME_PACKAGE_FILE), `${JSON.stringify(bundle.theme, null, 2)}\n`, "utf8")
    for (const [path, body] of Object.entries(bundle.files)) {
      if (!isComponentPath(path)) throw new ThemeInstallError(`refusing to write "${path}" outside components/`)
      const file = join(scratch, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, body, "utf8")
    }
    return installThemePackage(scratch, name, force)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export function activateUserTheme(name: string, theme: ThemeJson): void {
  if (!isThemeName(name)) {
    throw new ThemeInstallError(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  }
  updateStateFile((state) => {
    Object.assign(state, themePicksFor(name, theme))
    return undefined
  })
}

export { isThemeName }
