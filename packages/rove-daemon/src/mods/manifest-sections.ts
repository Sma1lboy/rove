import { MOD_EVENT_NAMES, type ModEventName } from "@sma1lboy/rove-mod-sdk/contract"
import {
  asCommand,
  asPlatforms,
  asSettingDefault,
  asString,
  asStringArray,
  asTableArray,
  asTimeoutMs,
  fail,
} from "./manifest-coerce.ts"
import type {
  ModAction,
  ModCommandSpec,
  ModEngine,
  ModEngineRule,
  ModEventHook,
  ModFileHandler,
  ModPane,
  ModSetting,
} from "./manifest.ts"
import { settingKeyRejection } from "./setting-keys.ts"

export function parseModActions(rawActions: unknown, localIdRe: RegExp, warnings: string[]): ModAction[] {
  const actions = asTableArray(rawActions, "actions").map((t, i) => {
    const actionId = asString(t.id, `actions[${i}].id`)
    if (t.timeout_ms !== undefined) {
      warnings.push(
        `actions[${i}] declares \`timeout_ms\`; actions are user-invoked and are never killed on a deadline`,
      )
    }
    if (!localIdRe.test(actionId)) fail(`action id \`${actionId}\` may not contain dots`)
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
  return actions
}

export function parseModPanes(rawPanes: unknown, localIdRe: RegExp, warnings: string[]): ModPane[] {
  const panes = asTableArray(rawPanes, "panes").map((t, i) => {
    const paneId = asString(t.id, `panes[${i}].id`)
    if (!localIdRe.test(paneId)) fail(`pane id \`${paneId}\` may not contain dots`)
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
  return panes
}

export function parseModEvents(rawEvents: unknown, warnings: string[]): ModEventHook[] {
  return asTableArray(rawEvents, "events").flatMap((t, i) => {
    const on = asString(t.on, `events[${i}].on`)
    const hook: ModEventHook = {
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
}

export function parseModSettings(rawSettings: unknown): ModSetting[] {
  return asTableArray(rawSettings, "settings").map((t, i) => {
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
}

export function parseModFileHandlers(rawHandlers: unknown, actions: readonly ModAction[]): ModFileHandler[] {
  return asTableArray(rawHandlers, "file_handlers").map((t, i) => {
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
}

function parseModEngineRules(rawRules: unknown, engineIndex: number): ModEngineRule[] {
  return asTableArray(rawRules, `engines[${engineIndex}].rules`).map((r, j) => {
    const state = asString(r.state, `engines[${engineIndex}].rules[${j}].state`)
    if (state !== "working" && state !== "blocked" && state !== "idle") {
      fail(`engines[${engineIndex}].rules[${j}].state must be working | blocked | idle`)
    }
    const lineRegex = asStringArray(r.line_regex, `engines[${engineIndex}].rules[${j}].line_regex`)
    for (const re of lineRegex ?? []) {
      try {
        new RegExp(re)
      } catch {
        fail(`engines[${engineIndex}].rules[${j}].line_regex \`${re}\` is not a valid regex`)
      }
    }
    const all = asStringArray(r.all, `engines[${engineIndex}].rules[${j}].all`)
    const any = asStringArray(r.any, `engines[${engineIndex}].rules[${j}].any`)
    if (!all && !any && !lineRegex) fail(`engines[${engineIndex}].rules[${j}] needs at least one of all/any/line_regex`)
    return {
      state: state as "working" | "blocked" | "idle",
      ...(typeof r.bottom_lines === "number" ? { bottomLines: r.bottom_lines } : {}),
      ...(all ? { all } : {}),
      ...(any ? { any } : {}),
      ...(lineRegex ? { lineRegex } : {}),
    }
  })
}

export function parseModEngines(
  rawEngines: unknown,
  localIdRe: RegExp,
  reservedEngineIds: readonly string[],
): ModEngine[] {
  const engines = asTableArray(rawEngines, "engines").map((t, i) => {
    const engineId = asString(t.id, `engines[${i}].id`)
    if (!localIdRe.test(engineId)) fail(`engine id \`${engineId}\` may not contain dots`)
    if (reservedEngineIds.includes(engineId)) {
      fail(`engine id \`${engineId}\` shadows a built-in or shipped engine`)
    }
    const rules = parseModEngineRules(t.rules, i)
    const identityRaw = t.identity
    let identity: ModEngine["identity"]
    if (identityRaw !== undefined) {
      if (typeof identityRaw !== "object" || identityRaw === null || Array.isArray(identityRaw)) {
        fail(`engines[${i}].identity must be a table`)
      }
      const idt = identityRaw as Record<string, unknown>
      const shortName =
        idt.short_name === undefined ? undefined : asString(idt.short_name, `engines[${i}].identity.short_name`)
      identity = { ...(shortName !== undefined ? { shortName } : {}) }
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
  return engines
}

export function parseModProcess(rawProcess: unknown, warnings: string[]): ModCommandSpec | undefined {
  if (rawProcess === undefined) return undefined
  if (!rawProcess || typeof rawProcess !== "object" || Array.isArray(rawProcess)) fail("`process` must be a table")
  const t = rawProcess as Record<string, unknown>
  if (t.timeout_ms !== undefined) warnings.push("`process` declares `timeout_ms`; it runs until the daemon stops")
  return {
    command: asCommand(t.command, "process.command"),
    platforms: asPlatforms(t.platforms, "process.platforms"),
  }
}
