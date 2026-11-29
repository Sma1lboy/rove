/**
 * Loads one theme package directory (`<themes dir>/<name>/theme.json` + `components/`). Node/Bun
 * only; browser bundles import `./index.ts`.
 *
 * Never throws: every failure (unreadable file, bad JSON, manifest issues, a missing or escaping
 * component file) comes back as a `ThemeLoadFailure` so clients fall back to the default theme and
 * show exactly what to fix.
 */

import { createHash } from "node:crypto"
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { errorMessage } from "../../lib/error-message.ts"
import type { ThemeJson } from "../theme-data.ts"
import {
  THEME_PACKAGE_FILE,
  type ThemePackageManifest,
  type ThemeValidationIssue,
  validateThemePackage,
} from "./manifest.ts"
import type { ThemeSlotId } from "./slots.ts"

export interface LoadedSlotComponent {
  readonly slot: ThemeSlotId
  readonly relPath: string
  readonly absPath: string
  readonly exportName: string
}

export interface LoadedThemePackage {
  readonly id: string
  readonly dir: string
  readonly manifest: ThemePackageManifest
  /** Changes whenever `theme.json` or any file under `components/` changes on disk. */
  readonly fingerprint: string
  readonly components: readonly LoadedSlotComponent[]
}

/** A theme file or package that did not load. `file` is relative to the package (or the file name). */
export interface ThemeLoadFailure {
  readonly id: string
  readonly dir: string
  readonly file: string
  readonly slot?: ThemeSlotId
  readonly kind: "io" | "json" | "manifest" | "component"
  readonly message: string
  readonly issues?: readonly ThemeValidationIssue[]
}

export type LoadThemePackageResult =
  | { readonly ok: true; readonly pack: LoadedThemePackage }
  | { readonly ok: false; readonly error: ThemeLoadFailure }

function collectComponentFiles(dir: string, acc: string[]): void {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  entries.sort()
  for (const name of entries) {
    const full = join(dir, name)
    let st: ReturnType<typeof lstatSync>
    try {
      st = lstatSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) collectComponentFiles(full, acc)
    else if (st.isFile()) acc.push(full)
  }
}

function computeFingerprint(packDir: string, manifestPath: string): string {
  const hash = createHash("sha1")
  const files = [manifestPath]
  const compDir = join(packDir, "components")
  if (existsSync(compDir)) collectComponentFiles(compDir, files)
  for (const file of files) {
    try {
      const st = statSync(file)
      hash.update(`${file}:${st.size}:${st.mtimeMs}\n`)
    } catch {
      hash.update(`${file}:missing\n`)
    }
  }
  return hash.digest("hex").slice(0, 12)
}

/** A slot component path resolved inside the package, or why it cannot be used. */
function resolveComponent(absDir: string, realDir: string, relPath: string): { path: string } | { reason: string } {
  const candidate = resolve(absDir, relPath)
  if (!candidate.startsWith(absDir + sep)) return { reason: "escapes the package directory" }
  if (!existsSync(candidate)) return { reason: "does not exist" }
  try {
    const real = realpathSync(candidate)
    if (!real.startsWith(realDir + sep)) return { reason: "symlink points outside the package directory" }
    if (!statSync(real).isFile()) return { reason: "is not a regular file" }
    return { path: real }
  } catch (err) {
    return { reason: `could not be read: ${errorMessage(err)}` }
  }
}

const SCRIPT_RE = /\.(?:tsx|ts|jsx|js)$/
const TEXT_ENTRY: readonly (readonly [RegExp, string])[] = [
  [/<\s*input\b|createElement\(\s*["']input["']/, "<input>"],
  [/<\s*textarea\b|createElement\(\s*["']textarea["']/, "<textarea>"],
  [/contentEditable|contenteditable/, "contenteditable element"],
]

/**
 * The first place a package's component files build a text field of their own. A package restyles and lays
 * out; a field it builds itself has none of what Rove's has (image paste, attachments, IME handling, history).
 */
function rawTextEntry(dir: string, rel = "components"): { file: string; line: number; what: string } | null {
  let names: string[]
  try {
    names = readdirSync(dir).sort()
  } catch {
    return null
  }
  for (const name of names) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      const inner = rawTextEntry(full, `${rel}/${name}`)
      if (inner) return inner
    } else if (SCRIPT_RE.test(name)) {
      const lines = readFileSync(full, "utf8").split("\n")
      for (const [at, text] of lines.entries()) {
        // A comment may name the tag it tells authors not to draw.
        if (/^\s*(?:\/\/|\*|\/\*)/.test(text)) continue
        const hit = TEXT_ENTRY.find(([pattern]) => pattern.test(text))
        if (hit) return { file: `${rel}/${name}`, line: at + 1, what: hit[1] }
      }
    }
  }
  return null
}

/** Load and validate one package directory. `baseTheme` resolves the manifest's `extends`. Never throws. */
export function loadThemePackage(
  packDir: string,
  id: string,
  baseTheme?: (name: string) => ThemeJson | undefined,
): LoadThemePackageResult {
  const absDir = resolve(packDir)
  const manifestPath = join(absDir, THEME_PACKAGE_FILE)
  const fail = (error: Omit<ThemeLoadFailure, "id" | "dir">): LoadThemePackageResult => ({
    ok: false,
    error: { id, dir: absDir, ...error },
  })

  let parsed: unknown
  let realDir: string
  try {
    realDir = realpathSync(absDir)
    parsed = JSON.parse(readFileSync(manifestPath, "utf8"))
  } catch (err) {
    const json = err instanceof SyntaxError
    return fail({
      file: THEME_PACKAGE_FILE,
      kind: json ? "json" : "io",
      message: `${json ? "invalid JSON in" : "could not read"} ${THEME_PACKAGE_FILE}: ${errorMessage(err)}`,
    })
  }

  const validated = validateThemePackage(parsed, baseTheme)
  if (!validated.ok) {
    return fail({ file: THEME_PACKAGE_FILE, kind: "manifest", message: validated.summary, issues: validated.issues })
  }

  const components: LoadedSlotComponent[] = []
  for (const [slotKey, spec] of Object.entries(validated.manifest.slots ?? {})) {
    if (!spec?.component) continue
    const slot = slotKey as ThemeSlotId
    const found = resolveComponent(absDir, realDir, spec.component)
    if ("reason" in found) {
      return fail({
        file: spec.component,
        slot,
        kind: "component",
        message: `slot "${slot}" component "${spec.component}" ${found.reason}`,
      })
    }
    components.push({ slot, relPath: spec.component, absPath: found.path, exportName: spec.export ?? "default" })
  }

  const typed = rawTextEntry(join(absDir, "components"))
  if (typed) {
    return fail({
      file: typed.file,
      kind: "component",
      message: `${typed.file}:${typed.line} draws its own ${typed.what}. Text entry belongs to Rove's controls: use ui.Composer, ui.SearchField or ui.Decision from "@rove/theme", which keep paste, attachments, the IME and the keybindings`,
    })
  }

  return {
    ok: true,
    pack: {
      id,
      dir: absDir,
      manifest: validated.manifest,
      fingerprint: computeFingerprint(absDir, manifestPath),
      components,
    },
  }
}
