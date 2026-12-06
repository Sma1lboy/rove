import { PREFIX_KEY_ID } from "@sma1lboy/rove-client/keys/chord-recorder.ts"
import { editableBindings } from "@sma1lboy/rove-client/keys/editable-bindings.ts"
import {
  PREFIX_TAP_PRESENTATIONS,
  type PrefixTapPresentation,
} from "@sma1lboy/rove-client/keys/prefix-tap-presentation.ts"
import { APPEARANCE_SETTINGS, type AppearanceSetting } from "@sma1lboy/rove-client/settings/appearance.ts"
import { AUTO_ROUTING_TIERS, type AutoRoutingTier } from "@sma1lboy/rove-core/engine/auto-routing.ts"
import { LOCALES, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export type NavLevel = "sidebar" | "body"

export type SectionId = "general" | "engines" | "autoRouting" | "plugins" | "marketplace" | "keys" | "feedback" | "dev"

export type SectionGroup = "preferences" | "agents" | "more"

export const SECTIONS: ReadonlyArray<{ id: SectionId; label: string; group: SectionGroup }> = [
  { id: "general", label: "General", group: "preferences" },
  { id: "keys", label: "Keybindings", group: "preferences" },
  { id: "engines", label: "Engines", group: "agents" },
  { id: "autoRouting", label: "Auto routing", group: "agents" },
  { id: "plugins", label: "Plugins", group: "agents" },
  { id: "marketplace", label: "Marketplace", group: "agents" },
  { id: "feedback", label: "Feedback", group: "more" },
  { id: "dev", label: "Dev", group: "more" },
]

export type SettingsRow =
  | { id: string; kind: "appearance"; setting: AppearanceSetting }
  | { id: string; kind: "language"; locale: LocaleId }
  | { id: "toast"; kind: "toast" }
  | { id: "sound"; kind: "sound" }
  | { id: "sound-volume"; kind: "soundVolume" }
  | { id: "cross-task"; kind: "crossTask" }
  | { id: "finished-alerts"; kind: "finishedAlerts" }
  | { id: "key-hints"; kind: "keyHints" }
  | { id: string; kind: "prefixTapPresentation"; presentation: PrefixTapPresentation }
  | { id: "update-channel"; kind: "updateChannel" }
  | { id: "update-notify"; kind: "updateNotify" }
  | { id: "update-check"; kind: "updateCheck" }
  | { id: "editor-kind"; kind: "editorKind" }
  | { id: "editor-custom"; kind: "editorCustom" }
  | { id: "worktree-base"; kind: "worktreeBase" }
  | { id: "worktree-custom"; kind: "worktreeCustom" }
  | { id: "scrollback-rows"; kind: "scrollbackRows" }
  | { id: "tab-strip-hide-single"; kind: "tabStripHideSingle" }
  | { id: "usage-show"; kind: "usageShow" }
  | { id: "sidebar-rows"; kind: "sidebarRows" }
  | { id: "sidebar-archive-on-last-tab-close"; kind: "sidebarArchiveOnLastTabClose" }
  | { id: string; kind: "engine"; vendor: VendorId }
  | { id: "add-engine"; kind: "engineAdd" }
  | { id: "install-hooks"; kind: "engineHooksInstall" }
  | { id: "uninstall-hooks"; kind: "engineHooksUninstall" }
  | { id: "install-skill"; kind: "engineSkillInstall" }
  | { id: "permission-bypass"; kind: "enginePermissionBypass" }
  | { id: string; kind: "autoRoutingTier"; tier: AutoRoutingTier }
  | { id: "auto-routing-classifier"; kind: "autoRoutingClassifier" }
  | { id: "auto-routing-endpoint"; kind: "autoRoutingClassifierEndpoint" }
  | { id: "auto-routing-threshold"; kind: "autoRoutingClassifierThreshold" }
  | { id: "auto-routing-key"; kind: "autoRoutingClassifierKey" }
  | { id: string; kind: "keybinding"; bindingId: string }
  | { id: string; kind: "pluginToggle"; pluginId: string }
  | { id: string; kind: "pluginSetting"; pluginId: string; key: string }
  | { id: string; kind: "pluginInstall"; ref: string }
  | { id: "feedback-title"; kind: "feedbackTitle" }
  | { id: "feedback-body"; kind: "feedbackBody" }
  | { id: "feedback-send"; kind: "feedbackSend" }
  | { id: "dev-reset"; kind: "devReset" }
  | { id: "dev-restart"; kind: "devRestartDaemon" }
  | { id: "dev-reload"; kind: "devReloadSettings" }
  | { id: "remote-projects"; kind: "devRemoteProjects" }
  | { id: "auto-status"; kind: "devAutoStatus" }
  | { id: "dispatcher"; kind: "devDispatcher" }

export function languageRowId(locale: LocaleId): string {
  return `language:${locale}`
}

export function engineRowId(vendor: VendorId): string {
  return `engine:${vendor}`
}

function autoRoutingRowId(tier: AutoRoutingTier): string {
  return `auto-routing:${tier}`
}

export function prefixTapPresentationRowId(presentation: PrefixTapPresentation): string {
  return `prefix-tap:${presentation}`
}

export function pluginRowId(pluginId: string): string {
  return `plugin:${pluginId}`
}

export function pluginSettingRowId(pluginId: string, key: string): string {
  return `plugin:${pluginId}:${key}`
}

function marketplaceRowId(ref: string): string {
  return `market:${ref}`
}

export type SettingsRowsInput = {
  engineList: readonly VendorId[]
  plugins: readonly PluginRowsEntry[]
  marketplace: readonly string[]
  hasDaemon: boolean
}

export type PluginRowsEntry = {
  id: string
  settingKeys: readonly string[]
}

export function generalRows(): SettingsRow[] {
  return [
    ...LOCALES.map((l): SettingsRow => ({ id: languageRowId(l.id), kind: "language", locale: l.id })),
    ...APPEARANCE_SETTINGS.map(
      (setting): SettingsRow => ({ id: `appearance:${setting}`, kind: "appearance", setting }),
    ),
    { id: "toast", kind: "toast" },
    { id: "sound", kind: "sound" },
    { id: "sound-volume", kind: "soundVolume" },
    { id: "cross-task", kind: "crossTask" },
    { id: "finished-alerts", kind: "finishedAlerts" },
    { id: "key-hints", kind: "keyHints" },
    { id: "update-channel", kind: "updateChannel" },
    { id: "update-notify", kind: "updateNotify" },
    { id: "update-check", kind: "updateCheck" },
    { id: "editor-kind", kind: "editorKind" },
    { id: "editor-custom", kind: "editorCustom" },
    { id: "worktree-base", kind: "worktreeBase" },
    { id: "worktree-custom", kind: "worktreeCustom" },
    { id: "scrollback-rows", kind: "scrollbackRows" },
    { id: "tab-strip-hide-single", kind: "tabStripHideSingle" },
    { id: "sidebar-rows", kind: "sidebarRows" },
    { id: "sidebar-archive-on-last-tab-close", kind: "sidebarArchiveOnLastTabClose" },
    { id: "usage-show", kind: "usageShow" },
  ]
}

export function engineRows(engineList: readonly VendorId[]): SettingsRow[] {
  return [
    ...engineList.map((vendor): SettingsRow => ({ id: engineRowId(vendor), kind: "engine", vendor })),
    { id: "add-engine", kind: "engineAdd" },
    { id: "install-hooks", kind: "engineHooksInstall" },
    { id: "uninstall-hooks", kind: "engineHooksUninstall" },
    { id: "install-skill", kind: "engineSkillInstall" },
    { id: "permission-bypass", kind: "enginePermissionBypass" },
  ]
}

export function pluginRows(plugins: readonly PluginRowsEntry[]): SettingsRow[] {
  return plugins.flatMap(({ id, settingKeys }): SettingsRow[] => [
    { id: pluginRowId(id), kind: "pluginToggle", pluginId: id },
    ...settingKeys.map(
      (key): SettingsRow => ({ id: pluginSettingRowId(id, key), kind: "pluginSetting", pluginId: id, key }),
    ),
  ])
}

function marketplaceRows(refs: readonly string[]): SettingsRow[] {
  return refs.map((ref): SettingsRow => ({ id: marketplaceRowId(ref), kind: "pluginInstall", ref }))
}

export function autoRoutingRows(): SettingsRow[] {
  return [
    ...AUTO_ROUTING_TIERS.map((tier): SettingsRow => ({ id: autoRoutingRowId(tier), kind: "autoRoutingTier", tier })),
    { id: "auto-routing-classifier", kind: "autoRoutingClassifier" },
    { id: "auto-routing-endpoint", kind: "autoRoutingClassifierEndpoint" },
    { id: "auto-routing-threshold", kind: "autoRoutingClassifierThreshold" },
    { id: "auto-routing-key", kind: "autoRoutingClassifierKey" },
  ]
}

export function displayEndpoint(
  kind: "off" | "jev" | "url" | "refused",
  storedMode: string,
  remembered: string,
): string {
  if (kind === "url") return storedMode || remembered
  if (kind === "refused") return storedMode
  return remembered
}

export function feedbackRows(): SettingsRow[] {
  return [
    { id: "feedback-title", kind: "feedbackTitle" },
    { id: "feedback-body", kind: "feedbackBody" },
    { id: "feedback-send", kind: "feedbackSend" },
  ]
}

export const keybindingRowId = (bindingId: string): string => `key:${bindingId}`

export function keybindingRows(): SettingsRow[] {
  return [
    ...PREFIX_TAP_PRESENTATIONS.map(
      (presentation): SettingsRow => ({
        id: prefixTapPresentationRowId(presentation),
        kind: "prefixTapPresentation",
        presentation,
      }),
    ),
    ...[PREFIX_KEY_ID, ...editableBindings().map((row) => row.id)].map(
      (bindingId): SettingsRow => ({ id: keybindingRowId(bindingId), kind: "keybinding", bindingId }),
    ),
  ]
}

export function devRows(hasDaemon: boolean): SettingsRow[] {
  return [
    { id: "dev-reset", kind: "devReset" },
    ...(hasDaemon ? [{ id: "dev-restart", kind: "devRestartDaemon" } as const] : []),
    { id: "dev-reload", kind: "devReloadSettings" },
    { id: "remote-projects", kind: "devRemoteProjects" },
    { id: "auto-status", kind: "devAutoStatus" },
    { id: "dispatcher", kind: "devDispatcher" },
  ]
}

export function sectionRows(section: SectionId, input: SettingsRowsInput): SettingsRow[] {
  switch (section) {
    case "general":
      return generalRows()
    case "engines":
      return engineRows(input.engineList)
    case "autoRouting":
      return autoRoutingRows()
    case "keys":
      return keybindingRows()
    case "plugins":
      return pluginRows(input.plugins)
    case "marketplace":
      return marketplaceRows(input.marketplace)
    case "feedback":
      return feedbackRows()
    case "dev":
      return devRows(input.hasDaemon)
  }
}

export function bodyRowCount(section: SectionId, input: SettingsRowsInput): number {
  return sectionRows(section, input).length
}

export function rowIndex(rows: readonly SettingsRow[], id: string): number {
  return rows.findIndex((row) => row.id === id)
}

export function rowAt(rows: readonly SettingsRow[], index: number): SettingsRow | undefined {
  return rows[index]
}

export const SECTIONS_SIDEBAR_WIDTH = 14
const SECTIONS_COLUMN_GAP = 2
const ROW_PADDING_X = 2
export const LABEL_COLUMN_MAX = 30
const LABEL_NATURAL_MAX = 24
const HINT_MIN_CELLS = 18

export function generalLabelLayout(width: number, dialogPadX: number): { labelColumn: number; showHint: boolean } {
  const rowCells = width - dialogPadX * 2 - SECTIONS_SIDEBAR_WIDTH - SECTIONS_COLUMN_GAP - ROW_PADDING_X
  if (rowCells >= LABEL_COLUMN_MAX + HINT_MIN_CELLS) return { labelColumn: LABEL_COLUMN_MAX, showHint: true }
  if (rowCells >= LABEL_NATURAL_MAX + HINT_MIN_CELLS) return { labelColumn: rowCells - HINT_MIN_CELLS, showHint: true }
  return { labelColumn: 0, showHint: false }
}
