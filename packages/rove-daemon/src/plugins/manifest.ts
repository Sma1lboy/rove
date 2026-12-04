import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { PLUGIN_EVENT_NAMES, type PluginEventName } from "@sma1lboy/rove-plugin-sdk/contract"
import { parse as parseToml } from "smol-toml"
import {
  ManifestError,
  PLUGIN_PLATFORMS,
  type PluginPlatform,
  asCommand,
  asPlatforms,
  asSettingDefault,
  asString,
  asStringArray,
  asTableArray,
  asTimeoutMs,
  fail,
} from "./manifest-coerce.ts"
import { type PluginPage, parsePages } from "./manifest-pages.ts"
import { settingKeyRejection } from "./setting-keys.ts"

export { PLUGIN_PLATFORMS, type PluginPlatform }

export { PLUGIN_EVENT_NAMES, type PluginEventName }

export interface PluginCommandSpec {
  readonly command: readonly string[]
  readonly platforms?: readonly PluginPlatform[]
  readonly timeoutMs?: number
}

export interface PluginAction extends PluginCommandSpec {
  readonly id: string
  readonly title: string
}

export interface PluginEventHook extends PluginCommandSpec {
  readonly on: PluginEventName
}

export interface PluginSetting {
  readonly key: string
  readonly label: string
  readonly type: "string" | "number" | "boolean" | "enum" | "secret"
  readonly options?: readonly string[]
  readonly default?: string
}

export interface PluginFileHandler {
  readonly pattern: string
  readonly action: string
}

export interface PluginPane extends PluginCommandSpec {
  readonly id: string
  readonly title: string
  readonly placement: "split" | "tab"
}

export interface PluginEngineRule {
  readonly state: "working" | "blocked" | "idle"
  readonly bottomLines?: number
  readonly all?: readonly string[]
  readonly any?: readonly string[]
  readonly lineRegex?: readonly string[]
}

export interface PluginEngine {
  readonly id: string
  readonly name: string
  readonly command: readonly string[]
  readonly processNames?: readonly string[]
  readonly rules: readonly PluginEngineRule[]
  readonly identity?: {
    readonly shortName?: string
  }
  readonly firstMessageDelivery?: "argv" | "paste"
  readonly modelFlag?: string
  readonly modelsCommand?: readonly string[]
  readonly permissionBypassFlag?: string
  readonly protocol?: "acp"
}

export type { PluginPage } from "./manifest-pages.ts"

export interface PluginManifest {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly minRoveVersion: string
  readonly description?: string
  /** An SVG inside the plugin root, drawn on the mod's card. */
  readonly icon?: string
  readonly platforms?: readonly PluginPlatform[]
  readonly build: readonly PluginCommandSpec[]
  readonly startup: readonly PluginCommandSpec[]
  readonly shutdown: readonly PluginCommandSpec[]
  readonly actions: readonly PluginAction[]
  readonly events: readonly PluginEventHook[]
  readonly panes: readonly PluginPane[]
  readonly pages: readonly PluginPage[]
  readonly settings: readonly PluginSetting[]
  readonly fileHandlers: readonly PluginFileHandler[]
  readonly engines: readonly PluginEngine[]
  readonly mod?: PluginCommandSpec
}

export interface ParsedPluginManifest {
  readonly manifest: PluginManifest
  readonly warnings: readonly string[]
}

export const PLUGIN_MANIFEST_FILENAME = "rove-plugin.toml"
export const PLUGIN_MANIFEST_FILENAMES = [PLUGIN_MANIFEST_FILENAME] as const

export const RESERVED_ENGINE_IDS: readonly string[] = [
  "claude",
  "codex",
  "copilot",
  "kimi",
  "pi",
  "omp",
  "gemini",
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
  "antigravity",
  "bob",
  "hermes",
  "kilo",
  "mastracode",
]

export function pluginManifestPath(root: string): string | null {
  for (const filename of PLUGIN_MANIFEST_FILENAMES) {
    const path = join(root, filename)
    if (existsSync(path)) return path
  }
  return null
}

export function readPluginManifest(root: string): ParsedPluginManifest {
  const path = pluginManifestPath(root)
  if (!path) throw new ManifestError(`no ${PLUGIN_MANIFEST_FILENAMES.join(" or ")} found at ${root}`)
  return parsePluginManifest(readFileSync(path, "utf8"), basename(path))
}

const PLUGIN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const LOCAL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_:-]*$/

export function qualifiedActionId(pluginId: string, actionId: string): string {
  return `${pluginId}.${actionId}`
}

export function currentPluginPlatform(platform: NodeJS.Platform = process.platform): PluginPlatform | undefined {
  if (platform === "darwin") return "macos"
  if (platform === "linux") return "linux"
  if (platform === "win32") return "windows"
  return undefined
}

export function supportsPlatform(
  item: { platforms?: readonly PluginPlatform[] },
  manifest: Pick<PluginManifest, "platforms">,
  platform: PluginPlatform | undefined,
): boolean {
  const declared = item.platforms ?? manifest.platforms
  if (!declared) return true
  return platform !== undefined && declared.includes(platform)
}

export function parsePluginManifest(text: string, filename: string = PLUGIN_MANIFEST_FILENAME): ParsedPluginManifest {
  try {
    return parseCanonicalPluginManifest(text)
  } catch (err) {
    if (filename !== PLUGIN_MANIFEST_FILENAME && err instanceof ManifestError) {
      throw new ManifestError(err.message.replace(/^rove-plugin\.toml:/, `${filename}:`))
    }
    throw err
  }
}

function parseCanonicalPluginManifest(text: string): ParsedPluginManifest {
  let raw: Record<string, unknown>
  try {
    raw = parseToml(text)
  } catch (err) {
    fail(`invalid TOML — ${err instanceof Error ? err.message : String(err)}`)
  }
  const warnings: string[] = []

  const id = asString(raw.id, "id")
  if (!PLUGIN_ID_RE.test(id)) fail(`plugin id \`${id}\` may use ASCII letters, digits, dot, colon, underscore, hyphen`)
  const name = asString(raw.name, "name")
  const version = asString(raw.version, "version")
  const rawMinVersion = raw.min_rove_version
  const minRoveVersion = asString(rawMinVersion, "min_rove_version")
  const description = raw.description === undefined ? undefined : asString(raw.description, "description")
  const icon = raw.icon === undefined ? undefined : asString(raw.icon, "icon")
  if (icon !== undefined && (!/^[\w./-]+\.svg$/.test(icon) || icon.startsWith("/") || icon.split("/").includes("..")))
    fail("icon must be an .svg path inside the plugin")
  const platforms = asPlatforms(raw.platforms, "platforms")
  if (!platforms) warnings.push("no top-level `platforms` declared; assuming the plugin runs everywhere")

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

  const actions = asTableArray(raw.actions, "actions").map((t, i) => {
    const actionId = asString(t.id, `actions[${i}].id`)
    if (t.timeout_ms !== undefined) {
      warnings.push(
        `actions[${i}] declares \`timeout_ms\`; actions are user-invoked and are never killed on a deadline`,
      )
    }
    if (!LOCAL_ID_RE.test(actionId)) fail(`action id \`${actionId}\` may not contain dots`)
    return {
      id: actionId,
      title: asString(t.title, `actions[${i}].title`),
      command: asCommand(t.command, `actions[${i}].command`),
      platforms: asPlatforms(t.platforms, `actions[${i}].platforms`),
    }
  })
  const seen = new Set<string>()
  for (const a of actions) {
    if (seen.has(a.id)) fail(`duplicate action id \`${a.id}\``)
    seen.add(a.id)
  }

  const panes = asTableArray(raw.panes, "panes").map((t, i) => {
    const paneId = asString(t.id, `panes[${i}].id`)
    if (!LOCAL_ID_RE.test(paneId)) fail(`pane id \`${paneId}\` may not contain dots`)
    if (t.timeout_ms !== undefined) {
      warnings.push(`panes[${i}] declares \`timeout_ms\`; a pane is a terminal the user closes, not a bounded hook`)
    }
    if (t.placement !== undefined && t.placement !== "tab" && t.placement !== "split") {
      warnings.push(`pane \`${paneId}\` placement \`${String(t.placement)}\` is not supported yet; opening as a split`)
    }
    return {
      id: paneId,
      title: asString(t.title, `panes[${i}].title`),
      placement: (t.placement === "tab" ? "tab" : "split") as "split" | "tab",
      command: asCommand(t.command, `panes[${i}].command`),
      platforms: asPlatforms(t.platforms, `panes[${i}].platforms`),
    }
  })
  const paneSeen = new Set<string>()
  for (const p of panes) {
    if (paneSeen.has(p.id)) fail(`duplicate pane id \`${p.id}\``)
    paneSeen.add(p.id)
  }

  const pages = parsePages(raw.pages, LOCAL_ID_RE)

  const events = asTableArray(raw.events, "events").flatMap((t, i) => {
    const on = asString(t.on, `events[${i}].on`)
    const hook = {
      on: on as PluginEventName,
      command: asCommand(t.command, `events[${i}].command`),
      platforms: asPlatforms(t.platforms, `events[${i}].platforms`),
      timeoutMs: asTimeoutMs(t.timeout_ms, `events[${i}].timeout_ms`),
    }
    if (!(PLUGIN_EVENT_NAMES as readonly string[]).includes(on)) {
      warnings.push(`unknown event \`${on}\`; this hook will never fire on this Rove version`)
    }
    return [hook]
  })

  const settings = asTableArray(raw.settings, "settings").map((t, i) => {
    const type = asString(t.type, `settings[${i}].type`)
    if (type !== "string" && type !== "number" && type !== "boolean" && type !== "enum" && type !== "secret") {
      fail(`settings[${i}].type must be string | number | boolean | enum | secret`)
    }
    const options =
      t.options === undefined
        ? undefined
        : Array.isArray(t.options) && t.options.every((o) => typeof o === "string" && o.length > 0)
          ? (t.options as string[])
          : fail(`settings[${i}].options must be an array of strings`)
    if (type === "enum" && (!options || options.length === 0)) fail(`settings[${i}] enum needs \`options\``)
    const settingDefault = asSettingDefault(t.default, `settings[${i}].default`)
    const key = asString(t.key, `settings[${i}].key`)
    const rejection = settingKeyRejection(key)
    if (rejection) fail(`settings[${i}].key ${rejection}`)
    return {
      key,
      label: asString(t.label, `settings[${i}].label`),
      type: type as PluginSetting["type"],
      ...(options ? { options } : {}),
      ...(settingDefault === undefined ? {} : { default: settingDefault }),
    }
  })

  const fileHandlers = asTableArray(raw.file_handlers, "file_handlers").map((t, i) => {
    const pattern = asString(t.pattern, `file_handlers[${i}].pattern`)
    try {
      new RegExp(pattern)
    } catch {
      fail(`file_handlers[${i}].pattern is not a valid regex`)
    }
    const action = asString(t.action, `file_handlers[${i}].action`)
    if (!actions.some((a) => a.id === action)) fail(`file_handlers[${i}] names unknown action \`${action}\``)
    return { pattern, action }
  })

  const engines = asTableArray(raw.engines, "engines").map((t, i) => {
    const engineId = asString(t.id, `engines[${i}].id`)
    if (!LOCAL_ID_RE.test(engineId)) fail(`engine id \`${engineId}\` may not contain dots`)
    if (RESERVED_ENGINE_IDS.includes(engineId)) {
      fail(`engine id \`${engineId}\` shadows a built-in or shipped engine`)
    }
    const rules = asTableArray(t.rules, `engines[${i}].rules`).map((r, j) => {
      const state = asString(r.state, `engines[${i}].rules[${j}].state`)
      if (state !== "working" && state !== "blocked" && state !== "idle") {
        fail(`engines[${i}].rules[${j}].state must be working | blocked | idle`)
      }
      const lineRegex = asStringArray(r.line_regex, `engines[${i}].rules[${j}].line_regex`)
      for (const re of lineRegex ?? []) {
        try {
          new RegExp(re)
        } catch {
          fail(`engines[${i}].rules[${j}].line_regex \`${re}\` is not a valid regex`)
        }
      }
      const all = asStringArray(r.all, `engines[${i}].rules[${j}].all`)
      const any = asStringArray(r.any, `engines[${i}].rules[${j}].any`)
      if (!all && !any && !lineRegex) fail(`engines[${i}].rules[${j}] needs at least one of all/any/line_regex`)
      return {
        state: state as "working" | "blocked" | "idle",
        ...(typeof r.bottom_lines === "number" ? { bottomLines: r.bottom_lines } : {}),
        ...(all ? { all } : {}),
        ...(any ? { any } : {}),
        ...(lineRegex ? { lineRegex } : {}),
      }
    })
    const identityRaw = t.identity
    let identity: PluginEngine["identity"]
    if (identityRaw !== undefined) {
      if (typeof identityRaw !== "object" || identityRaw === null || Array.isArray(identityRaw)) {
        fail(`engines[${i}].identity must be a table`)
      }
      const idt = identityRaw as Record<string, unknown>
      const opt = (key: string): string | undefined =>
        idt[key] === undefined ? undefined : asString(idt[key], `engines[${i}].identity.${key}`)
      const shortName = opt("short_name")
      identity = {
        ...(shortName !== undefined ? { shortName } : {}),
      }
    }
    let firstMessageDelivery: PluginEngine["firstMessageDelivery"]
    if (t.first_message_delivery !== undefined) {
      const raw = asString(t.first_message_delivery, `engines[${i}].first_message_delivery`)
      if (raw !== "argv" && raw !== "paste") fail(`engines[${i}].first_message_delivery must be argv | paste`)
      firstMessageDelivery = raw
    }
    let protocol: PluginEngine["protocol"]
    if (t.protocol !== undefined) {
      const raw = asString(t.protocol, `engines[${i}].protocol`)
      if (raw !== "acp") fail(`engines[${i}].protocol must be acp`)
      protocol = raw
    }
    return {
      id: engineId,
      name: asString(t.name, `engines[${i}].name`),
      command: asCommand(t.command, `engines[${i}].command`),
      ...(t.process_names === undefined
        ? {}
        : { processNames: asCommand(t.process_names, `engines[${i}].process_names`) }),
      rules,
      ...(identity ? { identity } : {}),
      ...(firstMessageDelivery ? { firstMessageDelivery } : {}),
      ...(t.model_flag === undefined ? {} : { modelFlag: asString(t.model_flag, `engines[${i}].model_flag`) }),
      ...(t.models_command === undefined
        ? {}
        : { modelsCommand: asCommand(t.models_command, `engines[${i}].models_command`) }),
      ...(t.permission_bypass_flag === undefined
        ? {}
        : { permissionBypassFlag: asString(t.permission_bypass_flag, `engines[${i}].permission_bypass_flag`) }),
      ...(protocol ? { protocol } : {}),
    }
  })
  const engineSeen = new Set<string>()
  for (const e of engines) {
    if (engineSeen.has(e.id)) fail(`duplicate engine id \`${e.id}\``)
    engineSeen.add(e.id)
  }

  let mod: PluginCommandSpec | undefined
  if (raw.mod !== undefined) {
    if (!raw.mod || typeof raw.mod !== "object" || Array.isArray(raw.mod)) fail("`mod` must be a table")
    const t = raw.mod as Record<string, unknown>
    if (t.timeout_ms !== undefined) warnings.push("`mod` declares `timeout_ms`; a mod runs until the daemon stops")
    mod = { command: asCommand(t.command, "mod.command"), platforms: asPlatforms(t.platforms, "mod.platforms") }
  }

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
      ...(mod ? { mod } : {}),
    },
    warnings,
  }
}
