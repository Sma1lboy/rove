import type { KeybindingsFile } from "@sma1lboy/rove-core/state/keybindings-file.ts"
import { DEFAULT_PREFIX_CONFIGURATION, type PrefixConfiguration, prefixFirstStrokes } from "./keymap-dispatch"
import {
  type AppliedOverride,
  type OverridableBinding,
  applyKeymapOverrides,
  extractKeybindingOverrides,
} from "./keymap-overrides"
import { type PluginKeyBinding, extractPluginKeybindings } from "./keymap-plugin-bindings"
import { applyPrefixKeymapOverrides, extractPrefixKeybindings } from "./keymap-prefix-overrides"

export type UserKeybindingsReport = {
  path: string
  exists: boolean
  applied: AppliedOverride[]
  plugins: PluginKeyBinding[]
  warnings: string[]
}

export type ResolvedKeybindings = {
  report: UserKeybindingsReport
  prefix: PrefixConfiguration
}

export function resolveUserKeybindings(
  file: Pick<KeybindingsFile, "path" | "exists" | "doc" | "warnings">,
  keymap: readonly OverridableBinding[],
  platform: NodeJS.Platform,
): ResolvedKeybindings {
  if (!file.exists) {
    return {
      report: { path: file.path, exists: false, applied: [], plugins: [], warnings: [] },
      prefix: { ...DEFAULT_PREFIX_CONFIGURATION },
    }
  }

  const warnings: string[] = [...file.warnings]
  const extracted = extractKeybindingOverrides(file.doc, platform)
  warnings.push(...extracted.warnings)
  const prefix = extractPrefixKeybindings(file.doc, platform)
  warnings.push(...prefix.warnings)
  const prefixConfiguration: PrefixConfiguration = { ...DEFAULT_PREFIX_CONFIGURATION, ...prefix.configuration }

  const result = applyKeymapOverrides(keymap, extracted.entries)
  warnings.push(...result.warnings)
  const applied: AppliedOverride[] = [...result.applied]
  const customPrefix = prefix.configuration.key === undefined ? [] : prefixFirstStrokes(prefixConfiguration)
  for (const prefixKey of customPrefix) {
    const directOwner = keymap.find((row) => row.keys.includes(prefixKey))
    if (directOwner) warnings.push(`prefix.key "${prefixKey}" collides with direct binding ${directOwner.id}`)
  }
  const prefixResult = applyPrefixKeymapOverrides(keymap, [...extracted.prefixEntries, ...prefix.entries])
  warnings.push(...prefixResult.warnings)
  applied.push(...prefixResult.applied)

  const plugins = extractPluginKeybindings(file.doc, platform)
  warnings.push(...plugins.warnings)
  for (const p of plugins.entries) {
    const owner = keymap.find((row) => row.keys.includes(p.chord))
    if (owner) warnings.push(`plugins: ${p.chord} shadows ${owner.id}`)
  }

  return {
    report: { path: file.path, exists: true, applied, plugins: plugins.entries, warnings },
    prefix: prefixConfiguration,
  }
}
