import { type UserKeybindingsReport, resolveUserKeybindings } from "@sma1lboy/rove-client/keys/keybindings-resolve.ts"
import { type KeybindingSaveResult, writeKeybindingEdits } from "@sma1lboy/rove-client/keys/keybindings-save.ts"
import type { KeybindingEdit } from "@sma1lboy/rove-client/keys/keybindings-write.ts"
import { RoveKeymap, bumpKeymapVersion, resetKeymapToDefaults } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { configurePrefix, resetPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import type { PluginKeyBinding } from "@sma1lboy/rove-client/keys/keymap-plugin-bindings.ts"
import { readKeybindingsFile, resetKeybindingsFileCache } from "@sma1lboy/rove-core/state/keybindings-file.ts"

export type { UserKeybindingsReport }

let cached: UserKeybindingsReport | null = null

export function applyUserKeybindings(): UserKeybindingsReport {
  if (cached) return cached
  const { report, prefix } = resolveUserKeybindings(readKeybindingsFile(), RoveKeymap, process.platform)
  if (report.exists) configurePrefix(prefix)
  for (const w of report.warnings) console.warn(`[rove/keybindings] ${w}`)
  cached = report
  return cached
}

export function pluginKeybindings(): readonly PluginKeyBinding[] {
  return userKeybindingsReport().plugins
}

export function userKeybindingsReport(): UserKeybindingsReport {
  return cached ?? applyUserKeybindings()
}

export function reloadUserKeybindings(): UserKeybindingsReport {
  cached = null
  resetKeybindingsFileCache()
  resetKeymapToDefaults()
  resetPrefixConfiguration()
  const report = applyUserKeybindings()
  bumpKeymapVersion()
  return report
}

export function saveKeybindingEdits(edits: readonly KeybindingEdit[]): KeybindingSaveResult {
  const result = writeKeybindingEdits(edits)
  if (result.ok) reloadUserKeybindings()
  return result
}
