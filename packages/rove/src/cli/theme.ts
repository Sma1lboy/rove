import { existsSync, readFileSync, rmSync, statSync, unlinkSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { hasHelpFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import {
  ThemeInstallError,
  activateUserTheme,
  installThemePackage,
  installThemePackageBundle,
  isThemeName,
  loadThemePackageSource,
  looksLikeThemePackageBundle,
  parseThemePackageBundle,
  parseThemeSource,
  writeUserTheme,
} from "@sma1lboy/rove-core/theme/install.ts"
import { scanUserThemes, userThemesDir } from "@sma1lboy/rove-core/theme/loader.ts"
import type { LoadedThemePackage } from "@sma1lboy/rove-core/theme/package/loader.ts"
import { THEME_PACKAGE_FILE } from "@sma1lboy/rove-core/theme/package/types.ts"
import {
  TERMINAL_IDS,
  type TerminalId,
  detectLocalTerminalThemes,
  detectTerminalTheme,
  installDetectedTerminalTheme,
  isTerminalId,
} from "@sma1lboy/rove-core/theme/terminal-detect.ts"
import { themePick } from "@sma1lboy/rove-core/theme/theme-data.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

const THEME_VERB_ALIASES: Readonly<Record<string, string>> = { ls: "list", rm: "remove" }

const BUNDLED_NAMES: readonly string[] = Object.keys(BUNDLED_THEME_JSONS)

const installedTheme = (name: string) => scanUserThemes().themes.find((t) => t.name === name)?.theme ?? { theme: {} }

function fail(message: string): never {
  process.stderr.write(`${CLI_NAME} theme: ${message}\nRun ${CLI_NAME} theme --help for valid names and options.\n`)
  process.exit(1)
}

function failUsage(message: string): never {
  process.stderr.write(`${CLI_NAME} theme: ${message}\n\n`)
  printUsage()
  process.exit(2)
}

function listThemes(): void {
  const lines: string[] = []
  lines.push("bundled:")
  for (const name of [...BUNDLED_NAMES].sort()) {
    lines.push(`  ${name}  [built-in]`)
  }

  const { dir, themes, errors } = scanUserThemes()
  lines.push("")
  lines.push(`user (${dir}):`)
  if (themes.length === 0 && errors.length === 0) lines.push("  (none)")
  for (const t of [...themes].sort((x, y) => x.name.localeCompare(y.name))) {
    const overridesBundled = BUNDLED_NAMES.includes(t.name) ? " (overrides built-in)" : ""
    const where = t.package ? `[package]  ${t.package.dir}` : join(dir, `${t.name}.json`)
    lines.push(`  ${t.name}${overridesBundled}  ${where}`)
  }
  for (const err of errors) lines.push(`  ${err.id}  [broken]  ${join(err.dir, err.file)}: ${err.message}`)
  const state = loadStateFile()
  lines.push("", `in use: light ${themePick(state, "light")}, dark ${themePick(state, "dark")}`)
  process.stdout.write(`${lines.join("\n")}\n`)
}

async function requireComponentsCompile(pack: LoadedThemePackage | undefined, outcome: string): Promise<void> {
  if (!pack || pack.components.length === 0 || typeof Bun === "undefined") return
  const { bundleThemePackage } = await import("rove-bridge")
  const built = await bundleThemePackage(pack)
  if (built.ok) return
  const { file, line, message } = built.error
  fail(`${file}${line ? `:${line}` : ""} does not compile, ${outcome}: ${message}`)
}

async function readSource(source: string): Promise<{ text: string; defaultName: string }> {
  if (/^https?:\/\//i.test(source)) {
    let res: Response
    try {
      res = await fetch(source, { signal: AbortSignal.timeout(15_000) })
    } catch (err) {
      fail(`failed to fetch ${source}: ${errorMessage(err)}`)
    }
    if (!res.ok) {
      fail(`failed to fetch ${source}: HTTP ${res.status} ${res.statusText}`)
    }
    const text = await res.text()
    const cleanPath = source.split(/[?#]/)[0] ?? source
    const file = basename(cleanPath) || "theme.json"
    const defaultName = file.endsWith(".json") ? file.slice(0, -".json".length) : file
    return { text, defaultName }
  }
  const abs = resolve(process.cwd(), expandTilde(source))
  let text: string
  try {
    text = readFileSync(abs, "utf8")
  } catch (err) {
    fail(`failed to read ${abs}: ${errorMessage(err)}`)
  }
  const file = basename(abs)
  const defaultName = file.endsWith(".json") ? file.slice(0, -".json".length) : file
  return { text, defaultName }
}

interface AddOpts {
  name?: string
  force: boolean
  use: boolean
}

function parseAddArgs(args: string[]): { source: string; opts: AddOpts } {
  let source: string | null = null
  let name: string | undefined
  let force = false
  let use = false
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]
    if (a === "--force" || a === "-f") {
      force = true
      continue
    }
    if (a === "--use") {
      use = true
      continue
    }
    if (a === "--name" || a === "-n") {
      const next = args[i + 1]
      if (next === undefined) failUsage("--name requires a value")
      name = next
      i += 1
      continue
    }
    if (a.startsWith("--name=")) {
      name = a.slice("--name=".length)
      continue
    }
    if (a.startsWith("-")) failUsage(`unknown flag: ${a}`)
    if (source === null) {
      source = a
      continue
    }
    failUsage(`unexpected positional argument: ${a}`)
  }
  if (source === null) failUsage("missing <source> (URL or path to theme JSON)")
  return { source, opts: { name, force, use } }
}

async function addTheme(args: string[]): Promise<void> {
  const { source, opts } = parseAddArgs(args)
  const localDir = /^https?:\/\//i.test(source) ? null : resolve(process.cwd(), expandTilde(source))
  if (localDir && statSync(localDir, { throwIfNoEntry: false })?.isDirectory()) {
    try {
      const name = opts.name ?? basename(localDir)
      await requireComponentsCompile(loadThemePackageSource(localDir, name), "so nothing was installed")
      const dest = installThemePackage(localDir, name, opts.force)
      if (opts.use) activateUserTheme(name, installedTheme(name))
      process.stdout.write(`installed theme package "${name}"${opts.use ? " (active)" : ""} -> ${dest}\n`)
    } catch (err) {
      if (err instanceof ThemeInstallError) fail(err.message)
      throw err
    }
    return
  }
  const { text, defaultName } = await readSource(source)
  try {
    if (looksLikeThemePackageBundle(text)) {
      const bundle = parseThemePackageBundle(text)
      const name = opts.name ?? bundle.name
      const dest = installThemePackageBundle(bundle, name, opts.force)
      await requireComponentsCompile(
        scanUserThemes().themes.find((t) => t.name === name)?.package,
        `so "${name}" is installed but not in use`,
      )
      if (opts.use) activateUserTheme(name, installedTheme(name))
      process.stdout.write(`installed theme package "${name}"${opts.use ? " (active)" : ""} -> ${dest}\n`)
      return
    }
    const { theme, fromScheme } = parseThemeSource(text)
    const name = opts.name ?? (fromScheme ? defaultName.replace(/(.)\.[^.]+$/, "$1") : defaultName)
    const dest = writeUserTheme(name, theme, opts.force)
    if (opts.use) activateUserTheme(name, theme)
    const suffix = `${fromScheme ? " from a terminal color scheme" : ""}${opts.use ? " (active)" : ""}`
    process.stdout.write(`installed theme "${name}"${suffix} -> ${dest}\n`)
  } catch (err) {
    if (err instanceof ThemeInstallError) fail(err.message)
    throw err
  }
}

interface ImportOpts {
  terminal?: TerminalId
  list: boolean
  name?: string
  force: boolean
  activate: boolean
}

function parseImportArgs(args: string[]): ImportOpts {
  let terminal: TerminalId | undefined
  let list = false
  let name: string | undefined
  let force = false
  let activate = true
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]
    if (a === "--list" || a === "-l") {
      list = true
      continue
    }
    if (a === "--force" || a === "-f") {
      force = true
      continue
    }
    if (a === "--no-use" || a === "--no-switch") {
      activate = false
      continue
    }
    if (a === "--name" || a === "-n") {
      const next = args[i + 1]
      if (next === undefined) failUsage("--name requires a value")
      name = next
      i += 1
      continue
    }
    if (a.startsWith("--name=")) {
      name = a.slice("--name=".length)
      continue
    }
    if (a.startsWith("-")) failUsage(`unknown flag: ${a}`)
    if (terminal === undefined) {
      const lowered = a.toLowerCase()
      if (!isTerminalId(lowered)) {
        failUsage(`unknown terminal "${a}" (expected one of: ${TERMINAL_IDS.join(", ")})`)
      }
      terminal = lowered
      continue
    }
    failUsage(`unexpected positional argument: ${a}`)
  }
  return { terminal, list, name, force, activate }
}

function importTheme(args: string[]): void {
  const opts = parseImportArgs(args)
  if (opts.list) {
    const detected = detectLocalTerminalThemes()
    if (detected.length === 0) {
      process.stdout.write("detected terminals:\n  (none)\n")
      return
    }
    const lines = ["detected terminals:"]
    for (const d of detected) {
      const font = d.scheme.fontFamily ? `  font="${d.scheme.fontFamily}"` : ""
      lines.push(`  ${d.id}  ${d.label}  ${d.configPath}${font}`)
    }
    process.stdout.write(`${lines.join("\n")}\n`)
    return
  }

  const detected = opts.terminal ? detectTerminalTheme(opts.terminal) : (detectLocalTerminalThemes()[0] ?? null)
  if (!detected) {
    const target = opts.terminal
      ? `no readable color theme found for ${opts.terminal}`
      : `no readable local terminal theme found (checked ${TERMINAL_IDS.join(", ")})`
    fail(target)
  }

  try {
    const result = installDetectedTerminalTheme(detected, {
      name: opts.name,
      force: opts.force,
      activate: opts.activate,
    })
    const fontNote = result.fontFamily ? `, font "${result.fontFamily}"` : ""
    const activeNote = result.activated ? " (active)" : ""
    process.stdout.write(
      `imported theme "${result.name}" from ${result.label} (${result.configPath})${fontNote}${activeNote} -> ${result.path}\n`,
    )
  } catch (err) {
    if (err instanceof ThemeInstallError) fail(err.message)
    throw err
  }
}

function requireThemeName(name: string | undefined): string {
  if (!isThemeName(name)) fail(`invalid theme name "${name}" (use letters, digits, '.', '_', '-')`)
  return name
}

function useTheme(args: string[]): void {
  if (!args[0]) failUsage("missing <name>")
  if (args.length > 1) failUsage(`unexpected extra arguments after "${args[0]}"`)
  const name = requireThemeName(args[0])
  const theme = scanUserThemes().themes.find((t) => t.name === name)?.theme ?? BUNDLED_THEME_JSONS[name]
  if (!theme) fail(`no theme named "${name}" (run ${CLI_NAME} theme list)`)
  activateUserTheme(name, theme)
  const modes = theme.mode ? `${theme.mode} mode` : "light and dark mode"
  process.stdout.write(`using theme "${name}" for ${modes}\n`)
}

function removeTheme(args: string[]): void {
  if (!args[0]) failUsage("missing <name>")
  if (args.length > 1) failUsage(`unexpected extra arguments after "${args[0]}"`)
  const name = requireThemeName(args[0])
  if (BUNDLED_NAMES.includes(name)) {
    fail(`"${name}" is a built-in theme and cannot be removed`)
  }
  const packageDir = join(userThemesDir(), name)
  const dest = join(userThemesDir(), `${name}.json`)
  if (existsSync(join(packageDir, THEME_PACKAGE_FILE))) {
    rmSync(packageDir, { recursive: true })
    process.stdout.write(`removed theme package "${name}" (${packageDir})\n`)
    return
  }
  if (!existsSync(dest)) {
    fail(`no user theme named "${name}" (looked for ${dest})`)
  }
  unlinkSync(dest)
  process.stdout.write(`removed theme "${name}" (${dest})\n`)
}

export function themeUsage(): string {
  return [
    `Usage: ${CLI_NAME} theme <command> [args]`,
    "",
    "Commands:",
    "  list                          List bundled and user-installed themes",
    "  add <source> [--name <name>]  Install a theme from a URL or local path: a theme JSON, a terminal",
    "                                color scheme (Ghostty, Kitty, Alacritty, WezTerm, Xresources), a theme",
    "                                package directory (theme.json + components/), or a package bundle",
    "                                (one JSON file, such as https://rove.run/themes/<name>.package.json)",
    "                                Pass --force to overwrite, --use to activate immediately",
    `  import [terminal]             Auto-detect and import from a local terminal (${TERMINAL_IDS.join("|")})`,
    "                                Switches Rove to the imported theme unless --no-use is passed",
    "                                Pass --list to inspect detected configs, --name <name>, --force",
    "  use <name>                    Switch to a bundled or installed theme; open Rove windows follow",
    "  remove <name>                 Remove a user-installed theme",
    "",
    `User themes live under: ${userThemesDir()}`,
    "Schema: https://raw.githubusercontent.com/sma1lboy/rove/main/packages/rove/src/tui/context/theme/theme.schema.json",
    "",
  ].join("\n")
}

function printUsage(out: NodeJS.WriteStream = process.stderr): void {
  out.write(themeUsage())
}

export async function runThemeSubcommand(args: string[]): Promise<void> {
  const [action, ...rest] = args
  if (!action || action === "--help" || action === "-h" || action === "help") {
    printUsage(action ? process.stdout : process.stderr)
    if (!action) process.exit(2)
    return
  }
  const verb = THEME_VERB_ALIASES[action] ?? action
  if (!SUBCOMMAND_VERBS.theme.includes(verb)) {
    failUsage(`unknown action "${action}" (try ${SUBCOMMAND_VERBS.theme.map((v) => `"${v}"`).join(", ")})`)
  }
  if (hasHelpFlag(rest)) {
    printUsage(process.stdout)
    return
  }
  if (verb === "list") {
    if (rest.length > 0) failUsage(`"${action}" takes no arguments`)
    listThemes()
    return
  }
  if (verb === "add") {
    await addTheme(rest)
    return
  }
  if (verb === "import") {
    importTheme(rest)
    return
  }
  if (verb === "use") {
    useTheme(rest)
    return
  }
  if (verb === "remove") {
    removeTheme(rest)
    return
  }
  failUsage(`unknown action "${action}"`)
}
