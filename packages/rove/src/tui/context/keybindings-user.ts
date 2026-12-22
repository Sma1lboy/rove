import { type UserKeybindingsReport, resolveUserKeybindings } from "@sma1lboy/rove-client/keys/keybindings-resolve.ts"
import { RoveKeymap, bumpKeymapVersion, resetKeymapToDefaults } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { configurePrefix, resetPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import type { ModKeyBinding } from "@sma1lboy/rove-client/keys/keymap-mod-bindings.ts"
import { readKeybindingsFile, resetKeybindingsFileCache } from "@sma1lboy/rove-core/state/prefs/keybindings-file.ts"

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

export function modKeybindings(): readonly ModKeyBinding[] {
  return userKeybindingsReport().mods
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
