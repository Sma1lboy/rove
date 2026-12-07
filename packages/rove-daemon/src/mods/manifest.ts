import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { MOD_EVENT_NAMES, type ModEventName } from "@sma1lboy/rove-mod-sdk/contract"
import { parse as parseToml } from "smol-toml"
import {
  MOD_PLATFORMS,
  ManifestError,
  type ModPlatform,
  asCommand,
  asPlatforms,
  asSettingDefault,
  asString,
  asStringArray,
  asTableArray,
  asTimeoutMs,
  fail,
} from "./manifest-coerce.ts"
import { type ModPage, parsePages } from "./manifest-pages.ts"
import { settingKeyRejection } from "./setting-keys.ts"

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
  "qwen",
  "codebuddy",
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
  const rawMinVersion = raw.min_rove_version
  const minRoveVersion = asString(rawMinVersion, "min_rove_version")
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
      on: on as ModEventName,
      command: asCommand(t.command, `events[${i}].command`),
      platforms: asPlatforms(t.platforms, `events[${i}].platforms`),
      timeoutMs: asTimeoutMs(t.timeout_ms, `events[${i}].timeout_ms`),
    }
    if (!(MOD_EVENT_NAMES as readonly string[]).includes(on)) {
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
      type: type as ModSetting["type"],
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
    let identity: ModEngine["identity"]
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
    let firstMessageDelivery: ModEngine["firstMessageDelivery"]
    if (t.first_message_delivery !== undefined) {
      const raw = asString(t.first_message_delivery, `engines[${i}].first_message_delivery`)
      if (raw !== "argv" && raw !== "paste") fail(`engines[${i}].first_message_delivery must be argv | paste`)
      firstMessageDelivery = raw
    }
    let protocol: ModEngine["protocol"]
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

  let proc: ModCommandSpec | undefined
  if (raw.process !== undefined) {
    if (!raw.process || typeof raw.process !== "object" || Array.isArray(raw.process)) fail("`process` must be a table")
    const t = raw.process as Record<string, unknown>
    if (t.timeout_ms !== undefined) warnings.push("`process` declares `timeout_ms`; it runs until the daemon stops")
    proc = {
      command: asCommand(t.command, "process.command"),
      platforms: asPlatforms(t.platforms, "process.platforms"),
    }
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
      ...(proc ? { process: proc } : {}),
    },
    warnings,
  }
}
