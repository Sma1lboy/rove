import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { MOD_EVENT_NAMES, type ModEventName, type SpaceDeclaration } from "@sma1lboy/rove-mod-sdk/contract"
import { parse as parseToml } from "smol-toml"
import {
  MOD_PLATFORMS,
  ManifestError,
  type ModPlatform,
  asCommand,
  asPlatforms,
  asString,
  asTableArray,
  asTimeoutMs,
  fail,
} from "./manifest-coerce.ts"
import { type ModPage, parsePages } from "./manifest-pages.ts"
import {
  parseModActions,
  parseModEngines,
  parseModEvents,
  parseModFileHandlers,
  parseModPanes,
  parseModProcess,
  parseModSettings,
} from "./manifest-sections.ts"
import { parseModSpaces } from "./manifest-spaces.ts"
import { type ModWidget, parseModWidgets } from "./manifest-widgets.ts"

export { MOD_PLATFORMS, type ModPlatform }

export { MOD_EVENT_NAMES, type ModEventName }

export interface ModCommandSpec {
  readonly command: readonly string[]
  readonly platforms?: readonly ModPlatform[]
  readonly timeoutMs?: number
}

export interface ModAction extends ModCommandSpec {
  readonly id: string
  readonly title: string
}

export interface ModEventHook extends ModCommandSpec {
  readonly on: ModEventName
}

export interface ModSetting {
  readonly key: string
  readonly label: string
  readonly type: "string" | "number" | "boolean" | "enum" | "secret"
  readonly options?: readonly string[]
  readonly default?: string
}

export interface ModFileHandler {
  readonly pattern: string
  readonly action: string
}

export interface ModPane extends ModCommandSpec {
  readonly id: string
  readonly title: string
  readonly placement: "split" | "tab"
}

export interface ModEngineRule {
  readonly state: "working" | "blocked" | "idle"
  readonly bottomLines?: number
  readonly all?: readonly string[]
  readonly any?: readonly string[]
  readonly lineRegex?: readonly string[]
}

export interface ModEngine {
  readonly id: string
  readonly name: string
  readonly command: readonly string[]
  readonly processNames?: readonly string[]
  readonly rules: readonly ModEngineRule[]
  readonly identity?: {
    readonly shortName?: string
  }
  readonly firstMessageDelivery?: "argv" | "paste"
  readonly modelFlag?: string
  readonly modelsCommand?: readonly string[]
  readonly permissionBypassFlag?: string
  readonly protocol?: "acp"
}

export type { ModPage } from "./manifest-pages.ts"
export type { ModWidget } from "./manifest-widgets.ts"

export interface ModManifest {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly minRoveVersion: string
  readonly description?: string
  readonly icon?: string
  readonly platforms?: readonly ModPlatform[]
  readonly build: readonly ModCommandSpec[]
  readonly startup: readonly ModCommandSpec[]
  readonly shutdown: readonly ModCommandSpec[]
  readonly actions: readonly ModAction[]
  readonly events: readonly ModEventHook[]
  readonly panes: readonly ModPane[]
  readonly pages: readonly ModPage[]
  readonly settings: readonly ModSetting[]
  readonly fileHandlers: readonly ModFileHandler[]
  readonly engines: readonly ModEngine[]
  readonly widgets: readonly ModWidget[]
  readonly spaces: readonly SpaceDeclaration[]
  readonly process?: ModCommandSpec
}

export interface ParsedModManifest {
  readonly manifest: ModManifest
  readonly warnings: readonly string[]
}

export const MOD_MANIFEST_FILENAME = "rove-mod.toml"
export const MOD_MANIFEST_FILENAMES = [MOD_MANIFEST_FILENAME] as const

export const RESERVED_ENGINE_IDS: readonly string[] = [
  "claude",
  "codex",
  "copilot",
  "kimi",
  "pi",
  "omp",
  "antigravity",
  "opencode",
  "cursor",
  "grok",
  "droid",
  "amp",
  "devin",
  "qodercli",
  "cline",
  "kiro",
  "maki",
  "gemini",
  "bob",
  "hermes",
  "kilo",
  "mastracode",
  "qwen",
  "codebuddy",
  "vibe",
  "crush",
  "dcode",
]

export function modManifestPath(root: string): string | null {
  for (const filename of MOD_MANIFEST_FILENAMES) {
    const path = join(root, filename)
    if (existsSync(path)) return path
  }
  return null
}

export function readModManifest(root: string): ParsedModManifest {
  const path = modManifestPath(root)
  if (!path) throw new ManifestError(`no ${MOD_MANIFEST_FILENAMES.join(" or ")} found at ${root}`)
  return parseModManifest(readFileSync(path, "utf8"), basename(path))
}

const MOD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const LOCAL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_:-]*$/

export function qualifiedActionId(modId: string, actionId: string): string {
  return `${modId}.${actionId}`
}

export function currentModPlatform(platform: NodeJS.Platform = process.platform): ModPlatform | undefined {
  if (platform === "darwin") return "macos"
  if (platform === "linux") return "linux"
  if (platform === "win32") return "windows"
  return undefined
}

export function supportsPlatform(
  item: { platforms?: readonly ModPlatform[] },
  manifest: Pick<ModManifest, "platforms">,
  platform: ModPlatform | undefined,
): boolean {
  const declared = item.platforms ?? manifest.platforms
  if (!declared) return true
  return platform !== undefined && declared.includes(platform)
}

export function parseModManifest(text: string, filename: string = MOD_MANIFEST_FILENAME): ParsedModManifest {
  try {
    return parseCanonicalModManifest(text)
  } catch (err) {
    if (filename !== MOD_MANIFEST_FILENAME && err instanceof ManifestError) {
      throw new ManifestError(err.message.replace(/^rove-mod\.toml:/, `${filename}:`))
    }
    throw err
  }
}

function parseCanonicalModManifest(text: string): ParsedModManifest {
  let raw: Record<string, unknown>
  try {
    raw = parseToml(text)
  } catch (err) {
    fail(`invalid TOML — ${err instanceof Error ? err.message : String(err)}`)
  }
  const warnings: string[] = []

  const id = asString(raw.id, "id")
  if (!MOD_ID_RE.test(id)) fail(`mod id \`${id}\` may use ASCII letters, digits, dot, colon, underscore, hyphen`)
  const name = asString(raw.name, "name")
  const version = asString(raw.version, "version")
  const minRoveVersion = asString(raw.min_rove_version, "min_rove_version")
  const description = raw.description === undefined ? undefined : asString(raw.description, "description")
  const icon = raw.icon === undefined ? undefined : asString(raw.icon, "icon")
  if (icon !== undefined && (!/^[\w./-]+\.svg$/.test(icon) || icon.startsWith("/") || icon.split("/").includes("..")))
    fail("icon must be an .svg path inside the mod")
  const platforms = asPlatforms(raw.platforms, "platforms")
  if (!platforms) warnings.push("no top-level `platforms` declared; assuming the mod runs everywhere")

  const build = asTableArray(raw.build, "build").map((t, i) => ({
    command: asCommand(t.command, `build[${i}].command`),
    platforms: asPlatforms(t.platforms, `build[${i}].platforms`),
  }))
  const startup = asTableArray(raw.startup, "startup").map((t, i) => ({
    command: asCommand(t.command, `startup[${i}].command`),
    platforms: asPlatforms(t.platforms, `startup[${i}].platforms`),
    timeoutMs: asTimeoutMs(t.timeout_ms, `startup[${i}].timeout_ms`),
  }))
  const shutdown = asTableArray(raw.shutdown, "shutdown").map((t, i) => ({
    command: asCommand(t.command, `shutdown[${i}].command`),
    platforms: asPlatforms(t.platforms, `shutdown[${i}].platforms`),
    timeoutMs: asTimeoutMs(t.timeout_ms, `shutdown[${i}].timeout_ms`),
  }))

  const actions = parseModActions(raw.actions, LOCAL_ID_RE, warnings)
  const panes = parseModPanes(raw.panes, LOCAL_ID_RE, warnings)
  const pages = parsePages(raw.pages, LOCAL_ID_RE)
  const events = parseModEvents(raw.events, warnings)
  const settings = parseModSettings(raw.settings)
  const fileHandlers = parseModFileHandlers(raw.file_handlers, actions)
  const engines = parseModEngines(raw.engines, LOCAL_ID_RE, RESERVED_ENGINE_IDS)
  const proc = parseModProcess(raw.process, warnings)
  const widgets = parseModWidgets(raw.widgets, LOCAL_ID_RE)
  const spaces = parseModSpaces(raw.spaces, warnings)

  return {
    manifest: {
      id,
      name,
      version,
      minRoveVersion,
      description,
      icon,
      platforms,
      build,
      startup,
      shutdown,
      actions,
      events,
      panes,
      pages,
      settings,
      fileHandlers,
      engines,
      widgets,
      spaces,
      ...(proc ? { process: proc } : {}),
    },
    warnings,
  }
}
